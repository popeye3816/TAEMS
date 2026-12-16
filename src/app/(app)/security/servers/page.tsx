// 보안공지 › 판정용 서버 (/security/servers)
//
// 자동 판정에 쓰는 고객사 서버 목록. 서버마다 제품·버전·켜진 피처(Liberty)를 적는다.
//   - 켜진 피처: 서버의 messages.log 에서 마지막 CWWKF0012I 줄을 붙여 넣는다. 다른 피처가 자동으로 켠 피처까지 다 나온다.
//     비워 두면 "확인 안 함" → 피처 조건이 있는 공지는 "미확인"으로 판정된다 (추측으로 "해당 없음"을 넣지 않는다).
//   - 저장하면 그 고객사를 바로 다시 판정한다 (사람이 고친 판정은 그대로).
// 기존 고객사 › 시스템 탭과 따로 두는 이유: 그쪽은 자유 문장("WAS 6.1, 7.0/4.x")이 많아 판정에 쓸 수 없다 (2026-12-16 결정).

import { Suspense } from "react";
import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { listActiveCustomers, listServers } from "@/lib/security-db";
import { SB_PRODUCT_LABEL } from "@/lib/security-bulletins";
import { formatDateTime } from "@/lib/format";
import { ContentSkeleton, PageHeader } from "@/components/page-header";
import { DeleteServerButton, ServerForm } from "../forms";

export default function ServersPage() {
  return (
    <>
      <Link href="/security" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> 보안공지
      </Link>
      <PageHeader
        title="판정용 서버"
        description="보안공지 자동 판정에 쓰는 고객사 서버(제품·버전·켜진 피처)입니다. 저장하면 그 고객사를 바로 다시 판정합니다."
      />
      <Suspense fallback={<ContentSkeleton />}>
        <Servers />
      </Suspense>
    </>
  );
}

async function Servers() {
  await requireRole(pathRoles("/security"));
  const [servers, customers] = await Promise.all([listServers(), listActiveCustomers()]);

  return (
    <div className="space-y-4">
      <details className="card p-4">
        <summary className="cursor-pointer font-semibold text-slate-900">서버 등록</summary>
        <div className="mt-3">
          <ServerForm customers={customers} />
        </div>
      </details>

      <p className="text-sm text-slate-500">
        서버 <strong className="text-slate-800">{servers.length}대</strong> · 고객사 {new Set(servers.map((s) => s.customer_id)).size}곳
      </p>
      {servers.length === 0 ? (
        <p className="card p-8 text-center text-sm text-slate-500">등록된 서버가 없습니다. 위 「서버 등록」에서 추가하세요.</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[760px] text-sm">
            <thead className="whitespace-nowrap bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2">고객사</th>
                <th className="px-3 py-2">서버</th>
                <th className="px-3 py-2">제품 · 버전</th>
                <th className="px-3 py-2">켜진 피처</th>
                <th className="px-3 py-2">메모</th>
                <th className="px-3 py-2"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {servers.map((s) => (
                <tr key={s.id} className="align-top">
                  <td className="whitespace-nowrap px-3 py-2">{s.customer_name}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono">{s.server_name}</td>
                  <td className="whitespace-nowrap px-3 py-2">
                    {SB_PRODUCT_LABEL[s.product] ?? s.product} <span className="font-mono">{s.version ?? "버전 없음"}</span>
                    {s.edition && <span className="ml-1 text-xs text-slate-500">{s.edition}</span>}
                  </td>
                  <td className="px-3 py-2">
                    {s.product !== "Liberty" ? (
                      <span className="text-xs text-slate-400">해당 없음 (버전으로 판정)</span>
                    ) : s.features === null ? (
                      <span className="rounded bg-amber-50 px-1.5 text-xs text-amber-800">미확인</span>
                    ) : (
                      <details className="text-xs">
                        <summary className="cursor-pointer text-slate-700">{s.features.length}개 · 확인 {s.features_checked_on}</summary>
                        <p className="mt-1 max-w-md break-words font-mono text-[11px] text-slate-600">{s.features.join(", ")}</p>
                        {s.check_method && <p className="text-slate-500">{s.check_method}</p>}
                      </details>
                    )}
                  </td>
                  <td className="px-3 py-2 text-xs text-slate-600">
                    {s.note}
                    <div className="text-[11px] text-slate-400">수정 {formatDateTime(s.updated_at)}</div>
                  </td>
                  <td className="px-3 py-2">
                    <details className="text-xs">
                      <summary className="cursor-pointer text-blue-800 hover:underline" aria-label={`${s.customer_name} ${s.server_name} 고치기`}>고치기</summary>
                      <div className="mt-2 w-[44rem] max-w-[90vw] rounded-md border border-slate-200 bg-white p-3 shadow-sm">
                        <ServerForm server={s} customers={customers} />
                        <div className="mt-3 border-t border-slate-100 pt-2">
                          <DeleteServerButton id={s.id} name={s.server_name} />
                        </div>
                      </div>
                    </details>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
