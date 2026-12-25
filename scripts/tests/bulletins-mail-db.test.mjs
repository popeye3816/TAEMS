// 통합 시험: bulletins-mail.mjs --apply 를 실제 DB(로컬·노트북 내부 DB 만)와 붙여 "최근 IBM 알림" 줄이 들어가는지 (2026-12-18)
//
// 실행 (저장소 폴더에서, 노트북 내부 DB 가 켜져 있어야 함):
//   node --env-file=.env.development.local --test scripts/tests/bulletins-mail-db.test.mjs
// 안전장치: DB 주소가 127.0.0.1·localhost 가 아니면 시험 전체를 건너뛴다 (운영 DB 에 시험 자료를 넣지 않게).
// 시험이 넣은 줄(시험 전에 없던 주소, 시험이 남긴 수집 기록)은 끝나면 지운다.
// 확인하는 것: 메일 3통 → 문서 11줄, 다시 돌려도 늘지 않음, 관련 공지 번호, 나중에 들어온 공지 잇기, 비로그인 읽기 차단,
//             한글 요약(title_ko) 채우기·덮어쓰지 않기·새 메일과 함께 넣기 (2026-12-20, 마이그레이션 20261220100000 필요),
//             한글 정리(brief) 넣기·고치기·모양 검사 (2026-12-25, 마이그레이션 20261225000000 필요).

import { test, after } from "node:test";
import assert from "node:assert/strict";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { createClient } from "@supabase/supabase-js";

const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const local = /^https?:\/\/(127\.0\.0\.1|localhost)(:\d+)?\/?$/.test(url);
const skip = local ? false : "로컬 DB 가 아님 — --env-file=.env.development.local 로 실행하세요";

const repo = fileURLToPath(new URL("../../", import.meta.url));
const fixtures = fileURLToPath(new URL("./fixtures/ibm-mail/", import.meta.url));
const db = local ? createClient(url, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } }) : null;
const started = new Date().toISOString();
let before = new Set(); // 시험 전에 이미 있던 주소 (지우지 않음)
let dir;

/** 스크립트를 실제로 --apply 로 돌린다 (환경 변수는 이 시험 프로세스의 것을 그대로 넘김) */
function apply() {
  const r = spawnSync(process.execPath, ["scripts/import/bulletins-mail.mjs", "--apply", "--dir", dir], { cwd: repo, encoding: "utf8", env: process.env });
  return { code: r.status, out: `${r.stdout}${r.stderr}` };
}

/** 시험 메일 3통 속 문서 주소 중 시험이 넣은 줄 */
async function testRows() {
  const { data, error } = await db.from("security_mail_items").select("url, kind, apar, doc_no, received_at");
  assert.equal(error, null);
  return data.filter((r) => !before.has(r.url));
}

after(async () => {
  if (!db) return;
  const mine = (await testRows()).map((r) => r.url);
  if (mine.length) await db.from("security_mail_items").delete().in("url", mine);
  await db.from("security_collect_runs").delete().eq("source", "mail").gte("ran_at", started);
  if (dir) rmSync(dir, { recursive: true, force: true });
});

test("준비: 임시 메일 폴더와 시험 전 상태", { skip }, async () => {
  dir = mkdtempSync(join(tmpdir(), "sbmail-db-"));
  mkdirSync(join(dir, "mail", "inbox"), { recursive: true });
  for (const f of ["flash-20261215.json", "digest-20261216.json", "info-20261217.json"]) cpSync(join(fixtures, f), join(dir, "mail", "inbox", f));
  const { data, error } = await db.from("security_mail_items").select("url");
  assert.equal(error, null, "security_mail_items 표가 없으면 마이그레이션 20261218100000 을 먼저 적용하세요");
  before = new Set(data.map((r) => r.url));
});

