// kb-load.mjs 가 쓰는 순수 함수 모음 (DB 없이 시험할 수 있게 따로 둔다)
//
// 등록 기록(ledger) 파일이란
//   지식베이스에 한 번이라도 넣은 글의 출처(source_note)를 한 줄에 하나씩 적어 두는 파일이다.
//   중복은 원래 DB의 source_note 로 막지만, 사람이 화면에서 초안을 지우면 DB에서 사라져
//   다음 날 자동 등록이 같은 글을 또 넣게 된다. 그래서 "넣은 적이 있다"는 사실을 파일에 따로 남긴다.
//   파일은 UTF-8, '#' 으로 시작하는 줄과 빈 줄은 설명으로 보고 건너뛴다.
//
// 시험: node --test scripts/tests/kb-load.test.mjs

import { appendFileSync, existsSync, readFileSync, writeFileSync } from "node:fs";

/**
 * 명령줄 인자를 읽는다.
 * 인자: argv — process.argv.slice(2)
 * 돌려주는 값: { apply, file, ledger } — ledger 는 --ledger 다음 값(없으면 null)
 * 오류: --ledger 뒤에 파일 이름이 없으면 Error (메시지에 올바른 사용법)
 */
export function parseArgs(argv) {
  const i = argv.indexOf("--ledger");
  let ledger = null;
  if (i >= 0) {
    ledger = argv[i + 1];
    if (!ledger || ledger.startsWith("--")) {
      throw new Error("--ledger 뒤에 등록 기록 파일 경로를 적어 주세요. 예: --ledger .import/auto/등록기록.txt");
    }
  }
  // 등록 기록 파일 이름은 .json 이 아니므로 아래 찾기에 섞이지 않는다
  const file = argv.find((a, n) => a.endsWith(".json") && argv[n - 1] !== "--ledger") ?? ".import/kb.json";
  return { apply: argv.includes("--apply"), file, ledger, refresh: argv.includes("--refresh-drafts") };
}

// 다시 바꿀 칸: 글의 모양(나누기 규칙)이 바뀌면 달라지는 칸만. 제목·분류·태그·고객사는 사람이 화면에서
// 고쳤을 수도 있고 모양과 상관없으므로 건드리지 않는다.
export const REFRESH_FIELDS = ["symptom", "cause", "solution", "content"];

/**
 * 이미 들어간 초안을 새 변환 결과로 바꿀 계획을 세운다 (DB는 건드리지 않음).
 * 인자: items — 새로 변환한 적재 파일의 글, rows — DB 의 글 [{id, source_note, status, updated_by, symptom, …}]
 * 돌려주는 값: { updates: [{id, title, fields}], edited, published, same, missing }
 *   updates   — 바꿀 글과 바뀌는 칸만 담은 fields
 *   edited    — 사람이 고치거나 게시·초안 전환을 한 적이 있어(updated_by 있음) 건너뛴 건수
 *   published — 게시된 글이라 건너뛴 건수 (게시된 글은 사람이 확인한 글이므로 자동으로 바꾸지 않는다)
 *   same      — 이미 새 모양과 같은 건수
 *   missing   — DB 에 없는 글(아직 안 넣었거나 지워짐) 건수 — 새로 넣는 일은 이 기능이 하지 않는다
 */
export function planRefresh(items, rows) {
  const bySource = new Map(rows.map((r) => [r.source_note, r]));
  const plan = { updates: [], edited: 0, published: 0, same: 0, missing: 0 };
  for (const i of items) {
    const row = bySource.get(i.source_note);
    if (!row) plan.missing++;
    else if (row.status !== "draft") plan.published++;
    else if (row.updated_by) plan.edited++;
    else {
      const fields = {};
      for (const k of REFRESH_FIELDS) if ((i[k] ?? null) !== (row[k] ?? null)) fields[k] = i[k] ?? null;
      if (Object.keys(fields).length) plan.updates.push({ id: row.id, title: i.title, fields });
      else plan.same++;
    }
  }
  return plan;
}

/**
 * 등록 기록 파일을 읽는다.
 * 돌려주는 값: 출처 모음(Set). 파일이 없으면 null (처음 실행 — 호출한 쪽이 DB 내용으로 새로 만든다)
 */
export function readLedger(path) {
  if (!existsSync(path)) return null;
  // utf-8 BOM(메모장으로 고친 경우)이 첫 줄에 붙지 않게 떼어 낸다
  const text = readFileSync(path, "utf8").replace(/^﻿/, "");
  return new Set(
    text
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l && !l.startsWith("#")),
  );
}

/**
 * 등록 기록 파일을 처음 만든다 (이미 DB에 있는 출처를 모두 적는다).
 * 인자: path — 파일 경로, notes — 출처 목록
 * 이미 파일이 있으면 덮어쓰지 않고 Error — 지운 글의 기록이 사라지는 것을 막기 위함.
 */
export function createLedger(path, notes) {
  if (existsSync(path)) throw new Error(`등록 기록 파일이 이미 있습니다: ${path}`);
  const head = "# 지식베이스에 자동 등록한 글의 출처 (한 줄에 하나). 지우면 같은 글이 다시 들어갈 수 있으니 고치지 마세요.\n";
  writeFileSync(path, head + [...notes].sort().map((n) => `${n}\n`).join(""), "utf8");
}

/** 새로 넣은 출처를 등록 기록 파일 끝에 덧붙인다. */
export function appendLedger(path, notes) {
  if (notes.length) appendFileSync(path, notes.map((n) => `${n}\n`).join(""), "utf8");
}

/**
 * 넣을 글만 고른다.
 * 인자: items — 적재 파일의 글 목록, inDb — DB에 있는 출처 Set, ledger — 등록 기록 Set 또는 null
 * 돌려주는 값: { fresh, inDbCount, deletedCount }
 *   fresh        — 새로 넣을 글
 *   inDbCount    — DB에 이미 있어서 뺀 건수
 *   deletedCount — DB에는 없지만 예전에 넣은 적이 있어 뺀 건수 (사람이 지운 초안)
 * 같은 파일 안에 출처가 두 번 나오면 처음 것만 넣는다 (DB 유일 조건 위반을 미리 막는다).
 */
export function pickFresh(items, inDb, ledger) {
  const fresh = [];
  const seen = new Set();
  let inDbCount = 0;
  let deletedCount = 0;
  for (const i of items) {
    if (inDb.has(i.source_note)) inDbCount++;
    else if (ledger?.has(i.source_note)) deletedCount++;
    else if (!seen.has(i.source_note)) {
      seen.add(i.source_note);
      fresh.push(i);
    }
  }
  return { fresh, inDbCount, deletedCount };
}
