// 지식베이스 › 릴리즈 노트 화면 (JENNIFER5 Hotfix)
//
// 무엇을 하는 화면인가
//   1. 버전 구간 비교 — "현재 버전 → 목표 버전"을 고르면 그 사이에 바뀐 것만 모아 보여 준다.
//      맨 위 요약(보안·업그레이드 영향·주의·안정성 건수)과 "업그레이드할 때 볼 것"(버전 안내문 + 업그레이드 영향·주의 항목)은
//      고객에게 업그레이드를 제안하거나 영향도를 설명할 때 그대로 옮겨 쓰려고 둔 것이다.
//   2. 찾아보기·검색 — 제품·계열·분류·자동 태그로 거르고, 본문·이슈 번호(J5S-…)·취약점 번호(CVE-/KVE-)로 검색한다.
//
// 모든 조건은 주소(/kb/releases?product=…&from=…&to=…)에 담긴다 → 즐겨찾기·공유가 된다. 주소 규칙은 rnHref.
// 데이터는 적재 스크립트(scripts/import/releasenotes-load.mjs)로만 들어가고 이 화면은 읽기만 한다.

import { Suspense } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowLeft, ExternalLink, TriangleAlert, X } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { listItems, listReleases, pickReleases, type RnChild, type RnItem, type RnRelease } from "@/lib/release-notes-db";
import {
  RN_CATEGORIES,
  RN_CATEGORY_LABEL,
  RN_ITEM_LIMIT,
  RN_PRODUCTS,
  RN_PRODUCT_LABEL,
  RN_SUMMARY_TAGS,
  RN_TAGS,
  RN_TAG_LABEL,
  compareRelease,
  limitItems,
  orderForDisplay,
  parseVersion,
  rnHref,
  type RnCategory,
  type RnProduct,
  type RnQuery,
  type RnTag,
} from "@/lib/release-notes";
import { oneOf } from "@/lib/kb-fields";
import { ContentSkeleton, PageHeader } from "@/components/page-header";

type Props = PageProps<"/kb/releases">;