test("적용: 메일 3통 → 문서 11줄(보안공지 1·수정본 8·안내 2), 받은 시각은 메일 것", { skip }, async () => {
  const r = apply();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /최근 IBM 알림: 문서 11건 확인/);
  const rows = await testRows();
  const count = (k) => rows.filter((x) => x.kind === k).length;
  // 시험 전에 같은 주소가 로컬 DB 에 있었다면(이전 시험의 찌꺼기) 줄 수가 모자라 실패한다 — 그때는 그 줄을 지우고 다시 돌린다
  assert.deepEqual([rows.length, count("bulletin"), count("ifix"), count("info")], [11, 1, 8, 2]);
  assert.ok(rows.every((x) => !Number.isNaN(Date.parse(x.received_at))));
});

test("관련 공지: DB 에 있는 공지의 APAR 면 번호가 채워지고, 없으면 비어 있다", { skip }, async () => {
  const { data } = await db.from("security_bulletins").select("doc_no, apars");
  const aparToDoc = new Map();
  for (const b of data) for (const a of b.apars ?? []) aparToDoc.set(String(a).toUpperCase(), b.doc_no);
  for (const r of await testRows()) {
    if (r.kind === "bulletin") assert.ok(r.doc_no, "보안공지 줄은 자기 번호");
    else if (r.apar) assert.equal(r.doc_no, aparToDoc.get(r.apar) ?? null, r.apar);
    else assert.equal(r.doc_no, null);
  }
});

test("다시 적용: 처리한 메일은 건너뛰고 줄이 늘지 않는다", { skip }, async () => {
  const n = (await testRows()).length;
  const r = apply();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /새로 볼 메일 0통/);
  assert.equal((await testRows()).length, n);
});

test("나중에 들어온 공지 잇기: 비어 있던 수정본 줄을 다음 실행 때 APAR 로 채운다", { skip }, async () => {
  // DT509945 는 어떤 공지에도 없는 APAR. 시험용 공지를 잠깐 넣어 "나중에 들어온 공지"를 흉내 낸다
  const docNo = "9999001";
  const { error: e1 } = await db.from("security_bulletins").insert({
    vendor: "IBM", doc_no: docNo, url: `https://www.ibm.com/support/pages/node/${docNo}`, title: "시험 공지 (bulletins-mail-db.test)", kind: "security",
    apars: ["DT509945"], source: "manual",
  });
  assert.equal(e1, null, e1?.message);
  try {
    const r = apply();
    assert.equal(r.code, 0, r.out);
    assert.match(r.out, /수정본 2건을 나중에 들어온 공지와 이었습니다/);
    const linked = (await testRows()).filter((x) => x.apar === "DT509945");
    assert.deepEqual(linked.map((x) => x.doc_no), [docNo, docNo]);
  } finally {
    await db.from("security_bulletins").delete().eq("doc_no", docNo);
  }
});

test("한글 요약 채우기: 처리한 메일 파일에 ko 를 더하면 빈 title_ko 만 채우고, 이미 있는 요약은 바꾸지 않는다 (2026-12-20)", { skip }, async () => {
  const file = join(dir, "mail", "inbox", "info-20261217.json");
  const mail = JSON.parse(readFileSync(file, "utf8"));
  const row = async () => (await testRows()).find((r) => r.url === "https://www.ibm.com/support/pages/node/7275155");
  assert.ok(await row(), "안내 문서 7275155 줄이 앞 시험에서 들어가 있어야 한다");
  const ko = async () => (await db.from("security_mail_items").select("title_ko").eq("url", "https://www.ibm.com/support/pages/node/7275155").single()).data.title_ko;
  assert.equal(await ko(), null); // 요약 없이 들어간 줄

  writeFileSync(file, JSON.stringify({ ...mail, ko: { "7275155": "SIBOWNER 표 잠금이 오래가는 이유와 영향" } }), "utf8");
  let r = apply();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /새로 볼 메일 0통/); // 처리한 메일이어도
  assert.match(r.out, /한글 요약 1건을 채웠습니다/);
  assert.equal(await ko(), "SIBOWNER 표 잠금이 오래가는 이유와 영향");

  writeFileSync(file, JSON.stringify({ ...mail, ko: { "7275155": "다른 요약" } }), "utf8");
  r = apply();
  assert.equal(r.code, 0, r.out);
  assert.doesNotMatch(r.out, /한글 요약 \d+건을 채웠습니다/);
  assert.equal(await ko(), "SIBOWNER 표 잠금이 오래가는 이유와 영향"); // 덮어쓰지 않음
});

