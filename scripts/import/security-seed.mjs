// 보안공지 첫 데이터 넣기 — 사람이 분석한 것(분석 메모, 고객사 판정용 서버, 사람 판정)을 DB 에 넣는다.
//
// 사용법 (저장소 폴더에서, 공지는 먼저 bulletins-collect.mjs 로 넣어 둔다)
//   node --env-file=.env.development.local scripts/import/security-seed.mjs <시드 JSON>            미리보기
//   node --env-file=.env.development.local scripts/import/security-seed.mjs <시드 JSON> --apply    적재
//   예: scripts/import/seed/security-seed-20261216.json
//
// 하는 일 (--apply)
//   1. notes: 공지(doc_no)의 분석 메모(analyst_note)를 넣는다. 공지가 아직 없으면 멈춘다(먼저 수집).
//   2. customers[].servers: 판정용 서버를 넣거나 고친다 (고객사·서버 이름·제품이 같으면 고침). 피처 목록은 건드리지 않는다
//      — 화면에서 붙여 넣은 실제 목록을 시드가 지우지 않도록.
//   3. customers[].verdicts: 사람 판정(source=manual)을 넣거나 고친다.
//   4. 자동 판정을 다시 돌린다 (사람 판정 자리는 그대로).
// 같은 파일을 여러 번 넣어도 중복되지 않는다. 여러 번의 API 호출이라 한 트랜잭션은 아니다 — 중간에 실패하면 같은 명령을 다시 실행.
// 실행 계정·비밀값: bulletins-collect.mjs 와 같다 (service_role, 값은 찍지 않는다).

import { readFileSync } from "node:fs";
import { createClient } from "@supabase/supabase-js";
import { SB_ACTIONS, SB_SERVER_PRODUCTS, SB_STATUSES } from "../../src/lib/security-bulletins.ts";
import { rejudge } from "../../src/lib/security-rejudge.ts";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const file = args.find((a) => a.endsWith(".json"));
if (!file) {
  console.error("사용법: node --env-file=<.env 파일> scripts/import/security-seed.mjs <시드 JSON> [--apply]");
  process.exit(2);
}
if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.SUPABASE_SECRET_KEY) {
  console.error("DB 접속 정보가 없습니다. --env-file=.env.development.local (노트북 랩) 을 붙여 실행하세요.");
  process.exit(2);
}

/** 시드 파일 검사: 틀린 값이 DB 의 check 조건에 걸리기 전에 어느 줄이 틀렸는지 알려 준다 */
function validate(seed) {
  const errors = [];
  for (const c of seed.customers ?? []) {
    const names = new Set();
    for (const s of c.servers ?? []) {
      if (!s.server_name) errors.push(`${c.name}: 서버 이름이 비었습니다`);
      if (!SB_SERVER_PRODUCTS.includes(s.product)) errors.push(`${c.name}/${s.server_name}: 제품은 ${SB_SERVER_PRODUCTS.join("·")} 중 하나`);
      if (s.version && !/^\d+(\.\d+){1,3}$/.test(s.version)) errors.push(`${c.name}/${s.server_name}: 버전 모양이 틀림 (${s.version})`);
      names.add(s.server_name);
    }
    for (const v of c.verdicts ?? []) {
      if (!SB_STATUSES.includes(v.status)) errors.push(`${c.name}/${v.doc_no}: 판정은 ${SB_STATUSES.join("·")} 중 하나`);
      if (v.action_status && !SB_ACTIONS.includes(v.action_status)) errors.push(`${c.name}/${v.doc_no}: 조치 상태가 틀림 (${v.action_status})`);
      for (const n of v.servers ?? []) if (!names.has(n)) errors.push(`${c.name}/${v.doc_no}: 서버 목록에 없는 서버 ${n}`);
    }
  }
  return errors;
}

