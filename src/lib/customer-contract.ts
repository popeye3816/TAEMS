// 고객사 계약 종료·삭제에 쓰는 순수 함수 (DB 접속 없음, 서버·클라이언트 양쪽에서 사용)
// 시험: npm run test:kb 와 같은 방식 — scripts/tests/customer-contract.test.mjs

/**
 * "YYYY-MM-DD" 모양이고 실제로 있는 날짜인지 확인한다.
 * 2026-02-30 처럼 모양만 맞는 날짜는 거짓. (자바스크립트의 Date 는 이런 값을 3월 2일로 넘겨 버리므로 다시 비교한다)
 */
export function isValidDate(v: string | null | undefined): boolean {
  if (!v || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const [y, m, d] = v.split("-").map(Number);
  const date = new Date(Date.UTC(y, m - 1, d));
  return date.getUTCFullYear() === y && date.getUTCMonth() === m - 1 && date.getUTCDate() === d;
}

export type DeleteBlockers = { issues: number; done_inspections: number; report_files: number };

/**
 * 삭제를 막아야 하면 이유를 설명하는 문장을, 삭제해도 되면 null 을 돌려준다.
 * 인자: DB 함수 customer_delete_blockers 의 결과(이슈·완료한 점검·결과서 파일 건수)
 * 하나라도 있으면 지원 이력이므로 삭제 대신 계약 종료를 쓰게 안내한다.
 */
export function deleteBlockMessage(b: DeleteBlockers): string | null {
  const parts = [
    b.issues > 0 && `이슈 ${b.issues}건`,
    b.done_inspections > 0 && `완료한 점검 ${b.done_inspections}건`,
    b.report_files > 0 && `결과서 파일 ${b.report_files}건`,
  ].filter(Boolean);
  if (parts.length === 0) return null;
  return `지원 이력(${parts.join(", ")})이 있어 삭제할 수 없습니다. 이력을 남기려면 삭제 대신 "계약 종료"를 사용하세요.`;
}

/**
 * 계약종료 표시에 쓰는 문장. 예: "2026-11-30 계약 종료 · 재계약 안 함"
 * 종료일이 없는 고객사(이 기능 이전에 종료 처리)는 "계약 종료 (종료일 기록 없음)".
 */
export function endedSummary(endedOn: string | null, reason: string | null): string {
  const head = endedOn ? `${endedOn} 계약 종료` : "계약 종료 (종료일 기록 없음)";
  return reason ? `${head} · ${reason}` : head;
}
