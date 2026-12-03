// 적재 파일(JSON)의 글을 지식베이스(kb_articles)에 넣는다. 같은 출처(source_note)는 다시 넣지 않는다.
//
//   node --env-file=.env.local scripts/import/kb-load.mjs                                 미리보기 (.import/kb.json)
//   node --env-file=.env.local scripts/import/kb-load.mjs --apply                         적재
//   node --env-file=.env.local scripts/import/kb-load.mjs .import/worklog-kb.json         다른 파일 (작업일지 변환 결과)
//   node --env-file=.env.local scripts/import/kb-load.mjs <파일> --apply --ledger <기록 파일>
//        등록 기록을 함께 쓴다: 한 번 넣은 글은 사람이 화면에서 지워도 다시 넣지 않는다.
//        기록 파일이 없으면 지금 DB에 있는 출처로 새로 만든다 (매일 자동 등록 worklog-auto.ps1 이 쓰는 방식).
//
// 실행 계정·전제
//   - 일반 사용자. .env.local(또는 --env-file 로 준 파일)에 NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY 가 있어야 한다.
//   - SUPABASE_SECRET_KEY 는 RLS 를 넘는 관리 키라서 이 스크립트는 사람이 정한 파일만 넣는다(화면 입력 없음).
// 종료 코드: 0 정상, 1 오류 (메시지에 다음 할 일)
// 시험: node --test scripts/tests/kb-load.test.mjs  (DB 없이 도는 부분)

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { appendLedger, createLedger, parseArgs, pickFresh, readLedger } from "./kb-load-lib.mjs";

const norm = (s) => (s ?? "").toLowerCase().replace(/[\s()·\-_/]/g, "");

async function main() {
  const { apply: APPLY, file: FILE, ledger: LEDGER } = parseArgs(process.argv.slice(2));
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
    throw new Error("DB 접속 정보가 없습니다. node --env-file=.env.local … 처럼 환경 파일을 주고 실행해 주세요.");
  }
  const items = JSON.parse(readFileSync(FILE, "utf8"));
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, {
    auth: { persistSession: false },
  });

  const [ex, pr, cu] = await Promise.all([
    db.from("kb_articles").select("source_note"),
    db.from("profiles").select("id, name"),
    db.from("customers").select("id, name"),
  ]);
  // 조회 실패를 "글이 하나도 없음"으로 잘못 알면 전부 다시 넣게 되므로 바로 멈춘다
  for (const r of [ex, pr, cu]) if (r.error) throw new Error(`DB 조회 실패: ${r.error.message}`);
  const profiles = pr.data;
  const customers = cu.data;
  const inDb = new Set(ex.data.map((e) => e.source_note).filter(Boolean));

  // 등록 기록: 파일이 없으면(처음) DB 내용이 곧 기록이다. 실제 파일은 --apply 때만 만든다(미리보기는 아무것도 쓰지 않음).
  let ledger = null;
  if (LEDGER) {
    ledger = readLedger(LEDGER);
    if (ledger === null) {
      ledger = new Set(inDb);
      if (APPLY) {
        createLedger(LEDGER, inDb);
        console.log(`등록 기록 파일을 새로 만들었습니다: ${LEDGER} (DB에 있는 출처 ${inDb.size}건)`);
      }
    }
  }
  const { fresh, inDbCount, deletedCount } = pickFresh(items, inDb, ledger);

  const rows = fresh.map((i) => {
    const author = profiles.filter((p) => p.name === i.author_name);
    // 이름이 정확히 같은 고객사를 먼저, 없으면 부분 일치가 하나뿐일 때만 연결
    const exact = customers.filter((c) => norm(c.name) === norm(i.customer_name));
    const customer = !i.customer_name
      ? []
      : exact.length
        ? exact
        : customers.filter((c) => norm(c.name).includes(norm(i.customer_name)) || norm(i.customer_name).includes(norm(c.name)));
    return {
      kind: i.kind,
      status: i.status,
      title: i.title,
      category: i.category,
      // 주제: 2026-11-29 분류 개편으로 생긴 칸. 예전 파일(.import/kb.json)에는 없으므로 '기타'로 넣는다.
      topic: i.topic ?? "기타",
      product: i.product,
      environment: i.environment,
      tags: i.tags,
      symptom: i.symptom ?? null,
      cause: i.cause ?? null,
      solution: i.solution ?? null,
      content: i.content ?? null,
      source_note: i.source_note,
      author_id: author.length === 1 ? author[0].id : null,
      customer_id: customer.length === 1 ? customer[0].id : null,
    };
  });

  console.log(
    `${APPLY ? "[적재]" : "[미리보기]"} ${FILE} — 전체 ${items.length}건, 이미 있음 ${inDbCount}건` +
      (LEDGER ? `, 예전에 넣었다가 지워진 글 ${deletedCount}건(다시 넣지 않음)` : "") +
      `, 새로 넣을 것 ${rows.length}건`,
  );
  for (const r of rows) console.log(`  ${r.status === "draft" ? "초안" : "게시"}  ${r.title.slice(0, 50)}${r.customer_id ? "  (고객사 연결)" : ""}`);
  if (!APPLY) return console.log("실제로 넣으려면 --apply를 붙이세요.");
  if (rows.length) {
    const { error } = await db.from("kb_articles").insert(rows);
    if (error) throw new Error(`적재 실패: ${error.message}`);
    // DB에 들어간 뒤에 기록한다. 기록이 실패해도 다음 실행 때 DB의 출처로 다시 걸러지므로 중복은 생기지 않는다.
    if (LEDGER) appendLedger(LEDGER, rows.map((r) => r.source_note));
  }
  console.log(`적재 완료 (${rows.length}건)`);
}

try {
  await main();
} catch (err) {
  console.error(`오류: ${err.message}`);
  process.exitCode = 1;
}
