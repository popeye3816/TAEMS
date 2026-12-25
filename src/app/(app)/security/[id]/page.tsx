// 보안공지 상세 화면 (/security/<id>)
//
// 화면 구성 (위에서 아래로)
//   1. 머리: 제목, CVSS, 문서 번호·게시일·제품
//   1-1. 한글 정리: 어떤 내용인지·왜 올렸는지·할 일 (메일로 온 공지만, 2026-12-25), 그 아래 IBM 원문 링크
//   2. 고객사 판정 요약 (해당·미확인·해당 없음 고객사 수)
//   3. 공지 내용: 요약, CVE 표(점수·CWE·벡터), 영향 버전, 해당 조건 피처, APAR/iFix·근본 해결, 우회책, 조치 원문
//   4. 분석 메모 (사람이 덧붙인 것 — 재수집해도 남는다)
//   5. 고객사별 판정 표: 고객사마다 요약 판정 + 서버별 판정·근거·확인 방법·조치 상태. 줄마다 "고치기"
// 공지 원문(영어)은 그대로 보여 준다. 판정 근거·확인 방법은 한국어로 자동 생성되거나 사람이 적은 것이다.

import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { getBulletin, getBulletinBrief, listVerdicts, type SbVerdict } from "@/lib/security-db";
import { SB_PRODUCT_LABEL, SB_STATUS_LABEL, customerStatus, type SbStatus } from "@/lib/security-bulletins";
import { formatDateTime } from "@/lib/format";
import { ContentSkeleton } from "@/components/page-header";
import { CvssBadge, SourceBadge, StatusBadge } from "../badges";
import { BriefCard } from "../brief";
import { NoteForm, TitleForm, VerdictEditor } from "../forms";

type Props = PageProps<"/security/[id]">;

export default function BulletinPage({ params }: Props) {
  return (
    <>
      <Link href="/security" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> 보안공지
      </Link>
      <Suspense fallback={<ContentSkeleton />}>
        <Bulletin params={params} />
      </Suspense>
    </>
  );
}