export default function ReleaseNotesPage({ searchParams }: Props) {
  return (
    <>
      <Link href="/kb" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> 지식베이스
      </Link>
      <PageHeader
        title="릴리즈 노트 · JENNIFER5"
        description="버전 구간을 골라 업그레이드할 때 바뀌는 것(보안·조치 필요 항목)을 보거나, 이슈·취약점 번호로 조치 버전을 찾습니다."
      />
      <Suspense fallback={<ContentSkeleton />}>
        <ReleaseNotes searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** 주소의 값 하나를 꺼낸다. 같은 이름이 여러 번 오거나 빈 값이면 없는 것으로 본다. */
const p = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function ReleaseNotes({ searchParams }: Pick<Props, "searchParams">) {
  await requireRole(pathRoles("/kb"));
  const sp = await searchParams;
  // 주소창의 값은 목록에 있거나 버전 모양인 것만 받는다 (이상한 값이 조회로 가지 않게)
  const query: RnQuery = {
    product: oneOf(RN_PRODUCTS, p(sp.product)),
    line: /^\d+(\.\d+){1,3}$/.test(p(sp.line) ?? "") ? p(sp.line) : undefined,
    from: parseVersion(p(sp.from)) ? p(sp.from) : undefined,
    to: parseVersion(p(sp.to)) ? p(sp.to) : undefined,
    tag: oneOf(RN_TAGS, p(sp.tag)),
    category: oneOf(RN_CATEGORIES, p(sp.category)),
    q: p(sp.q)?.slice(0, 100),
  };

  const all = await listReleases();
  if (all.length === 0) {
    return (
      <p className="card p-8 text-center text-sm text-slate-500">
        아직 적재된 릴리즈 노트가 없습니다. 관리자가 <code>scripts/import/releasenotes-load.mjs</code> 로 넣어야 합니다 (운영가이드 12절).
      </p>
    );
  }
  // 버전은 화면 순서(최신 먼저)로 늘어놓고, 항목이 많으면 최신 버전 쪽부터 RN_ITEM_LIMIT 건만 보인다.
  // 구간 요약은 자르기 전의 전체 항목으로 센다 (요약 숫자가 화면 상한 때문에 줄어들면 안 되므로).
  const releases = orderForDisplay(pickReleases(all, query));
  const items = await listItems(releases.map((r) => r.id), query);
  const { shown, truncated } = limitItems(releases, items, RN_ITEM_LIMIT);
  const comparing = Boolean(query.product && (query.from || query.to));

  return (
    <div className="space-y-4">
      <Filters all={all} query={query} />
      <ActiveFilters query={query} />
      {comparing && <UpgradeSummary query={query} releases={releases} items={items} />}
      {truncated && (
        <p className="card border-amber-200 bg-amber-50/60 p-3 text-sm text-amber-900">
          항목 {items.length}건 중 최신 버전부터 {RN_ITEM_LIMIT}건만 보여 줍니다. 제품·계열·구간이나 검색어로 범위를 좁혀 주세요.
        </p>
      )}
      <ReleaseList
        releases={releases}
        items={shown}
        total={items.length}
        hideEmpty={truncated || Boolean(query.tag || query.category || query.q)}
      />
    </div>
  );
}

// ── 조건 입력 ───────────────────────────────────────────────────────────

/**
 * 조건 폼. 버전 선택 상자는 제품을 고른 뒤에만 채워진다(제품마다 버전이 달라서).
 * 브라우저 기본 GET 제출이라 자바스크립트 없이도 동작한다.
 */
function Filters({ all, query }: { all: RnRelease[]; query: RnQuery }) {
  const versions = query.product ? all.filter((r) => r.product === query.product) : [];
  const lines = [...new Set(all.filter((r) => !query.product || r.product === query.product).map((r) => r.version_line))].sort(
    (a, b) => b.localeCompare(a, undefined, { numeric: true }),
  );
  const label = "flex flex-col gap-1 text-xs text-slate-600";
  return (
    <form className="card space-y-3 p-4" action="/kb/releases">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
        <label className={label}>
          제품
          <select name="product" defaultValue={query.product ?? ""} className="input">
            <option value="">전체</option>
            {RN_PRODUCTS.map((pr) => <option key={pr} value={pr}>{RN_PRODUCT_LABEL[pr]}</option>)}
          </select>
        </label>
        <label className={label}>
          계열
          <select name="line" defaultValue={query.line ?? ""} className="input">
            <option value="">전체</option>
            {lines.map((l) => <option key={l}>{l}</option>)}
          </select>
        </label>
        <label className={label}>
          현재 버전 (이 버전 다음부터)
          <select name="from" defaultValue={query.from ?? ""} className="input" disabled={!query.product}>
            <option value="">{query.product ? "처음부터" : "제품을 먼저 고르세요"}</option>
            {versions.map((r) => <option key={r.id}>{r.version}</option>)}
          </select>
        </label>
        <label className={label}>
          목표 버전 (이 버전까지)
          <select name="to" defaultValue={query.to ?? ""} className="input" disabled={!query.product}>
            <option value="">{query.product ? "최신까지" : "제품을 먼저 고르세요"}</option>
            {versions.map((r) => <option key={r.id}>{r.version}</option>)}
          </select>
        </label>
        <label className={label}>
          분류
          <select name="category" defaultValue={query.category ?? ""} className="input">
            <option value="">전체</option>
            {RN_CATEGORIES.map((c) => <option key={c} value={c}>{RN_CATEGORY_LABEL[c]}</option>)}
          </select>
        </label>
        <label className={label}>
          검색 (본문·J5S-·CVE-·KVE-)
          <input name="q" defaultValue={query.q} placeholder="예: OOM, KVE-2026-1016" className="input" />
        </label>
      </div>
      {query.tag && <input type="hidden" name="tag" value={query.tag} />}
      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" className="btn-primary">보기</button>
        {!query.product && <span className="text-xs text-slate-500">제품을 고르고 [보기]를 누르면 버전 구간을 고를 수 있습니다.</span>}
      </div>
      {/* 자동 태그: 누르면 그 태그만, 다시 누르면 해제 */}
      <div className="flex flex-wrap items-center gap-1.5 border-t border-slate-100 pt-3 text-xs">
        <span className="mr-1 text-slate-500" title="제조사 공식 분류가 아니라 키워드로 붙인 태그입니다. 틀릴 수 있습니다.">자동 태그</span>
        {RN_TAGS.map((t) => (
          <Link
            key={t}
            href={rnHref(query, { tag: query.tag === t ? undefined : t })}
            className={clsx(
              "rounded-full border px-2 py-0.5",
              query.tag === t ? "border-blue-700 bg-blue-700 text-white" : "border-slate-200 bg-white text-slate-700 hover:border-slate-400",
            )}
          >
            {RN_TAG_LABEL[t]}
          </Link>
        ))}
      </div>
    </form>
  );
}

/** 걸려 있는 조건을 이름표로 보여 주고 하나씩 뗄 수 있게 한다. */
function ActiveFilters({ query }: { query: RnQuery }) {
  const chips: [string, string][] = [];
  if (query.product) chips.push([RN_PRODUCT_LABEL[query.product as RnProduct], rnHref(query, { product: undefined })]);
  if (query.line) chips.push([`${query.line} 계열`, rnHref(query, { line: undefined })]);
  if (query.from) chips.push([`${query.from} 다음부터`, rnHref(query, { from: undefined })]);
  if (query.to) chips.push([`${query.to} 까지`, rnHref(query, { to: undefined })]);
  if (query.category) chips.push([RN_CATEGORY_LABEL[query.category as RnCategory], rnHref(query, { category: undefined })]);
  if (query.tag) chips.push([`태그: ${RN_TAG_LABEL[query.tag as RnTag]}`, rnHref(query, { tag: undefined })]);
  if (query.q) chips.push([`검색: ${query.q}`, rnHref(query, { q: undefined })]);
  if (chips.length === 0) return null;
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      {chips.map(([label, href]) => (
        <Link key={label} href={href} className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-slate-700 hover:border-slate-400" aria-label={`${label} 조건 빼기`}>
          {label} <X className="size-3" aria-hidden />
        </Link>
      ))}
      <Link href="/kb/releases" className="text-blue-800 hover:underline">조건 모두 지우기</Link>
    </div>
  );
}

// ── 구간 비교 요약 ──────────────────────────────────────────────────────

/**
 * "5.6.4.20 → 5.6.4.48" 요약. 버전 수, 항목 수, 주요 태그별 건수, 그리고 업그레이드할 때 볼 것.
 * 분류·태그·검색 조건이 걸려 있으면 그 조건 안에서 센다 (화면 아래 목록과 같은 기준).
 */
function UpgradeSummary({ query, releases, items }: { query: RnQuery; releases: RnRelease[]; items: RnItem[] }) {
  const count = (t: string) => items.filter((i) => i.tags.includes(t)).length;
  const byId = new Map(releases.map((r) => [r.id, r]));
  // 업그레이드할 때 볼 것: 버전 맨 위 안내문 + "업그레이드 영향"·"주의" 태그가 붙은 항목 (오래된 버전부터 — 올라가는 순서대로)
  const notices = [...releases].reverse().filter((r) => r.notices.length > 0);
  const ordered = items
    .filter((i) => i.tags.includes("upgrade_impact") || i.tags.includes("caution"))
    .sort((a, b) => compareRelease(byId.get(a.release_id)!, byId.get(b.release_id)!) || a.seq - b.seq);

  return (
    <section className="card space-y-3 border-blue-200 p-4">
      <h2 className="font-semibold text-slate-900">
        {RN_PRODUCT_LABEL[query.product as RnProduct]} {query.from ?? "처음"} → {query.to ?? "최신"}
        <span className="ml-2 text-sm font-normal text-slate-600">
          버전 {releases.length}개 · 변경 {items.length}건
        </span>
      </h2>
      {/* 계열이 다른 구간(예: 5.6.4.x → 5.6.5.x): 계열은 따로 이어지는 갈래라서, 번호로는 사이에 있어도
          목표보다 나중에 나온 이전 계열 Hotfix(예: 5.6.4.29)의 수정이 목표 버전에 들어 있는지는 알 수 없다. */}
      {crossLine(releases) && (
        <p className="rounded-md bg-amber-50 px-3 py-2 text-xs text-amber-900">
          계열이 다른 구간입니다. 이전 계열({[...new Set(releases.map((r) => r.version_line))].filter((l) => l !== query.to?.split(".").slice(0, 3).join(".")).join(", ")})의 Hotfix 가운데
          목표 버전보다 나중에 나온 것은 목표 버전에 포함됐는지 원문·제조사로 확인하세요. 목록에는 번호 순서대로 함께 보입니다.
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        {RN_SUMMARY_TAGS.map((t) => (
          <Link
            key={t}
            href={rnHref(query, { tag: query.tag === t ? undefined : t })}
            className={clsx("rounded-md border px-3 py-1.5 text-sm", count(t) > 0 ? "border-amber-300 bg-amber-50 text-amber-900" : "border-slate-200 text-slate-500")}
          >
            {RN_TAG_LABEL[t]} <strong className="tabular-nums">{count(t)}</strong>
          </Link>
        ))}
      </div>
      {(notices.length > 0 || ordered.length > 0) && (
        <details className="rounded-md bg-slate-50 p-3 text-sm" open>
          <summary className="cursor-pointer font-medium text-slate-800">
            <TriangleAlert className="mr-1 inline size-4 text-amber-600" aria-hidden />
            업그레이드할 때 볼 것 (버전 안내문 {notices.length}건, 업그레이드 영향·주의 항목 {ordered.length}건)
          </summary>
          <ul className="mt-2 space-y-1.5">
            {notices.flatMap((r) =>
              r.notices.map((n, i) => (
                <li key={`${r.id}-n${i}`}>
                  <span className="mr-1 font-mono text-xs text-slate-500">{r.version}</span> {n}
                </li>
              )),
            )}
            {ordered.map((i) => (
              <li key={i.id}>
                <span className="mr-1 font-mono text-xs text-slate-500">{byId.get(i.release_id)!.version}</span> {i.text}
              </li>
            ))}
          </ul>
        </details>
      )}
    </section>
  );
}


/** 고른 버전들이 둘 이상의 계열(5.6.4, 5.6.5 …)에 걸쳐 있는가 */
function crossLine(releases: RnRelease[]) {
  return new Set(releases.map((r) => r.version_line)).size > 1;
}

// ── 버전별 목록 ─────────────────────────────────────────────────────────

/**
 * 버전별로 묶어 보여 준다. releases 는 이미 화면 순서(최신 먼저)다.
 * hideEmpty(분류·태그·검색이 걸렸거나 상한에서 잘림)일 때는 보일 항목이 없는 버전을 숨긴다.
 * 아니면 항목이 없는 버전도 줄은 보인다 (원문에 항목 없이 안내문만 있는 버전이 있다).
 */
function ReleaseList({ releases, items, total, hideEmpty }: { releases: RnRelease[]; items: RnItem[]; total: number; hideEmpty: boolean }) {
  const byRelease = new Map<string, RnItem[]>();
  for (const i of items) byRelease.set(i.release_id, [...(byRelease.get(i.release_id) ?? []), i]);
  const shown = releases.filter((r) => !hideEmpty || byRelease.has(r.id));

  if (shown.length === 0) {
    return <p className="card p-8 text-center text-sm text-slate-500">조건에 맞는 변경 항목이 없습니다. 조건을 줄여 보세요.</p>;
  }
  return (
    <div className="space-y-3">
      <p className="text-sm text-slate-500">
        버전 <strong className="text-slate-800">{shown.length}개</strong> · 항목 <strong className="text-slate-800">{items.length}건</strong>
        {total > items.length && <span> (전체 {total}건)</span>}
      </p>
      {shown.map((r) => (
        <section key={r.id} className="card p-4">
          <header className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="font-semibold text-slate-900">
              {r.product_label} <span className="font-mono">{r.version}</span>
              <span className="ml-2 text-xs font-normal text-slate-500">{r.release_date}</span>
            </h3>
            {r.source_url && (
              <a href={r.source_url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-xs text-blue-800 hover:underline">
                원문 <ExternalLink className="size-3" aria-hidden />
              </a>
            )}
          </header>
          {r.notices.length > 0 && (
            <ul className="mt-2 space-y-1 rounded-md bg-amber-50 p-2 text-sm text-amber-900">
              {r.notices.map((n, i) => <li key={i}>※ {n}</li>)}
            </ul>
          )}
          <ul className="mt-2 space-y-2">
            {(byRelease.get(r.id) ?? []).sort((a, b) => a.seq - b.seq).map((i) => <ItemRow key={i.id} item={i} />)}
          </ul>
        </section>
      ))}
    </div>
  );
}

/** 변경 항목 한 줄: 분류 이름표, 본문, 하위 항목, 태그·이슈·취약점 번호. */
function ItemRow({ item }: { item: RnItem }) {
  const tone: Record<string, string> = {
    feature: "bg-blue-50 text-blue-800",
    improvement: "bg-slate-100 text-slate-700",
    bugfix: "bg-emerald-50 text-emerald-800",
    security: "bg-red-50 text-red-700",
    other: "bg-slate-100 text-slate-600",
  };
  return (
    <li className="text-sm leading-6">
      <span className={clsx("mr-1.5 rounded px-1.5 py-0.5 text-xs", tone[item.category] ?? tone.other)}>
        {RN_CATEGORY_LABEL[item.category as RnCategory] ?? item.category}
      </span>
      <span className="text-slate-900">{item.text}</span>
      {item.children.length > 0 && <Children nodes={item.children} />}
      {(item.tags.length > 0 || item.vuln_ids.length > 0) && (
        <span className="ml-1 inline-flex flex-wrap gap-1 align-middle">
          {item.vuln_ids.map((v) => <span key={v} className="rounded bg-red-50 px-1.5 text-xs text-red-700">{v}</span>)}
          {item.tags.map((t) => (
            <span key={t} className="rounded bg-slate-50 px-1.5 text-xs text-slate-500" title="자동 태그">
              {RN_TAG_LABEL[t as RnTag] ?? t}
            </span>
          ))}
        </span>
      )}
    </li>
  );
}

/** 하위 항목을 원문 들여쓰기 그대로 그린다 (재귀). */
function Children({ nodes }: { nodes: RnChild[] }) {
  return (
    <ul className="ml-5 list-disc text-slate-700">
      {nodes.map((c, i) => (
        <li key={i}>
          {c.text}
          {c.children?.length > 0 && <Children nodes={c.children} />}
        </li>
      ))}
    </ul>
  );
}
