// IBM 알림 상세 화면 (/security/alerts/<id>) — 2026-12-25
//
// 무엇을 하는 화면인가
//   보안공지 화면 "최근 IBM 알림"의 한 줄을 누르면 열린다. IBM 영문 페이지로 바로 나가지 않고
//   어떤 내용인지·왜 올렸는지·할 일을 한글로 먼저 보여 주고, 그 아래 단추로 IBM 페이지에 간다.
//   보안공지 줄은 시스템에 수집돼 있으면 이 화면 대신 판정까지 있는 /security/<id> 로 간다(목록 화면이 정한다).
//
// 화면 구성 (위에서 아래로)
//   1. 머리: 종류, 받은 시각, APAR, 한글 제목(크게), 영문 원제목(작게)
//   2. 한글 정리 (없으면 "아직 없음" 안내와 종류 설명 — 내용을 짐작해서 쓰지 않는다)
//   3. 관련 보안공지: 위험도와 해당·미확인 고객사 수, 판정 화면 링크
//   4. IBM 페이지로 가는 단추

import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { getMailItem, listBulletins } from "@/lib/security-db";
import { koreanMailTitle, mailKindHelp, mailRelatedDocs, sbMailKindLabel } from "@/lib/security-bulletins";
import { formatDateTime } from "@/lib/format";
import { ContentSkeleton } from "@/components/page-header";
import { CvssBadge } from "../../badges";
import { BriefCard } from "../../brief";

type Props = PageProps<"/security/alerts/[id]">;

export default function AlertPage({ params }: Props) {
  return (
    <>
      <Link href="/security" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> 보안공지
      </Link>
      <Suspense fallback={<ContentSkeleton />}>
        <Alert params={params} />
      </Suspense>
    </>
  );
}

async function Alert({ params }: Pick<Props, "params">) {
  await requireRole(pathRoles("/security"));
  const { id } = await params;
  const [it, bulletins] = await Promise.all([getMailItem(id), listBulletins()]);
  if (!it) notFound();

  const byDoc = new Map(bulletins.map((b) => [b.doc_no, b]));
  const docs = mailRelatedDocs(it);
  const related = docs.flatMap((d) => byDoc.get(d) ?? []);
  const missing = docs.filter((d) => !byDoc.has(d)); // 관련 공지지만 시스템에 아직 없는 것 (예전 공지 등)
  const kind = sbMailKindLabel(it.kind);

  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <header className="space-y-2">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
          <span className="font-medium text-slate-700">{kind.label}</span>
          <span>메일 받은 시각 {formatDateTime(it.received_at)}</span>
          {it.apar && <span className="font-mono">{it.apar}</span>}
        </div>
        {/* 2026-12-16 결정: 한글 제목을 크게, 그 밑에 영문 원제목. 제목의 관련 공지는 목록 화면과 똑같이 doc_no 로만 정한다 */}
        <h1 className="break-words text-xl font-semibold text-slate-900">{koreanMailTitle(it, (it.doc_no && byDoc.get(it.doc_no)?.ko_title) || null)}</h1>
        <p className="break-words text-sm text-slate-500" lang="en">{it.title}</p>
      </header>

      {it.brief ? (
        <BriefCard brief={it.brief} />
      ) : (
        <section className="card space-y-2 p-4 text-sm leading-6">
          <h2 className="font-semibold text-slate-900">한글 정리</h2>
          <p className="text-slate-800">아직 한글 정리가 없습니다. 매일 아침 메일을 저장할 때 함께 정리해 넣습니다.</p>
          <p className="text-slate-500">{mailKindHelp(it.kind)}</p>
        </section>
      )}

      {docs.length > 0 && (
        <section className="card space-y-2 p-4 text-sm" aria-labelledby="related-bulletins">
          <h2 id="related-bulletins" className="font-semibold text-slate-900">관련 보안공지</h2>
          <ul className="divide-y divide-slate-100">
            {related.map((b) => (
              <li key={b.id} className="flex flex-wrap items-center gap-x-3 gap-y-1 py-2">
                <CvssBadge score={b.max_cvss} />
                <Link href={`/security/${b.id}`} className="font-medium text-blue-800 hover:underline">{b.ko_title}</Link>
                <span className="text-xs text-slate-500">해당 고객사 {b.affected_count}곳 · 미확인 {b.unknown_count}곳</span>
              </li>
            ))}
            {missing.map((d) => (
              <li key={d} className="py-2 text-slate-600">
                IBM #{d} <span className="text-xs text-slate-500">(시스템에 아직 없는 공지)</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <a href={it.url} target="_blank" rel="noopener noreferrer" className="btn-primary inline-flex items-center gap-1">
        IBM 페이지에서 원문 보기 <ExternalLink className="size-4" aria-label="(새 탭)" />
      </a>
    </div>
  );
}
