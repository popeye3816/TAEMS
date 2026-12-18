// IBM 보안 공지를 수집·분석해 TAEMS 의 "보안공지" 표에 넣고, 고객사별 해당 여부를 자동 판정한다.
//
// 사용법 (저장소 폴더에서)
//   node --env-file=.env.development.local scripts/import/bulletins-collect.mjs                 미리보기 (DB 는 읽기만)
//   node --env-file=.env.development.local scripts/import/bulletins-collect.mjs --apply         적재 + 자동 판정
//   ... --nodes 7300691,7300800       이 번호들도 수집 (CSAF 목록에 없는 공지 — 메일로만 온 것)
//   ... --since 2026-12-01            CSAF 목록에서 이 날짜(포함) 이후에 올라온 것만 본다 (기본 2026-12-15)
//   ... --refresh                     이미 넣은 공지도 다시 받아 덮어쓴다 (분석 규칙을 고친 뒤)
//   ... --rejudge                     수집 없이 자동 판정만 다시 한다 (판정용 서버를 스크립트로 넣은 뒤 등)
//   ... --offline <폴더>              인터넷 대신 폴더의 <번호>.html 과 csaf-index.html 을 읽는다 (시험용)
//   ... --help
//   (운영 DB 는 --env-file=.env.local. 운영 반영은 사용자 승인 뒤에만 한다)
//
// 새 공지를 찾는 곳 (2026-12-16 조사·결정)
//   1. IBM CSAF 폴더 목록 https://public.dhe.ibm.com/.../websphere/automation/bulletins/ — WebSphere(tWAS·Liberty) 공지가
//      <번호>.json 으로 올라온다. 로그인·비밀값이 필요 없다. 단 모든 공지가 있지는 않다(7300691·7300800 은 없었다).
//   2. 번호 파일 .import/bulletins/추가번호.txt — 메일로만 온 공지의 번호나 주소를 한 줄에 하나씩 적는다(# 뒤는 설명).
//      처리한 번호는 DB 에 들어가므로 파일에서 지우지 않아도 다시 받지 않는다.
//   3. --nodes 인자
// 공지 내용은 어느 경우든 공지 페이지 HTML(https://www.ibm.com/support/pages/node/<번호>)을 받아 분석한다.
//   CSAF JSON 에는 "어떤 피처를 켠 서버만 해당" 조건이 없어서 HTML 이 필요하다.
//
// 실행 계정: 이 PC 의 일반 사용자. DB 접속은 .env 파일의 SUPABASE_SECRET_KEY(service_role) — 값은 화면·로그에 찍지 않는다.
// 종료 코드: 0 정상(새 공지 0건이어도), 1 실패(원인을 마지막 줄에), 2 사용법 오류.

import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { CSAF_INDEX_URL, bulletinUrl, parseBulletinHtml, parseCsafIndex, parseDocNoList } from "../../src/lib/security-bulletins.ts";
import { rejudge } from "../../src/lib/security-rejudge.ts";

const HELP = `IBM 보안 공지 수집·자동 판정
  node --env-file=<.env 파일> scripts/import/bulletins-collect.mjs [--apply] [--nodes 번호,번호] [--since YYYY-MM-DD]
       [--list <번호 파일>] [--refresh] [--rejudge] [--offline <폴더>]
  --apply 가 없으면 미리보기만 합니다 (DB 를 바꾸지 않음).`;

