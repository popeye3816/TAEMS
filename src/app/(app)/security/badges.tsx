// 보안공지 화면에서 함께 쓰는 작은 표시 (CVSS 점수, 판정, 출처)

import clsx from "clsx";
import { cvssLevel, SB_STATUS_LABEL, type SbStatus } from "@/lib/security-bulletins";

/** CVSS 점수: 9.0 이상 긴급(빨강), 7.0 이상 높음(주황), 4.0 이상 보통(노랑), 그 아래 낮음 — CVSS v3 등급 기준 */
export function CvssBadge({ score }: { score: number | null }) {
  if (score === null) return <span className="text-xs text-slate-400">-</span>;
  const tone =
    score >= 9 ? "bg-red-600 text-white" : score >= 7 ? "bg-orange-100 text-orange-800" : score >= 4 ? "bg-yellow-50 text-yellow-800" : "bg-slate-100 text-slate-600";
  const level = cvssLevel(score);
  // 숫자만으로는 얼마나 위험한지 알기 어려워 등급 낱말을 함께 쓴다 (예: "9.1 긴급")
  return (
    <span
      className={clsx("inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-semibold tabular-nums", tone)}
      title={`CVSS 위험도 점수 ${score.toFixed(1)} / 10 — ${level?.label ?? ""} (9.0 이상 긴급, 7.0 이상 높음, 4.0 이상 보통, 그 아래 낮음). 공지 안 CVE 중 가장 높은 점수`}
    >
      {score.toFixed(1)} {level?.label}
    </span>
  );
}

/** 판정 이름표 */
export function StatusBadge({ status }: { status: SbStatus | null }) {
  if (!status) return <span className="text-xs text-slate-400">-</span>;
  const tone = { affected: "bg-red-50 text-red-700 ring-red-200", unknown: "bg-amber-50 text-amber-800 ring-amber-200", not_affected: "bg-emerald-50 text-emerald-800 ring-emerald-200" }[status];
  return <span className={clsx("inline-block whitespace-nowrap rounded px-1.5 py-0.5 text-xs font-medium ring-1", tone)}>{SB_STATUS_LABEL[status]}</span>;
}

/** 판정 출처: 자동(규칙) / 사람 */
export function SourceBadge({ source }: { source: string }) {
  return source === "manual" ? (
    <span className="rounded bg-blue-50 px-1 text-[11px] text-blue-800" title="사람이 판정 — 자동 판정이 덮어쓰지 않습니다">사람</span>
  ) : (
    <span className="rounded bg-slate-100 px-1 text-[11px] text-slate-500" title="규칙으로 자동 판정">자동</span>
  );
}
