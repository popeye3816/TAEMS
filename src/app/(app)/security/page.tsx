// 보안공지 목록 화면 (/security)
//
// 무엇을 하는 화면인가
//   IBM 보안 공지(매일 자동 수집)를 최신 게시일부터 보여 주고, 공지마다 "해당 고객사 수 · 미확인 고객사 수"를 붙인다.
//   위 조건으로 거른다: 검색(제목·문서 번호·CVE), 제품, CVSS 7 이상·9 이상, 해당 고객사 있는 것만.
//   조건은 주소(/security?product=…&cvss=…&affected=1)에 담겨 즐겨찾기·공유가 된다. 주소 규칙은 sbHref.
// 데이터는 수집 스크립트(scripts/import/bulletins-collect.mjs)로만 들어가고 이 화면은 읽기만 한다.

import { Suspense } from "react";
import Link from "next/link";
import clsx from "clsx";
import { AlertTriangle, CheckCircle2, Server, X } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { listBulletins, listCollectRuns, listMailItems, type SbListItem } from "@/lib/security-db";
import {
  SB_CVSS_STEPS,
  SB_MAIL_VISIBLE,
  SB_PRODUCT_LABEL,
  collectStatus,
  filterBulletins,
  koreanMailTitle,
  mailRelatedDocs,
  sbHref,
  sbMailKindLabel,
  type SbCollectStatus,
  type SbMailItem,
  type SbQuery,
} from "@/lib/security-bulletins";
import { formatDateTime, requestTime } from "@/lib/format";
import { oneOf } from "@/lib/kb-fields";
import { ContentSkeleton, PageHeader } from "@/components/page-header";
import { CvssBadge } from "./badges";

type Props = PageProps<"/security">;

export default function SecurityPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        title="보안공지"
        description="IBM 보안 공지를 매일 자동으로 모아 분석하고, 고객사별 해당 여부를 판정합니다. 근거가 없는 곳은 '미확인'으로 둡니다."
        actions={
          <Link href="/security/servers" className="btn-secondary inline-flex items-center gap-1">
            <Server className="size-4" aria-hidden /> 판정용 서버
          </Link>
        }
      />
      <Suspense fallback={<ContentSkeleton />}>
        <BulletinList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** 주소의 값 하나. 같은 이름이 여러 번 오거나 빈 값이면 없는 것으로 본다 */
const p = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
// 제품 필터. Java SDK 공지는 영향 제품이 WAS 로 나오므로(예: 7298902) 따로 두지 않고 검색어 "Java" 로 찾는다
const PRODUCTS = ["Liberty", "tWAS", "IHS"] as const;

