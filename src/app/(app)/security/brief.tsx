// 한글 정리 칸 — 알림 상세(/security/alerts/<id>)와 보안공지 상세(/security/<id>)가 함께 쓴다 (2026-12-25)
//
// 왜: 영문 IBM 페이지로 나가기 전에 어떤 내용인지, 왜 올렸는지, 우리가 할 일이 있는지를 한글로 먼저 보게 하려는 것.
// 글은 메일 저장 예약 작업(Claude)이 쓴다. 무엇을 보고 썼는지(원문 / 메일 글자만)를 항상 함께 보여 준다.

import type { SbBrief } from "@/lib/security-mail";

export function BriefCard({ brief }: { brief: SbBrief }) {
  const rows: [string, string][] = [
    ["어떤 내용인가", brief.what],
    ["왜 올렸나", brief.why],
    ...(brief.action ? [["할 일", brief.action] as [string, string]] : []),
  ];
  return (
    <section className="card space-y-4 p-4" aria-labelledby="ibm-brief">
      <h2 id="ibm-brief" className="font-semibold text-slate-900">한글 정리</h2>
      <dl className="space-y-4 text-sm">
        {rows.map(([label, text]) => (
          <div key={label}>
            <dt className="font-medium text-slate-500">{label}</dt>
            <dd className="mt-1 whitespace-pre-line break-words leading-6 text-slate-800">{text}</dd>
          </div>
        ))}
      </dl>
      <p className="border-t border-slate-100 pt-3 text-xs leading-5 text-slate-500">
        {brief.basis === "page"
          ? `Claude가 IBM 문서 원문을 읽고 정리했습니다${brief.checked_on ? ` (${brief.checked_on} 확인)` : ""}. 적용하기 전에 IBM 원문을 확인하세요.`
          : "IBM 원문은 로그인해야 볼 수 있어, Claude가 알림 메일과 공개된 내용만 보고 정리했습니다. 자세한 내용은 IBM 원문에서 확인하세요."}
      </p>
    </section>
  );
}