test("한글 요약: 새 메일과 함께 오면 넣을 때 바로 들어간다", { skip }, async () => {
  const html = `<a href="https://www.ibm.com/support/pages/node/9999123">Problem solving information: Test info for title_ko</a>`;
  const head = { id: "KO-TEST-1", received: "2026-12-20T05:00:00Z", subject: "Informational / Software", ko: { "Problem solving information: Test info for title_ko": "시험 안내 한글 요약" } };
  writeFileSync(join(dir, "mail", "inbox", "20261220-050000_KOTEST1.html"), `<!-- ${JSON.stringify(head)} -->\n${html}`, "utf8");
  const r = apply();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /새로 볼 메일 1통/);
  const { data } = await db.from("security_mail_items").select("kind, title, title_ko").eq("url", "https://www.ibm.com/support/pages/node/9999123").single();
  assert.deepEqual(data, { kind: "info", title: "Test info for title_ko", title_ko: "시험 안내 한글 요약" });
});

test("한글 정리: 파일 내용이 들어가고, 같으면 다시 쓰지 않고, 파일을 고치면 따라 바뀐다 (2026-12-25)", { skip }, async () => {
  const doc = "https://www.ibm.com/support/pages/node/9999123"; // 바로 앞 시험이 넣은 줄
  const file = join(dir, "mail", "brief", "a.json");
  mkdirSync(join(dir, "mail", "brief"));
  const write = (what) => writeFileSync(file, JSON.stringify([{ urls: [doc, "https://www.ibm.com/support/pages/node/9999124"], what, why: "시험 이유", action: null, basis: "page", docs: ["7300800"], checked_on: "2026-12-25" }]), "utf8");
  const brief = async () => (await db.from("security_mail_items").select("brief").eq("url", doc).single()).data.brief;
  assert.equal(await brief(), null);

  write("처음 내용");
  let r = apply();
  assert.equal(r.code, 0, r.out);
  assert.match(r.out, /한글 정리 1건을 넣었습니다/); // DB 에 없는 주소(9999124)는 세지 않는다
  assert.deepEqual(await brief(), { what: "처음 내용", why: "시험 이유", action: null, basis: "page", docs: ["7300800"], checked_on: "2026-12-25" });

  r = apply();
  assert.doesNotMatch(r.out, /한글 정리 \d+건을 넣었습니다/, r.out);

  write("고친 내용");
  r = apply();
  assert.match(r.out, /한글 정리 1건을 넣었습니다/);
  assert.equal((await brief()).what, "고친 내용");
});

test("한글 정리 칸: 내용·이유가 없는 값은 DB 가 거부한다", { skip }, async () => {
  const { error } = await db.from("security_mail_items").update({ brief: { what: "이유 없음" } }).eq("url", "https://www.ibm.com/support/pages/node/9999123");
  assert.ok(error, "check 조건이 막아야 한다");
});

test("권한: 로그인하지 않으면 한 줄도 읽을 수 없다 (RLS)", { skip }, async () => {
  const anon = createClient(url, process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, { auth: { persistSession: false } });
  const { data } = await anon.from("security_mail_items").select("url");
  assert.deepEqual(data ?? [], []);
  const { error } = await anon.from("security_mail_items").insert({ url: "https://x/1", received_at: started, kind: "info", title: "x" });
  assert.ok(error, "비로그인 넣기는 막혀야 한다");
});