// ── 인자 읽기 ──────────────────────────────────────────────────────────
const args = process.argv.slice(2);
const has = (k) => args.includes(k);
const val = (k) => {
  const i = args.indexOf(k);
  return i >= 0 ? args[i + 1] : undefined;
};
if (has("--help") || has("-h")) {
  console.log(HELP);
  process.exit(0);
}
const known = new Set(["--apply", "--nodes", "--since", "--list", "--refresh", "--rejudge", "--offline"]);
const unknown = args.filter((a, i) => a.startsWith("--") && !known.has(a) && !(i > 0 && ["--nodes", "--since", "--list", "--offline"].includes(args[i - 1])));
if (unknown.length) {
  console.error(`모르는 옵션: ${unknown.join(" ")}\n${HELP}`);
  process.exit(2);
}
const apply = has("--apply");
const since = val("--since") ?? "2026-12-15";
if (!/^\d{4}-\d{2}-\d{2}$/.test(since)) {
  console.error(`--since 는 YYYY-MM-DD 형식이어야 합니다 (받은 값: ${since})`);
  process.exit(2);
}
const nodesArg = val("--nodes");
const nodeList = nodesArg ? parseDocNoList(nodesArg.replace(/,/g, "\n")) : [];
if (nodesArg !== undefined && nodeList.length === 0) {
  console.error(`--nodes 에 문서 번호가 없습니다 (받은 값: ${nodesArg}). 예: --nodes 7300691,7300800`);
  process.exit(2);
}
const listFile = val("--list") ?? ".import/bulletins/추가번호.txt";
const offline = val("--offline");
if (offline !== undefined && !existsSync(offline)) {
  console.error(`--offline 폴더가 없습니다: ${offline}`);
  process.exit(2);
}
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
  console.error("DB 접속 정보가 없습니다. --env-file=.env.development.local (노트북 랩) 또는 .env.local (운영) 을 붙여 실행하세요.");
  process.exit(2);
}

// ── 인터넷에서 받기 (또는 시험용 폴더에서 읽기) ─────────────────────────
const UA = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) TAEMS-bulletin-collector"; // 개인 정보는 넣지 않는다
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 주소의 본문을 글자로 받는다. 30초 안에 답이 없으면 실패. 200 이 아니면 예외 */
async function getText(url, offlineName) {
  if (offline) {
    const p = join(offline, offlineName);
    if (!existsSync(p)) throw new Error(`시험용 파일 없음: ${p}`);
    return readFileSync(p, "utf8");
  }
  const res = await fetch(url, { headers: { "User-Agent": UA }, signal: AbortSignal.timeout(30000) });
  if (!res.ok) throw new Error(`${url} → HTTP ${res.status}`);
  return res.text();
}

