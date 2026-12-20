// 아사나(제니퍼 본사 문의) 정리 문서(md)를 지식베이스의 아사나 문의 표(asana_tasks)에 넣는다.
//
// 사용법 (저장소 폴더에서)
//   node --env-file=.env.development.local scripts/import/asana-load.mjs <정리 문서.md …>            미리보기 (DB 를 읽기만)
//   node --env-file=.env.development.local scripts/import/asana-load.mjs <정리 문서.md …> --apply    적재
//   (운영 DB 에 넣을 때는 --env-file=.env.local. 운영 적재는 관리자 승인 후에 한다 — 저장소 CLAUDE.md)
//   예: ... asana-load.mjs "C:/work/doc/claude_code/jennifer/아사나_이슈정리_20261214-20261220.md"
//   여러 문서를 한 번에 주면 정리 기간 순서대로 반영한다 (앞 주의 미결이 뒤 주에서 답변되는 경우).
//
// 정리 문서: 매주 월요일 예약 작업(asana-jennifer-weekly)이 C:\work\doc\claude_code\jennifer\ 에 만드는
//   아사나_이슈정리_<시작일>-<끝일>.md. 형식은 src/lib/asana.ts 맨 위 설명.
// 실행 계정: 이 PC 의 일반 사용자. DB 접속은 .env 파일의 SUPABASE_SECRET_KEY(service_role) 로 한다 — 비밀값은 화면에 찍지 않는다.
//
// 하는 일
//   1. 문서를 읽어 검사한다 (parseAsanaDoc). 작업번호가 없는 절 등 오류가 하나라도 있으면 DB 를 건드리지 않고 멈춘다.
//      IP·메일·전화·비밀값이 남아 있으면 가리고, 무엇을 가렸는지 보여 준다.
//   2. DB 의 지금 내용과 비교해 "새로 넣을 것 / 고칠 것 / 건너뛸 것"을 보여 준다 (미리보기).
//      - DB 에 이미 더 최근에 확인한 내용이 있으면(예: 지난 문서를 다시 적재) 그 작업은 건너뛴다 → 덧붙인 답변이 지워지지 않는다.
//      - "지난주 미결 다시 확인" 절은 DB 에 있던 작업의 답변 뒤에 덧붙인다 (mergeFollowup). DB 에 없는 작업이면 알리고 건너뛴다.
//   3. --apply 면 DB 함수 load_asana_tasks 를 한 번 부른다. 함수 하나가 한 트랜잭션이라 실패하면 아무것도 바뀌지 않는다.
//   4. 다시 읽어 넣은 작업의 상태·마지막 확인일이 뜻대로 들어갔는지 확인한다.
// 같은 문서를 여러 번 넣어도 중복되지 않는다 (작업번호가 같으면 덮어쓴다).
// 종료 코드: 0 정상, 1 오류(문서 형식·DB), 2 사용법 오류
// 시험: npm run test:asana (문서 읽기·가리기·합치기), scripts/tests/asana-db.test.sql (DB 함수)

import { readFileSync } from "node:fs";
import { basename } from "node:path";
import { createClient } from "@supabase/supabase-js";
import { ASANA_STATUS_LABEL, mergeFollowup, parseAsanaDoc } from "../../src/lib/asana.ts";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const files = args.filter((a) => a.toLowerCase().endsWith(".md"));

if (files.length === 0) {
  console.error("사용법: node --env-file=.env.development.local scripts/import/asana-load.mjs <정리 문서.md …> [--apply]");
  console.error("  예: ... asana-load.mjs C:/work/doc/claude_code/jennifer/아사나_이슈정리_20261214-20261220.md");
  process.exit(2);
}

// 1. 문서 읽기·검사 (DB 접속 전에 끝낸다: 형식이 틀리면 DB 를 아예 건드리지 않는다)
const docs = [];
let bad = false;
for (const file of files) {
  let md;
  try {
    md = readFileSync(file, "utf8");
  } catch (e) {
    console.error(`문서를 읽지 못했습니다: ${file}\n  ${e.message}\n  경로가 맞는지, 따옴표로 감쌌는지 확인해 주세요.`);
    process.exit(1);
  }
  const doc = parseAsanaDoc(md, basename(file));
  console.log(`문서: ${basename(file)}`);
  console.log(`  기간 ${doc.period ? `${doc.period.from} ~ ${doc.period.to}` : "(모름)"}, 작업 ${doc.tasks.length}건, 미결 다시 확인 ${doc.followups.length}건`);
  for (const w of doc.warnings) console.log(`  확인: ${w}`);
  if (doc.errors.length) {
    bad = true;
    for (const e of doc.errors) console.error(`  오류: ${e}`);
  }
  docs.push(doc);
}
if (bad) {
  console.error("형식 오류가 있어 멈춥니다 (DB 는 건드리지 않았습니다). 문서를 고친 뒤 다시 실행해 주세요.");
  process.exit(1);
}
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
  console.error("DB 접속 정보가 없습니다. --env-file=.env.development.local (노트북) 또는 .env.local (운영) 을 붙여 실행하세요.");
  process.exit(2);
}
// 정리 기간 순서로 (앞 주 → 뒤 주). 기간이 같으면 준 순서대로.
docs.sort((a, b) => (a.period?.to ?? "").localeCompare(b.period?.to ?? ""));