async function main() {
  const seed = JSON.parse(readFileSync(file, "utf8").replace(/^﻿/, ""));
  const errors = validate(seed);
  if (errors.length) {
    console.error("시드 파일 오류로 멈춥니다 (DB 는 건드리지 않았습니다):");
    for (const e of errors) console.error(`  - ${e}`);
    return 1;
  }
  const db = createClient(process.env.NEXT_PUBLIC_SUPABASE_URL, process.env.SUPABASE_SECRET_KEY, { auth: { persistSession: false } });
  console.log(`DB: ${new URL(process.env.NEXT_PUBLIC_SUPABASE_URL).host}  ${apply ? "[적재]" : "[미리보기]"}`);

  // 공지 번호 → id
  const { data: bl, error: e0 } = await db.from("security_bulletins").select("id, doc_no");
  if (e0) throw new Error(`공지 조회 실패: ${e0.message}`);
  const bid = new Map(bl.map((b) => [b.doc_no, b.id]));
  const needed = new Set([...Object.keys(seed.notes ?? {}), ...(seed.customers ?? []).flatMap((c) => (c.verdicts ?? []).map((v) => v.doc_no))]);
  const missing = [...needed].filter((n) => !bid.has(n));
  if (missing.length) {
    console.error(`DB 에 없는 공지가 있습니다: ${missing.join(", ")}\n  먼저 수집하세요: node --env-file=... scripts/import/bulletins-collect.mjs --nodes ${missing.join(",")} --apply`);
    return 1;
  }

  // 1. 분석 메모
  for (const [docNo, note] of Object.entries(seed.notes ?? {})) {
    console.log(`  메모 ${docNo}: ${note.slice(0, 60)}…`);
    if (apply) {
      const { error } = await db.from("security_bulletins").update({ analyst_note: note }).eq("id", bid.get(docNo));
      if (error) throw new Error(`메모 저장 실패 (${docNo}): ${error.message}`);
    }
  }

  for (const c of seed.customers ?? []) {
    const { data: cust, error: e1 } = await db.from("customers").select("id").eq("name", c.name).maybeSingle();
    if (e1) throw new Error(`고객사 조회 실패: ${e1.message}`);
    if (!cust) {
      console.error(`고객사 "${c.name}" 가 DB 에 없습니다. 이름을 확인하세요 (고객사 화면의 이름 그대로).`);
      return 1;
    }
    // 2. 판정용 서버 (피처 목록은 건드리지 않는다)
    const sid = new Map();
    for (const s of c.servers ?? []) {
      console.log(`  서버 ${c.name}/${s.server_name} ${s.product} ${s.version ?? "(버전 없음)"}`);
      if (!apply) continue;
      const row = { customer_id: cust.id, server_name: s.server_name, product: s.product, version: s.version ?? null, edition: s.edition ?? null, note: s.note ?? null };
      const { data, error } = await db.from("security_servers").upsert(row, { onConflict: "customer_id,server_name,product" }).select("id").single();
      if (error) throw new Error(`서버 저장 실패 (${s.server_name}): ${error.message}`);
      sid.set(s.server_name, data.id);
    }
    // 3. 사람 판정 — 서버마다 한 줄. 이미 있으면(자동이든 사람이든) 사람 판정으로 덮는다
    for (const v of c.verdicts ?? []) {
      for (const n of v.servers ?? []) {
        console.log(`  판정 ${v.doc_no} ${c.name}/${n}: ${v.status}`);
        if (!apply) continue;
        const key = { bulletin_id: bid.get(v.doc_no), customer_id: cust.id, server_id: sid.get(n) };
        const row = { ...key, status: v.status, reason: v.reason, how_to_check: v.how_to_check ?? null, action_status: v.action_status ?? null, source: "manual" };
        const { data: cur } = await db.from("security_verdicts").select("id").match(key).maybeSingle();
        const { error } = cur
          ? await db.from("security_verdicts").update(row).eq("id", cur.id)
          : await db.from("security_verdicts").insert(row);
        if (error) throw new Error(`판정 저장 실패 (${v.doc_no}/${n}): ${error.message}`);
      }
    }
  }

  // 4. 자동 판정
  if (apply) {
    const r = await rejudge(db);
    console.log(`자동 판정: 공지 ${r.bulletins}건 × 서버 ${r.servers}대 → ${r.rows}줄 (새로 ${r.inserted}, 바뀜 ${r.updated}, 지움 ${r.deleted}, 사람 판정 유지 ${r.kept_manual})`);
  }
  console.log(apply ? "끝: 적재했습니다." : "끝: 미리보기라 DB 는 그대로입니다. 넣으려면 끝에 --apply");
  return 0;
}

main().then(
  (code) => (process.exitCode = code),
  (e) => {
    console.error(`실패: ${e.message}`);
    process.exitCode = 1;
  },
);
