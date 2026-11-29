// 단위 시험: src/lib/customer-contract.ts (고객사 계약 종료·삭제에 쓰는 순수 함수)
//
// 실행: npm run test:customer     (= node --test scripts/tests/customer-contract.test.mjs)
// 전제: Node 24 이상(.ts 파일을 그대로 불러온다). DB·브라우저 없이 돈다.
// DB 와 붙인 시험은 scripts/tests/customer-contract-db.test.sql 참고.

import { test } from "node:test";
import assert from "node:assert/strict";
import { deleteBlockMessage, endedSummary, isValidDate } from "../../src/lib/customer-contract.ts";

test("isValidDate: 실제로 있는 YYYY-MM-DD 만 참", () => {
  for (const ok of ["2026-11-30", "2024-02-29", "2026-01-01", "2026-12-31"]) assert.equal(isValidDate(ok), true, ok);
});

test("isValidDate: 없는 날짜·다른 모양·빈 값은 거짓", () => {
  // 2026-02-30 은 모양은 맞지만 없는 날짜, 2025-02-29 는 윤년이 아님
  for (const bad of ["2026-02-30", "2025-02-29", "2026-13-01", "2026-00-10", "2026-11-31", "2026-1-5", "20261130", "2026/11/30",
                     "30-11-2026", "오늘", "", " ", null, undefined, "2026-11-30T00:00:00", "2026-11-30; drop table customers"]) {
    assert.equal(isValidDate(bad), false, String(bad));
  }
});

test("deleteBlockMessage: 이력이 없으면 null (삭제 가능)", () => {
  assert.equal(deleteBlockMessage({ issues: 0, done_inspections: 0, report_files: 0 }), null);
});

test("deleteBlockMessage: 이력이 하나라도 있으면 막고, 있는 것만 문장에 넣는다", () => {
  const one = deleteBlockMessage({ issues: 2, done_inspections: 0, report_files: 0 });
  assert.match(one, /이슈 2건/);
  assert.doesNotMatch(one, /점검|결과서/);
  assert.match(one, /계약 종료/); // 대신 무엇을 하면 되는지 알려 준다

  const all = deleteBlockMessage({ issues: 1, done_inspections: 3, report_files: 5 });
  assert.match(all, /이슈 1건, 완료한 점검 3건, 결과서 파일 5건/);

  assert.match(deleteBlockMessage({ issues: 0, done_inspections: 0, report_files: 1 }), /결과서 파일 1건/);
});

test("endedSummary: 종료일·사유가 있는 만큼만 보여 준다", () => {
  assert.equal(endedSummary("2026-11-30", "재계약 안 함"), "2026-11-30 계약 종료 · 재계약 안 함");
  assert.equal(endedSummary("2026-11-30", null), "2026-11-30 계약 종료");
  // 이 기능이 생기기 전에 종료 처리한 고객사는 종료일이 없다
  assert.equal(endedSummary(null, null), "계약 종료 (종료일 기록 없음)");
  assert.equal(endedSummary(null, "타사 전환"), "계약 종료 (종료일 기록 없음) · 타사 전환");
});