// 2~4 단계. DB 에 접속한 뒤에는 process.exit() 로 바로 끝내지 않고 process.exitCode 에 넣는다.
// (Windows 의 Node 24 는 네트워크 연결이 닫히는 도중에 강제 종료하면 "Assertion failed … async.c" 로 비정상 종료한다.)
async function main() {
  const host = new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host;
  console.log(`\nDB: ${host}`);
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });

  // 문서에 나온 작업번호의 지금 DB 내용을 읽는다
  const ids = [...new Set(docs.flatMap((d) => [...d.tasks.map((t) => t.task_id), ...d.followups.map((f) => f.task_id)]))];
  const { data: existing, error } = await db
    .from("asana_tasks")
    .select("task_id, project, title, customer, poster, reason, answer, result, status, mail_date, first_seen, last_checked, source_doc")
    .in("task_id", ids);
  if (error) {
    console.error(`DB 조회 실패: ${error.message}`);
    if (/asana_tasks/.test(error.message)) console.error("  아사나 표가 없습니다. 마이그레이션(20261220000000_asana_tasks.sql)을 먼저 적용해 주세요.");
    return 1;
  }

  // current: 작업번호 → 지금 상태 (DB 내용에서 시작해 문서를 차례로 반영). changed: 이번에 넣을 작업번호.
  const current = new Map(existing.map((r) => [r.task_id, r]));
  const inDb = new Set(current.keys());
  const changed = new Set();
  const notes = [];

  for (const doc of docs) {
    for (const t of doc.tasks) {
      const prev = current.get(t.task_id);
      if (prev && prev.last_checked > t.last_checked) {
        notes.push(`건너뜀 ${t.task_id} ${t.title} — DB 에 더 최근(${prev.last_checked}) 확인 내용이 있음`);
        continue;
      }
      current.set(t.task_id, t);
      changed.add(t.task_id);
    }
    for (const f of doc.followups) {
      const prev = current.get(f.task_id);
      if (!prev) {
        notes.push(`건너뜀 ${f.task_id} ${f.title} — 미결 다시 확인인데 DB 에 원래 작업이 없음 (처음 정리한 문서를 먼저 적재해 주세요)`);
        continue;
      }
      current.set(f.task_id, mergeFollowup(prev, f, doc.source));
      changed.add(f.task_id);
    }
  }

  const rows = [...changed].map((id) => current.get(id));
  const fresh = rows.filter((r) => !inDb.has(r.task_id));
  console.log(`\n미리보기: 새로 넣을 작업 ${fresh.length}건, 고칠 작업 ${rows.length - fresh.length}건, 건너뜀 ${notes.length}건`);
  for (const r of rows) {
    console.log(`  ${inDb.has(r.task_id) ? "고침" : "새로"} ${r.task_id} [${ASANA_STATUS_LABEL[r.status]}] ${r.title}`);
  }
  for (const n of notes) console.log(`  ${n}`);

  if (!apply) {
    console.log("\n미리보기만 했습니다 (DB 는 바뀌지 않았습니다). 넣으려면 같은 명령 끝에 --apply 를 붙이세요.");
    return 0;
  }
  if (rows.length === 0) {
    console.log("\n넣을 것이 없습니다.");
    return 0;
  }

  // 3. 적재 (한 트랜잭션)
  const { data: res, error: e2 } = await db.rpc("load_asana_tasks", { p_tasks: rows });
  if (e2) {
    console.error(`적재 실패 (DB 는 바뀌지 않았습니다): ${e2.message}`);
    return 1;
  }
  const r0 = res?.[0] ?? { inserted: 0, updated: 0 };
  console.log(`\n적재: 새로 ${r0.inserted}건, 고침 ${r0.updated}건`);

  // 4. 다시 읽어 확인: 넣은 작업 모두가 있고 상태·마지막 확인일이 같은가
  const { data: after, error: e3 } = await db.from("asana_tasks").select("task_id, status, last_checked").in("task_id", [...changed]);
  if (e3) {
    console.error(`확인 조회 실패: ${e3.message} (적재는 끝났을 수 있습니다. 화면에서 확인해 주세요)`);
    return 1;
  }
  const got = new Map(after.map((r) => [r.task_id, r]));
  const wrong = rows.filter((r) => {
    const g = got.get(r.task_id);
    return !g || g.status !== r.status || g.last_checked < r.last_checked;
  });
  if (wrong.length) {
    console.error(`확인 실패 ${wrong.length}건: ${wrong.map((w) => w.task_id).join(", ")}`);
    return 1;
  }
  console.log(`확인: 넣은 ${rows.length}건 모두 상태·확인일이 맞습니다.`);
  return 0;
}

main()
  .then((code) => {
    process.exitCode = code;
  })
  .catch((e) => {
    console.error(`오류: ${e.message}`);
    process.exitCode = 1;
  });