async function main() {
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host;
  console.log(`DB: ${host}  ${apply ? "[적재]" : "[미리보기 — DB 를 바꾸지 않음]"}`);

  if (has("--rejudge")) {
    if (!apply) {
      console.log("--rejudge 는 --apply 와 함께 써야 판정을 반영합니다. 미리보기에서는 아무것도 하지 않습니다.");
      return 0;
    }
    const r = await rejudge(db);
    console.log(`자동 판정: 공지 ${r.bulletins}건 × 서버 ${r.servers}대 → ${r.rows}줄 (새로 ${r.inserted}, 바뀜 ${r.updated}, 지움 ${r.deleted}, 사람 판정 유지 ${r.kept_manual})`);
    return 0;
  }

  // 1. 후보 번호 모으기
  const candidates = new Map(); // 번호 → 어디서 왔는지
  let csafOk = true; // 수집 기록(security_collect_runs)에 "CSAF 목록을 못 받음"을 남기기 위함
  try {
    const index = parseCsafIndex(await getText(CSAF_INDEX_URL, "csaf-index.html"));
    const recent = index.filter((x) => x.date && x.date >= since);
    console.log(`CSAF 목록: 전체 ${index.length}건, ${since} 이후 ${recent.length}건`);
    for (const x of recent) candidates.set(x.doc_no, { from: "CSAF", date: x.date });
  } catch (e) {
    // 목록을 못 받아도 번호 파일·인자로 온 것은 처리한다 (CSAF 폴더가 잠시 안 될 수 있으므로)
    csafOk = false;
    console.warn(`경고: CSAF 목록을 받지 못했습니다 — ${e.message}. 번호 파일·--nodes 로 온 것만 처리합니다.`);
  }
  if (existsSync(listFile)) {
    const fromFile = parseDocNoList(readFileSync(listFile, "utf8"));
    console.log(`번호 파일 ${listFile}: ${fromFile.length}건`);
    for (const n of fromFile) if (!candidates.has(n)) candidates.set(n, { from: "번호 파일", date: null });
  }
  for (const n of nodeList) if (!candidates.has(n)) candidates.set(n, { from: "--nodes", date: null });

  // 2. 이미 넣은 공지는 건너뛴다. 단 CSAF 날짜가 수집한 날보다 나중이면(개정) 다시 받는다. --refresh 면 모두 다시
  const { data: existing, error } = await db.from("security_bulletins").select("doc_no, collected_at");
  if (error) throw new Error(`DB 조회 실패: ${error.message} — 마이그레이션(20261216000000_security_bulletins)이 적용됐는지 확인하세요.`);
  const have = new Map(existing.map((r) => [r.doc_no, r.collected_at.slice(0, 10)]));
  const todo = [...candidates].filter(([n, c]) => has("--refresh") || !have.has(n) || (c.date && c.date > have.get(n)));
  console.log(`처리할 공지: ${todo.length}건 (후보 ${candidates.size}, 이미 있음 ${candidates.size - todo.length})`);

  // 3. 공지 페이지 받아 분석 → 적재
  let loaded = 0;
  let failed = 0;
  let inserted = 0; // 새로 넣은 공지 수 (덮어쓴 것 제외) — 수집 기록용
  for (const [n, c] of todo) {
    try {
      const b = parseBulletinHtml(await getText(bulletinUrl(n), `${n}.html`), n);
      if (c.from === "CSAF") b.source = "csaf+html";
      const cvss = b.max_cvss ?? "-";
      console.log(`  ${n} [${c.from}] CVSS ${cvss} | ${b.products.join("·") || "제품?"} | ${b.title.slice(0, 90)}`);
      if (b.features.length) console.log(`         피처 조건: ${b.features.join(", ")}`);
      for (const w of b.warnings) console.log(`         ⚠ ${w}`);
      if (!b.title) throw new Error("제목을 읽지 못함 (공지 페이지가 아니거나 모양이 바뀜)");
      if (apply) {
        const row = { ...b };
        delete row.warnings; // 경고는 화면에 찍기만 하고 DB 에는 넣지 않는다
        const { data, error: e } = await db.rpc("load_security_bulletin", { p: row });
        if (e) throw new Error(e.message);
        console.log(`         → ${data[0].inserted ? "새로 넣음" : "덮어씀"}`);
        if (data[0].inserted) inserted++;
      }
      loaded++;
    } catch (e) {
      failed++;
      console.error(`  ${n} 실패: ${e.message}`);
    }
    if (!offline) await sleep(1000); // IBM 사이트에 부담을 주지 않도록 1초씩 쉰다
  }

  // 4. 자동 판정 (새 공지가 없어도 돈다 — 서버 정보가 바뀌었을 수 있으므로)
  if (apply) {
    const r = await rejudge(db);
    console.log(`자동 판정: 공지 ${r.bulletins}건 × 서버 ${r.servers}대 → ${r.rows}줄 (새로 ${r.inserted}, 바뀜 ${r.updated}, 지움 ${r.deleted}, 사람 판정 유지 ${r.kept_manual})`);
  }
  console.log(`끝: 분석 ${loaded}건, 실패 ${failed}건${apply ? "" : " (미리보기라 DB 는 그대로)"}`);

  // 5. 수집 기록 한 줄 (화면의 "마지막 확인"). 적재할 때만. 인터넷이 아예 끊겨 DB 에도 못 닿으면 남기지 못한다 →
  //    화면은 마지막 성공 시각이 오래됐다고 경고한다(src/lib/security-db.ts).
  if (apply) {
    const ok = failed === 0 && csafOk;
    const summary =
      `${csafOk ? `CSAF ${since} 이후` : "CSAF 목록을 받지 못함(번호 파일만)"} · 후보 ${candidates.size}건 · ` +
      `새로 넣음 ${inserted}건 · 다시 받음 ${loaded - inserted}건 · 실패 ${failed}건`;
    const { error: e } = await db.from("security_collect_runs").insert({ source: "collect", ok, new_count: inserted, summary });
    // 기록이 실패해도 수집 자체는 끝났으므로 경고만 (마이그레이션 20261218000000 이 아직이면 여기서 걸린다)
    if (e) console.warn(`경고: 수집 기록을 남기지 못했습니다: ${e.message}`);
  }
  return failed > 0 || (apply && !csafOk) ? 1 : 0;
}

// DB 에 접속한 뒤에는 process.exit() 로 바로 끝내지 않는다 (Windows Node 24 의 "Assertion failed … async.c" 비정상 종료 방지 —
// releasenotes-load.mjs 와 같은 이유). 종료 코드만 정해 두고 Node 가 연결을 정리한 뒤 끝나게 한다.
main().then(
  (code) => (process.exitCode = code),
  (e) => {
    console.error(`실패: ${e.message}`);
    process.exitCode = 1;
  },
);