async function BulletinList({ searchParams }: Pick<Props, "searchParams">) {
  await requireRole(pathRoles("/security"));
  const sp = await searchParams;
  // 주소창의 값은 목록에 있는 것만 받는다 (이상한 값이 걸러지지 않은 채 조건으로 가지 않게)
  const query: SbQuery = {
    q: p(sp.q)?.slice(0, 100),
    product: oneOf(PRODUCTS, p(sp.product)),
    cvss: oneOf(SB_CVSS_STEPS, p(sp.cvss)),
    affected: p(sp.affected) === "1" ? "1" : undefined,
  };
  const [all, runs, mailItems] = await Promise.all([listBulletins(), listCollectRuns(), listMailItems()]);
  const status = collectStatus(runs, requestTime());
  if (all.length === 0) {
    return (
      <div className="space-y-4">
        <CollectStatusBar status={status} />
        <RecentMailItems items={mailItems} bulletins={all} />
        <p className="card p-8 text-center text-sm text-slate-500">
          아직 수집된 보안공지가 없습니다. 매일 자동 수집(작업 스케줄러 TaemsSecurityBulletinDaily)이 돌았는지, 운영가이드 15절을 확인하세요.
        </p>
      </div>
    );
  }
  const list = filterBulletins(all, query);
  const label = "flex flex-col gap-1 text-xs text-slate-600";

  return (
    <div className="space-y-4">
      <CollectStatusBar status={status} />
      <RecentMailItems items={mailItems} bulletins={all} />
      <form className="card grid gap-3 p-4 sm:grid-cols-2 lg:grid-cols-5" action="/security">
        <label className={clsx(label, "lg:col-span-2")}>
          검색 (제목·문서 번호·CVE)
          <input name="q" defaultValue={query.q} placeholder="예: restConnector, CVE-2026-136658, 7300691, Java" className="input" />
        </label>
        <label className={label}>
          제품
          <select name="product" defaultValue={query.product ?? ""} className="input">
            <option value="">전체</option>
            {PRODUCTS.map((pr) => <option key={pr} value={pr}>{SB_PRODUCT_LABEL[pr]}</option>)}
          </select>
        </label>
        <label className={label}>
          CVSS 점수
          <select name="cvss" defaultValue={query.cvss ?? ""} className="input">
            <option value="">전체</option>
            <option value="7">7.0 이상 (높음)</option>
            <option value="9">9.0 이상 (긴급)</option>
          </select>
        </label>
        <div className="flex flex-col justify-end gap-2">
          <label className="inline-flex items-center gap-2 text-sm text-slate-700">
            <input type="checkbox" name="affected" value="1" defaultChecked={query.affected === "1"} /> 해당 고객사 있는 것만
          </label>
          <button type="submit" className="btn-primary">보기</button>
        </div>
      </form>

      <ActiveFilters query={query} />

      <p className="text-sm text-slate-500">
        공지 <strong className="text-slate-800">{list.length}건</strong>
        {list.length !== all.length && <span> (전체 {all.length}건)</span>}
      </p>

      {list.length === 0 ? (
        <p className="card p-8 text-center text-sm text-slate-500">조건에 맞는 공지가 없습니다. 조건을 줄여 보세요.</p>
      ) : (
        <div className="card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead className="whitespace-nowrap bg-slate-50 text-left text-xs text-slate-500">
              <tr>
                <th className="px-3 py-2">게시일</th>
                <th className="px-3 py-2" title="CVSS 위험도 점수 (0~10, 공지 안 CVE 중 가장 높은 점수)">CVSS 위험도</th>
                <th className="px-3 py-2">공지</th>
                <th className="px-3 py-2">제품</th>
                <th className="px-3 py-2 text-right" title="고객사 단위: 서버 중 하나라도 해당이면 해당">해당</th>
                <th className="px-3 py-2 text-right" title="판정할 근거(버전·켜진 피처)가 없는 고객사">미확인</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {list.map((b) => (
                <tr key={b.id} className="align-top hover:bg-slate-50">
                  <td className="whitespace-nowrap px-3 py-2 tabular-nums text-slate-600">{b.published_on ?? "-"}</td>
                  <td className="px-3 py-2"><CvssBadge score={b.max_cvss} /></td>
                  <td className="px-3 py-2">
                    {/* 한글 제목을 크게, 영문 원제목을 그 아래 작게 (원문과 대조할 수 있게 남긴다) */}
                    <Link href={`/security/${b.id}`} className="font-medium text-slate-900 hover:text-blue-800 hover:underline">
                      {b.ko_title}
                    </Link>
                    <div className="mt-0.5 text-xs leading-5 text-slate-400" lang="en">{shortTitle(b.title)}</div>
                    <div className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                      <span className="font-mono" title="IBM 지원 문서 번호 (원문 주소 ibm.com/support/pages/node/번호)">IBM #{b.doc_no}</span>
                      {b.cve_ids.map((c) => <span key={c} className="font-mono">{c}</span>)}
                      {b.features.length > 0 && <span>피처 조건: {b.features.join(", ")}</span>}
                      {b.kind !== "security" && <span className="rounded bg-slate-100 px-1">안내</span>}
                    </div>
                  </td>
                  <td className="whitespace-nowrap px-3 py-2 text-xs text-slate-700">{b.products.map((x) => SB_PRODUCT_LABEL[x] ?? x).join(", ") || "-"}</td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <span className={clsx(b.affected_count > 0 ? "font-semibold text-red-700" : "text-slate-400")}>{b.affected_count}</span>
                  </td>
                  <td className="px-3 py-2 text-right tabular-nums">
                    <span className={clsx(b.unknown_count > 0 ? "text-amber-700" : "text-slate-400")}>{b.unknown_count}</span>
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

/** "Security Bulletin: " 머리를 떼고 보여 준다 (모든 공지 제목이 같은 머리로 시작해 목록에서 읽기 어려워서) */
function shortTitle(t: string) {
  return t.replace(/^Security Bulletin:\s*/i, "");
}

/** 걸려 있는 조건을 이름표로 보여 주고 하나씩 뗄 수 있게 한다 */
function ActiveFilters({ query }: { query: SbQuery }) {
  const chips: [string, string][] = [];
  if (query.q) chips.push([`검색: ${query.q}`, sbHref(query, { q: undefined })]);
  if (query.product) chips.push([SB_PRODUCT_LABEL[query.product] ?? query.product, sbHref(query, { product: undefined })]);
  if (query.cvss) chips.push([`CVSS ${query.cvss}.0 이상`, sbHref(query, { cvss: undefined })]);
  if (query.affected) chips.push(["해당 고객사 있음", sbHref(query, { affected: undefined })]);
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {chips.map(([label, href]) => (
        <Link key={label} href={href} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-700 hover:border-slate-400" aria-label={`${label} 조건 빼기`}>
          {label} <X className="size-3" aria-hidden />
        </Link>
      ))}
      <Link href="/security" className="text-blue-800 hover:underline">조건 모두 지우기</Link>
    </div>
  );
}

/**
 * 화면 위쪽 한 줄: 마지막으로 IBM 공지를 확인한 시각과 결과, 마지막 메일 분류 (2026-12-18).
 * 왜: 새 공지가 없는 것인지 수집이 멈춘 것인지 화면만 보고 알 수 있게. 수집이 실패했거나 36시간 넘게 없으면 노란 경고.
 */
function CollectStatusBar({ status }: { status: SbCollectStatus }) {
  const { level, lastOk, lastMail, message } = status;
  return (
    <div
      role="status"
      className={clsx(
        "card flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-2.5 text-sm",
        level === "ok" ? "text-slate-600" : "border-amber-300 bg-amber-50 text-amber-900",
      )}
    >
      <span className="inline-flex items-center gap-1.5 font-medium">
        {level === "ok" ? (
          <CheckCircle2 className="size-4 text-emerald-600" aria-hidden />
        ) : (
          <AlertTriangle className="size-4 text-amber-600" aria-hidden />
        )}
        {lastOk ? <>마지막 확인 {formatDateTime(lastOk.ran_at)} · 새 공지 {lastOk.new_count}건</> : "수집 기록 없음"}
      </span>
      {lastMail && (
        <span>
          메일 분류 {formatDateTime(lastMail.ran_at)} · {lastMail.summary}
        </span>
      )}
      {message && <span className="basis-full">{message}</span>}
    </div>
  );
}

const TONE = {
  red: "bg-red-50 text-red-700 ring-red-200",
  blue: "bg-blue-50 text-blue-800 ring-blue-200",
  slate: "bg-slate-100 text-slate-600 ring-slate-200",
} as const;

/**
 * "최근 IBM 알림" 칸 (2026-12-18): IBM 이 보낸 알림 메일 속 문서를 받은 순서대로 보인다.
 * 왜: 아래 목록은 보안공지만 보여서, IBM 이 수정본(iFix)·안내만 보낸 날에는 화면이 그대로라 수집이 멈춘 것처럼 보였다.
 * 줄을 누르면 IBM 으로 바로 나가지 않고 한글 정리가 있는 상세 화면이 열린다(2026-12-25 사용자 요청). IBM 링크는 상세 화면에 있다.
 *   보안공지 → 판정까지 있는 /security/<id> (아직 수집 전이면 알림 상세), 수정본·안내 → /security/alerts/<id>
 * 수정본은 관련 공지(시스템에 있으면)로 바로 가는 링크도 단다. 앞 SB_MAIL_VISIBLE 줄만 펼치고 나머지는 접는다.
 */
function RecentMailItems({ items, bulletins }: { items: SbMailItem[]; bulletins: SbListItem[] }) {
  const byDoc = new Map(bulletins.map((b) => [b.doc_no, b]));
  const head = items.slice(0, SB_MAIL_VISIBLE);
  const rest = items.slice(SB_MAIL_VISIBLE);
  return (
    <section className="card p-4" aria-labelledby="recent-ibm-mail">
      <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1">
        <h2 id="recent-ibm-mail" className="text-sm font-semibold text-slate-800">최근 IBM 알림</h2>
        <p className="text-xs text-slate-500">IBM 알림 메일 속 문서 (보안공지·수정본·안내). 이 가운데 보안공지만 아래 목록에 들어갑니다.</p>
      </div>
      {items.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">아직 분류한 IBM 알림 메일이 없습니다. 매일 08:18 메일 저장, 08:30 분류 뒤에 채워집니다.</p>
      ) : (
        <>
          <MailItemList items={head} byDoc={byDoc} />
          {rest.length > 0 && (
            <details className="mt-1">
              <summary className="cursor-pointer text-xs text-blue-800 hover:underline">이전 알림 {rest.length}건 더 보기</summary>
              <MailItemList items={rest} byDoc={byDoc} />
            </details>
          )}
        </>
      )}
    </section>
  );
}

function MailItemList({ items, byDoc }: { items: SbMailItem[]; byDoc: Map<string, SbListItem> }) {
  return (
    <ul className="mt-2 divide-y divide-slate-100 text-sm">
      {items.map((it) => {
        const kind = sbMailKindLabel(it.kind);
        const own = it.doc_no ? byDoc.get(it.doc_no) : undefined; // 제목에 쓰는 공지 (APAR 로 이은 것)
        const related = mailRelatedDocs(it).flatMap((d) => byDoc.get(d) ?? []); // 원문을 읽고 이은 것까지
        const href = it.kind === "bulletin" && own ? `/security/${own.id}` : `/security/alerts/${it.id}`;
        return (
          <li key={it.url} className="grid gap-x-3 gap-y-0.5 py-1.5 sm:grid-cols-[8.5rem_4.5rem_minmax(0,1fr)]">
            <span className="whitespace-nowrap text-xs tabular-nums text-slate-500 sm:text-sm">{formatDateTime(it.received_at)}</span>
            <span>
              <span className={clsx("inline-block rounded px-1.5 py-0.5 text-xs ring-1 ring-inset", TONE[kind.tone])}>{kind.label}</span>
            </span>
            <span className="min-w-0">
              {/* 2026-12-16 결정: 한글 제목을 크게, 그 밑에 영문 원제목 (보안공지 목록과 같은 모양). 한글은 koreanMailTitle 규칙 */}
              {/* 제목과 원제목 어디를 눌러도 상세 화면으로 간다. 긴 원제목(Java SDK 설명 등)은 두 줄까지만, 전체는 마우스를 올리면 보인다 */}
              <Link href={href} title={it.title} className="group block">
                <span className="block break-words text-slate-800 group-hover:text-blue-800 group-hover:underline">{koreanMailTitle(it, own?.ko_title ?? null)}</span>
                <span className="mt-0.5 line-clamp-2 break-words text-xs leading-5 text-slate-400" lang="en">{it.title}</span>
              </Link>
              {it.kind === "ifix" && (
                <span className="mt-0.5 flex flex-wrap gap-x-2 text-xs text-slate-500">
                  {it.apar && <span className="font-mono">{it.apar}</span>}
                  {related.map((b) => (
                    <Link key={b.id} href={`/security/${b.id}`} title={b.ko_title} className="text-blue-800 hover:underline">
                      관련 공지 보기
                    </Link>
                  ))}
                  {related.length === 0 && <span title="보안과 관계없는 일반 수정이거나, 시스템에 들어오기 전의 예전 공지">관련 보안공지 없음</span>}
                </span>
              )}
            </span>
          </li>
        );
      })}
    </ul>
  );
}