async function Bulletin({ params }: Pick<Props, "params">) {
  await requireRole(pathRoles("/security"));
  const { id } = await params;
  const b = await getBulletin(id);
  if (!b) notFound();
  const [verdicts, brief] = await Promise.all([listVerdicts(b.id), getBulletinBrief(b.doc_no)]);

  // 고객사별로 묶고 요약 판정을 붙인다. 해당 → 미확인 → 해당 없음 순으로, 같은 판정 안에서는 이름 순
  const byCustomer = new Map<string, SbVerdict[]>();
  for (const v of verdicts) byCustomer.set(v.customer_id, [...(byCustomer.get(v.customer_id) ?? []), v]);
  const order: Record<SbStatus, number> = { affected: 0, unknown: 1, not_affected: 2 };
  const groups = [...byCustomer.values()]
    .map((rows) => ({ rows, status: customerStatus(rows.map((r) => r.status))! }))
    .sort((a, c) => order[a.status] - order[c.status] || a.rows[0].customer_name.localeCompare(c.rows[0].customer_name, "ko"));
  const count = (s: SbStatus) => groups.filter((g) => g.status === s).length;

  return (
    <div className="mx-auto max-w-6xl space-y-5">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
          <CvssBadge score={b.max_cvss} />
          <span className="font-mono" title="IBM 지원 문서 번호">IBM #{b.doc_no}</span>
          <span>게시 {b.published_on ?? "-"}</span>
          {b.modified_on && b.modified_on !== b.published_on && <span>수정 {b.modified_on}</span>}
          <span>{b.products.map((x) => SB_PRODUCT_LABEL[x] ?? x).join(", ")}</span>
          <span title={`수집 출처: ${b.source}`}>수집 {formatDateTime(b.collected_at)}</span>
        </div>
        {/* 한글 제목(크게) + 영문 원제목(아래 작게). 한글 제목은 사람이 고친 값, 없으면 규칙으로 만든 값 */}
        <h1 className="text-xl font-semibold text-slate-900">{b.ko_title}</h1>
        <p className="text-sm text-slate-500" lang="en">{b.title}</p>
        <TitleForm id={b.id} value={b.title_ko} auto={b.auto_ko_title} />
      </header>

      {brief && <BriefCard brief={brief} />}
      {/* 한글로 내용을 확인한 뒤 IBM 으로 가도록 정리 아래에 둔다 (2026-12-25 사용자 요청) */}
      <a href={b.url} target="_blank" rel="noreferrer noopener" className="btn-secondary inline-flex items-center gap-1">
        IBM 페이지에서 원문 보기 <ExternalLink className="size-4" aria-label="(새 탭)" />
      </a>

      {b.kind === "security" && (
        <section className="card flex flex-wrap items-center gap-3 p-4 text-sm" aria-label="고객사 판정 요약">
          <span className="font-medium text-slate-800">고객사 판정</span>
          <a href="#verdicts" className="rounded-md border border-red-200 bg-red-50 px-3 py-1 text-red-800">해당 <strong className="tabular-nums">{count("affected")}</strong></a>
          <a href="#verdicts" className="rounded-md border border-amber-200 bg-amber-50 px-3 py-1 text-amber-900">미확인 <strong className="tabular-nums">{count("unknown")}</strong></a>
          <a href="#verdicts" className="rounded-md border border-emerald-200 bg-emerald-50 px-3 py-1 text-emerald-900">해당 없음 <strong className="tabular-nums">{count("not_affected")}</strong></a>
          <span className="text-xs text-slate-500">고객사 단위: 서버 중 하나라도 해당이면 해당, 아니면 미확인이 하나라도 있으면 미확인</span>
        </section>
      )}

      <div className="grid gap-4 lg:grid-cols-2">
        <section className="card space-y-3 p-4">
          <h2 className="font-semibold text-slate-900">요약</h2>
          <p className="text-sm leading-6 text-slate-800">{b.summary ?? "-"}</p>
          <dl className="grid grid-cols-[7rem_1fr] gap-x-3 gap-y-2 text-sm">
            <dt className="text-slate-500">영향 버전</dt>
            <dd>
              {b.affected.length ? (
                <ul>{b.affected.map((a, i) => <li key={i}>{SB_PRODUCT_LABEL[a.product] ?? a.product} <span className="font-mono">{a.label}</span></li>)}</ul>
              ) : <span className="text-amber-700">읽지 못함 — 원문 확인</span>}
            </dd>
            <dt className="text-slate-500">해당 조건 피처</dt>
            <dd>
              {b.features.length ? (
                <>
                  <span className="font-mono">{b.features.join(", ")}</span>
                  <p className="text-xs text-slate-500">Liberty 는 이 피처가 실제로 켜진 서버만 해당. 다른 피처가 자동으로 켜기도 한다(collectiveMember → restConnector-2.0 등) — messages.log 의 CWWKF0012I 로 확인</p>
                </>
              ) : <span className="text-slate-500">없음 (버전으로 판정)</span>}
            </dd>
            <dt className="text-slate-500">APAR / iFix</dt>
            <dd className="font-mono">{b.apars.join(", ") || "-"}</dd>
            <dt className="text-slate-500">근본 해결</dt>
            <dd>{b.target_fixes.join(", ") || "-"}</dd>
            <dt className="text-slate-500">우회책</dt>
            <dd>{b.workarounds ?? "-"}</dd>
          </dl>
        </section>

        <section className="card space-y-3 p-4">
          <h2 className="font-semibold text-slate-900">취약점 (CVE {b.cves.length}건)</h2>
          <ul className="space-y-3">
            {b.cves.map((c) => (
              <li key={c.id} className="text-sm">
                <div className="flex flex-wrap items-center gap-2">
                  <CvssBadge score={c.cvss} />
                  <span className="font-mono font-medium">{c.id}</span>
                  {c.cvss_source && <span className="text-xs text-slate-500">점수 출처 {c.cvss_source}</span>}
                </div>
                {c.cwe && <p className="mt-1 text-xs text-slate-600">{c.cwe}</p>}
                {c.description && <p className="mt-1 leading-6 text-slate-800">{c.description}</p>}
                {c.vector && <p className="mt-1 break-all font-mono text-[11px] text-slate-500">{c.vector}</p>}
              </li>
            ))}
          </ul>
        </section>
      </div>

      {b.remediation && (
        <details className="card p-4 text-sm">
          <summary className="cursor-pointer font-semibold text-slate-900">조치 원문 (Remediation/Fixes)</summary>
          <p className="mt-2 whitespace-pre-line leading-6 text-slate-800">{b.remediation}</p>
        </details>
      )}

      <section className="card space-y-2 p-4">
        <h2 className="font-semibold text-slate-900">분석 메모</h2>
        <NoteForm id={b.id} note={b.analyst_note} />
      </section>

      {b.kind === "security" && (
        <section id="verdicts" className="space-y-2">
          <h2 className="font-semibold text-slate-900">고객사별 판정 ({groups.length}곳)</h2>
          <p className="text-xs text-slate-500">
            자동 판정 규칙: 제품이 다르면 해당 없음 → 버전이 범위 밖이면 해당 없음 → Liberty 피처 조건이 있으면 켜진 피처 목록으로 판정(목록이 없으면 미확인) → 그 밖은 해당.
            서버 정보는 <Link href="/security/servers" className="text-blue-800 hover:underline">판정용 서버</Link>에서 고칩니다. 사람이 고친 판정은 자동 판정이 덮어쓰지 않습니다.
          </p>
          {groups.length === 0 ? (
            <p className="card p-6 text-center text-sm text-slate-500">판정한 고객사가 없습니다. 판정용 서버를 등록하면 자동으로 판정됩니다.</p>
          ) : (
            <div className="card overflow-x-auto">
              <table className="w-full min-w-[860px] text-sm">
                <thead className="whitespace-nowrap bg-slate-50 text-left text-xs text-slate-500">
                  <tr>
                    <th className="px-3 py-2">고객사</th>
                    <th className="px-3 py-2">서버</th>
                    <th className="px-3 py-2">판정</th>
                    <th className="px-3 py-2">근거 · 확인 방법</th>
                    <th className="px-3 py-2">조치</th>
                    <th className="px-3 py-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {groups.flatMap((g) =>
                    g.rows.map((v, i) => (
                      <tr key={v.id} className="align-top">
                        {i === 0 && (
                          <td rowSpan={g.rows.length} className="border-r border-slate-100 px-3 py-2">
                            <Link href={`/customers/${v.customer_id}`} className="font-medium text-slate-900 hover:underline">{v.customer_name}</Link>
                            <div className="mt-1"><StatusBadge status={g.status} /></div>
                          </td>
                        )}
                        <td className="whitespace-nowrap px-3 py-2">
                          {v.server_name ? (
                            <>
                              <span className="font-mono">{v.server_name}</span>
                              <div className="text-xs text-slate-500">{SB_PRODUCT_LABEL[v.server_product ?? ""] ?? v.server_product} {v.server_version}</div>
                            </>
                          ) : <span className="text-xs text-slate-500">(고객사 전체)</span>}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2">
                          <StatusBadge status={v.status} /> <SourceBadge source={v.source} />
                        </td>
                        <td className="px-3 py-2">
                          <p className="leading-5 text-slate-800">{v.reason ?? "-"}</p>
                          {v.how_to_check && <p className="mt-1 text-xs leading-5 text-slate-500">확인·조치: {v.how_to_check}</p>}
                          {v.source === "manual" && (
                            <p className="mt-1 text-[11px] text-slate-400">{v.updated_by_name ?? "시드"} · {formatDateTime(v.updated_at)}</p>
                          )}
                        </td>
                        <td className="whitespace-nowrap px-3 py-2 text-xs">{v.action_status ?? "-"}</td>
                        <td className="px-3 py-2">
                          <VerdictEditor
                            verdict={{ id: v.id, status: v.status, reason: v.reason, how_to_check: v.how_to_check, action_status: v.action_status, source: v.source }}
                            label={`${v.customer_name} ${v.server_name ?? ""} 판정 고치기`}
                          />
                        </td>
                      </tr>
                    )),
                  )}
                </tbody>
              </table>
            </div>
          )}
          <p className="text-xs text-slate-400">판정 값: {Object.values(SB_STATUS_LABEL).join(" · ")}</p>
        </section>
      )}
    </div>
  );
}
