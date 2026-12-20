// 지식베이스 목록 — "찾아보기" 화면
//
// 화면 구성
//   왼쪽: 분류(제품) 목록과 건수. 고른 제품 아래에 주제가 펼쳐진다 → 검색어를 몰라도 눌러서 훑어볼 수 있다.
//   오른쪽: 검색창, 종류 탭(전체·사례·가이드·기본기), 글 목록, 쪽 번호.
//   종류에서 "기본기"를 고르면 제품별로 읽는 순서(1, 2, 3 …)대로 묶어 보여 준다 (학습 순서).
//
// 모든 조건은 주소(/kb?category=…&topic=…)에 담긴다. 그래서 즐겨찾기·공유·뒤로 가기가 그대로 된다.
// 주소 만드는 규칙은 src/lib/kb-fields.ts 의 kbHref.

import { Suspense } from "react";
import Link from "next/link";
import clsx from "clsx";
import { Eye, GraduationCap, ListChecks, MessagesSquare, Plus, ThumbsUp, X } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { getKbFacets, searchKb, sumFacets, type KbFacet, type KbRow } from "@/lib/kb";
import {
  KB_CATEGORIES,
  KB_CATEGORY_HINT,
  KB_KINDS,
  KB_KIND_SHORT,
  KB_PAGE_SIZE,
  KB_TOPICS,
  kbDates,
  kbHref,
  oneOf,
  type KbKind,
  type KbQuery,
} from "@/lib/kb-fields";
import { plainPreview } from "@/lib/kb-markdown";
import { countItemsMatching } from "@/lib/release-notes-db";
import { countAsana } from "@/lib/asana-db";
import { searchWords as asanaWords } from "@/lib/asana";
import { ContentSkeleton, PageHeader } from "@/components/page-header";

type Props = PageProps<"/kb">;

export default function KbPage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        title="지식베이스"
        description="왼쪽에서 제품과 주제를 골라 훑어보거나, 증상·오류 메시지로 검색합니다."
        actions={
          <div className="flex flex-wrap gap-2">
            {/* 제품 릴리즈 노트(JENNIFER5 Hotfix): 버전 구간 비교·취약점 번호 검색 */}
            <Link href="/kb/releases" className="btn-secondary">
              <ListChecks className="size-4" aria-hidden /> 릴리즈 노트
            </Link>
            {/* 아사나 문의: 제니퍼 본사 문의 기록. 제품 분류와 섞지 않는 별도 화면 (2026-12-20) */}
            <Link href="/kb/asana" className="btn-secondary">
              <MessagesSquare className="size-4" aria-hidden /> 아사나 문의
            </Link>
            <Link href="/kb/new" className="btn-primary">
              <Plus className="size-4" aria-hidden /> 문서 작성
            </Link>
          </div>
        }
      />
      <Suspense fallback={<ContentSkeleton />}>
        <KbBrowser searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** 주소의 값 하나를 꺼낸다. 같은 이름이 여러 번 오거나 빈 값이면 없는 것으로 본다. */
const p = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function KbBrowser({ searchParams }: Pick<Props, "searchParams">) {
  await requireRole(pathRoles("/kb"));
  const sp = await searchParams;
  // 주소창에서 온 값은 목록에 있는 것만 받는다 (없는 분류를 넣어 빈 화면이 되거나 이상한 값이 DB로 가는 것을 막음)
  const query: KbQuery = {
    q: p(sp.q),
    category: oneOf(KB_CATEGORIES, p(sp.category)),
    topic: oneOf(KB_TOPICS, p(sp.topic)),
    kind: oneOf(KB_KINDS, p(sp.kind)),
    status: oneOf(["draft", "published"] as const, p(sp.status)),
  };
  const page = Math.max(1, Number.parseInt(p(sp.page) ?? "1", 10) || 1);
  // 검색어가 있으면 릴리즈 노트에서도 몇 건이 걸리는지 함께 센다 (예: KVE 번호를 검색했을 때 조치 버전으로 바로 가게)
  // 아사나 문의는 별도 표라 왼쪽 목록에 전체 수를, 검색어가 있으면 걸리는 수를 따로 센다
  const [{ rows, total }, facets, releaseHits, asanaTotal, asanaHits] = await Promise.all([
    searchKb(query, page),
    getKbFacets(),
    query.q ? countItemsMatching(query.q) : Promise.resolve(0),
    countAsana(),
    asanaWords(query.q).length ? countAsana(query.q) : Promise.resolve(0),
  ]);

  const drafts = sumFacets(facets, { status: "draft" });
  const pages = Math.max(1, Math.ceil(total / KB_PAGE_SIZE));
  const learning = query.kind === "basic" && !query.q; // 학습 순서 화면인가

  return (
    <div className="grid grid-cols-[minmax(0,1fr)] gap-5 lg:grid-cols-[14rem_minmax(0,1fr)]">
      {/* grid-cols-[minmax(0,1fr)]: 좁은 화면에서도 칸 너비를 화면 폭으로 묶는다. 그러지 않으면 가로 스크롤용 분류 목록의
          전체 길이만큼 칸이 늘어나 페이지 전체가 옆으로 밀린다 (2026-12-03 휴대폰 폭에서 발견) */}
      <CategoryNav facets={facets} query={query} asanaTotal={asanaTotal} />

      <div className="min-w-0 space-y-4">
        <form className="card flex flex-wrap gap-2 p-3" role="search" action="/kb">
          {/* 검색해도 지금 고른 분류·주제·종류가 유지되도록 숨은 칸으로 함께 보낸다 */}
          {(["category", "topic", "kind", "status"] as const).map(
            (k) => query[k] && <input key={k} type="hidden" name={k} value={query[k]} />,
          )}
          <input
            name="q"
            defaultValue={query.q}
            placeholder="증상, 오류 메시지, 제품, 태그로 검색 (예: OOM, heapdump, 라이선스)"
            aria-label="검색어"
            className="input min-w-56 flex-1"
          />
          <button type="submit" className="btn-primary">검색</button>
        </form>

        <KindTabs facets={facets} query={query} />

        {drafts > 0 && query.status !== "draft" && (
          <Link
            href={kbHref({}, { status: "draft" })}
            className="card block border-amber-200 bg-amber-50/60 p-3 text-sm text-amber-900 hover:bg-amber-50"
          >
            검토를 기다리는 초안이 <strong>{drafts}건</strong> 있습니다. 내용을 다듬어 게시해 주세요. →
          </Link>
        )}

        <ActiveFilters query={query} total={total} />

        {releaseHits > 0 && (
          <Link
            href={`/kb/releases?q=${encodeURIComponent(query.q ?? "")}`}
            className="card flex items-center gap-2 border-blue-200 bg-blue-50/50 p-3 text-sm text-blue-900 hover:bg-blue-50"
          >
            <ListChecks className="size-4" aria-hidden />
            JENNIFER5 릴리즈 노트에서도 <strong>{releaseHits}건</strong>이 검색됩니다. 조치된 버전 보기 →
          </Link>
        )}

        {asanaHits > 0 && (
          <Link
            href={`/kb/asana?q=${encodeURIComponent(query.q ?? "")}`}
            className="card flex items-center gap-2 border-violet-200 bg-violet-50/50 p-3 text-sm text-violet-900 hover:bg-violet-50"
          >
            <MessagesSquare className="size-4" aria-hidden />
            아사나 문의(제니퍼 본사)에서도 <strong>{asanaHits}건</strong>이 검색됩니다. 본사 답변 보기 →
          </Link>
        )}

        {rows.length === 0 ? (
          <EmptyState query={query} />
        ) : learning ? (
          <LearningPath rows={rows} />
        ) : (
          <ul className="space-y-2">
            {rows.map((a) => (
              <li key={a.id}>
                <ArticleCard a={a} showCategory={!query.category} />
              </li>
            ))}
          </ul>
        )}

        {pages > 1 && <Pager query={query} page={page} pages={pages} />}
      </div>
    </div>
  );
}

// ── 왼쪽: 분류(제품) → 주제 ─────────────────────────────────────────────

/**
 * 분류 목록. 건수는 지금 고른 종류·상태에 맞춰 센다 (예: "기본기" 탭에서는 기본기 글 수만).
 * 검색어는 건수에 반영하지 않는다 — 검색 결과를 분류별로 다시 세려면 조회가 한 번 더 필요해서, 전체 건수로 둔다.
 * 좁은 화면(휴대전화)에서는 가로로 미는 한 줄이 된다.
 */
function CategoryNav({ facets, query, asanaTotal }: { facets: KbFacet[]; query: KbQuery; asanaTotal: number }) {
  const scope = { kind: query.kind, status: query.status };
  const item = "flex items-center justify-between gap-2 rounded-md px-2.5 py-1.5 text-sm whitespace-nowrap";
  const on = "bg-blue-50 font-semibold text-blue-900";
  const off = "text-slate-700 hover:bg-slate-100";
  const count = (n: number) => <span className="text-xs tabular-nums text-slate-500">{n}</span>;

  return (
    <nav aria-label="분류" className="card h-fit p-2 lg:sticky lg:top-4">
      <p className="hidden px-2.5 pb-1 pt-1.5 text-xs font-semibold text-slate-500 lg:block">분류</p>
      <ul className="flex gap-1 overflow-x-auto lg:block lg:space-y-0.5">
        <li>
          <Link
            href={kbHref(query, { category: undefined })}
            className={clsx(item, query.category ? off : on)}
            aria-current={query.category ? undefined : "page"}
          >
            전체 {count(sumFacets(facets, scope))}
          </Link>
        </li>
        {KB_CATEGORIES.map((c) => {
          const n = sumFacets(facets, { ...scope, category: c });
          const selected = query.category === c;
          return (
            <li key={c}>
              <Link
                href={kbHref(query, { category: c })}
                title={KB_CATEGORY_HINT[c]}
                className={clsx(item, selected ? on : off, n === 0 && !selected && "text-slate-400")}
                aria-current={selected && !query.topic ? "page" : undefined}
              >
                {c} {count(n)}
              </Link>
              {/* 고른 제품 아래에만 주제를 펼친다. 글이 없는 주제는 숨겨 목록을 짧게 유지한다. */}
              {selected && (
                <ul className="hidden border-l border-slate-200 lg:ml-3.5 lg:mt-0.5 lg:block lg:space-y-0.5 lg:pl-1.5">
                  {KB_TOPICS.map((t) => {
                    const tn = sumFacets(facets, { ...scope, category: c, topic: t });
                    if (tn === 0 && query.topic !== t) return null;
                    return (
                      <li key={t}>
                        <Link
                          href={kbHref(query, { topic: query.topic === t ? undefined : t })}
                          className={clsx(item, "py-1", query.topic === t ? on : off)}
                          aria-current={query.topic === t ? "page" : undefined}
                        >
                          {t} {count(tn)}
                        </Link>
                      </li>
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
        {/* 아사나 문의: 제품 분류가 아니라 별도 화면이라 구분선 아래 따로 둔다 (2026-12-20 사용자 결정 "다른 카테고리와 구분") */}
        <li className="shrink-0 lg:mt-2 lg:border-t lg:border-slate-200 lg:pt-2">
          <p className="hidden px-2.5 pb-1 text-xs font-semibold text-slate-500 lg:block">본사 문의</p>
          <Link href="/kb/asana" title="제니퍼 본사에 아사나로 문의한 내용과 답변 (별도 화면)" className={clsx(item, off)}>
            <span className="inline-flex items-center gap-1.5">
              <MessagesSquare className="size-3.5 text-violet-600" aria-hidden /> 아사나 문의
            </span>{" "}
            {count(asanaTotal)}
          </Link>
        </li>
      </ul>
      {/* 좁은 화면에서는 주제를 분류 줄 아래 한 줄로 따로 보여 준다 */}
      {query.category && (
        <ul className="mt-1 flex gap-1 overflow-x-auto border-t border-slate-100 pt-1 lg:hidden">
          {KB_TOPICS.map((t) => {
            const tn = sumFacets(facets, { ...scope, category: query.category, topic: t });
            if (tn === 0 && query.topic !== t) return null;
            return (
              <li key={t}>
                <Link
                  href={kbHref(query, { topic: query.topic === t ? undefined : t })}
                  className={clsx(item, "py-1", query.topic === t ? on : off)}
                >
                  {t} {count(tn)}
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </nav>
  );
}

// ── 종류 탭 ─────────────────────────────────────────────────────────────

/** 전체 / 사례 / 가이드 / 기본기. 건수는 지금 고른 분류·주제·상태 안에서 센다. */
function KindTabs({ facets, query }: { facets: KbFacet[]; query: KbQuery }) {
  const scope = { category: query.category, topic: query.topic, status: query.status };
  const tabs: [KbKind | undefined, string][] = [[undefined, "전체"], ...KB_KINDS.map((k) => [k, KB_KIND_SHORT[k]] as [KbKind, string])];
  return (
    <div className="flex flex-wrap items-center gap-1 border-b border-slate-200" role="tablist" aria-label="종류">
      {tabs.map(([k, label]) => {
        const selected = query.kind === k;
        return (
          <Link
            key={label}
            href={kbHref(query, { kind: k })}
            role="tab"
            aria-selected={selected}
            className={clsx(
              "-mb-px inline-flex items-center gap-1.5 border-b-2 px-3 py-2 text-sm",
              selected ? "border-blue-700 font-semibold text-blue-900" : "border-transparent text-slate-600 hover:text-slate-900",
            )}
          >
            {k === "basic" && <GraduationCap className="size-4" aria-hidden />}
            {label}
            <span className="text-xs tabular-nums text-slate-500">{sumFacets(facets, { ...scope, kind: k })}</span>
          </Link>
        );
      })}
    </div>
  );
}

// ── 걸려 있는 조건 ──────────────────────────────────────────────────────

/** "WebSphere › 장애 해결 · 12건" 처럼 지금 무엇을 보고 있는지 알려 주고, 조건을 하나씩 뗄 수 있게 한다. */
function ActiveFilters({ query, total }: { query: KbQuery; total: number }) {
  const chips: [string, string][] = [];
  if (query.q) chips.push([`검색: ${query.q}`, kbHref(query, { q: undefined })]);
  if (query.category) chips.push([query.category, kbHref(query, { category: undefined })]);
  if (query.topic) chips.push([query.topic, kbHref(query, { topic: undefined })]);
  if (query.status) chips.push([query.status === "draft" ? "초안만" : "게시된 글만", kbHref(query, { status: undefined })]);
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm text-slate-500">
      <span>
        {query.q ? "검색 결과" : query.kind === "basic" ? "학습 순서" : "최근 수정 순"} <strong className="text-slate-800">{total}건</strong>
      </span>
      {chips.map(([label, href]) => (
        <Link
          key={label}
          href={href}
          className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-white px-2 py-0.5 text-xs text-slate-700 hover:border-slate-400"
          aria-label={`${label} 조건 빼기`}
        >
          {label} <X className="size-3" aria-hidden />
        </Link>
      ))}
      {chips.length > 1 && (
        <Link href={kbHref({}, { kind: query.kind })} className="text-xs text-blue-800 hover:underline">
          조건 모두 지우기
        </Link>
      )}
    </div>
  );
}

function EmptyState({ query }: { query: KbQuery }) {
  const filtered = Boolean(query.q || query.category || query.topic || query.kind || query.status);
  return (
    <div className="card space-y-2 p-8 text-center text-sm text-slate-500">
      <p>{filtered ? "조건에 맞는 문서가 없습니다." : "아직 문서가 없습니다."}</p>
      {filtered && (
        <p>
          다른 단어로 검색하거나{" "}
          <Link href="/kb" className="text-blue-800 hover:underline">전체 목록</Link>으로 돌아가 보세요. 없는 내용이면{" "}
          <Link href="/kb/new" className="text-blue-800 hover:underline">새 문서</Link>로 남겨 주세요.
        </p>
      )}
    </div>
  );
}

// ── 글 한 건 ────────────────────────────────────────────────────────────

/**
 * 목록의 글 한 건.
 * 인자: a — 글, showCategory — 분류 이름표를 보일지 (왼쪽에서 제품을 이미 골랐으면 모든 글이 같은 제품이라 숨긴다)
 */
function ArticleCard({ a, showCategory }: { a: KbRow; showCategory: boolean }) {
  // 미리보기: 사례는 증상(없으면 원인), 그 밖은 본문 앞부분. 둘 다 마크다운 기호(- ** # `)를 떼고 한 줄로
  // (2026-12-04: 사례 칸도 글머리표로 나뉘게 되어 함께 뗀다)
  const preview = plainPreview(a.kind === "case" ? a.symptom || a.cause : a.content);
  const d = kbDates(a);
  return (
    <Link href={`/kb/${a.id}`} className="card block p-3.5 hover:border-blue-300">
      <div className="flex flex-wrap items-center gap-1.5 text-xs">
        {showCategory && <span className="rounded bg-slate-100 px-1.5 py-0.5 font-medium text-slate-700">{a.category}</span>}
        <span className="rounded bg-blue-50 px-1.5 py-0.5 text-blue-800">{a.topic}</span>
        <span className="text-slate-500">{KB_KIND_SHORT[a.kind as KbKind]}</span>
        {a.status === "draft" && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">초안</span>}
        <span className="text-slate-400">#{a.number}</span>
        {/* 날짜: 언제 올렸는지(등록)와, 작업일지 글이면 실제 작업한 날(작업)을 오른쪽 위에 둔다 */}
        <span className="ml-auto text-slate-500" title={d.updated ? `마지막 수정 ${d.updated}` : undefined}>
          {d.worked && <>작업 {d.worked} · </>}등록 {d.registered}
          {d.updated && <> · 수정 {d.updated}</>}
        </span>
      </div>
      <p className="mt-1 font-medium text-blue-900">{a.title}</p>
      {preview && <p className="mt-0.5 line-clamp-2 text-sm text-slate-600">{preview}</p>}
      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500">
        {a.product && <span>{a.product}</span>}
        {a.customer && <span>{a.customer.name}</span>}
        {a.tags.slice(0, 5).map((t) => <span key={t} className="text-blue-700">#{t}</span>)}
        <span className="inline-flex items-center gap-0.5"><Eye className="size-3" aria-hidden />{a.view_count}</span>
        {a.helpful_count > 0 && (
          <span className="inline-flex items-center gap-0.5 text-emerald-700"><ThumbsUp className="size-3" aria-hidden />{a.helpful_count}</span>
        )}
      </div>
    </Link>
  );
}

// ── 학습 순서 (기본기) ──────────────────────────────────────────────────

/**
 * 기본기 글을 제품별로 묶어 읽는 순서대로 보여 준다.
 * rows 는 이미 제품 → 순서로 정렬돼 온다(searchKb). 여기서는 제품이 바뀌는 곳에서 묶음만 나눈다.
 */
function LearningPath({ rows }: { rows: KbRow[] }) {
  const groups: { category: string; items: KbRow[] }[] = [];
  for (const a of rows) {
    const last = groups[groups.length - 1];
    if (last?.category === a.category) last.items.push(a);
    else groups.push({ category: a.category, items: [a] });
  }
  // 화면에는 분류 목록(KB_CATEGORIES)의 순서로 보여 준다 (DB의 글자 순 정렬은 한글·영문이 섞여 보기 어색하다)
  groups.sort((x, y) => KB_CATEGORIES.indexOf(x.category as never) - KB_CATEGORIES.indexOf(y.category as never));

  return (
    <div className="space-y-5">
      {groups.map((g) => (
        <section key={g.category} className="card p-4">
          <h2 className="flex items-center gap-2 font-semibold text-slate-900">
            <GraduationCap className="size-4 text-blue-800" aria-hidden /> {g.category} 기본기
            <span className="text-xs font-normal text-slate-500">위에서부터 차례로 읽습니다</span>
          </h2>
          <ol className="mt-3 space-y-1">
            {g.items.map((a) => (
              <li key={a.id}>
                <Link href={`/kb/${a.id}`} className="flex items-baseline gap-3 rounded-md px-2 py-1.5 hover:bg-slate-50">
                  <span
                    className={clsx(
                      "inline-flex size-6 shrink-0 items-center justify-center rounded-full text-xs font-semibold tabular-nums",
                      a.learn_order == null ? "bg-slate-100 text-slate-400" : "bg-blue-100 text-blue-900",
                    )}
                    title={a.learn_order == null ? "읽는 순서를 정하지 않은 글" : `${a.learn_order}번째로 읽는 글`}
                  >
                    {a.learn_order ?? "–"}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="font-medium text-blue-900">{a.title}</span>
                    {a.status === "draft" && <span className="ml-2 rounded bg-amber-50 px-1.5 py-0.5 text-xs text-amber-800">초안</span>}
                  </span>
                  <span className="shrink-0 text-xs text-slate-500">{a.topic}</span>
                </Link>
              </li>
            ))}
          </ol>
        </section>
      ))}
    </div>
  );
}

// ── 쪽 번호 ─────────────────────────────────────────────────────────────

/** 이전 / 다음 과 "3 / 7쪽". 글이 한 쪽(30건)을 넘을 때만 나온다. */
function Pager({ query, page, pages }: { query: KbQuery; page: number; pages: number }) {
  const link = "btn-secondary";
  const disabled = "btn-secondary pointer-events-none opacity-40";
  return (
    <nav className="flex items-center justify-center gap-3 text-sm" aria-label="쪽 이동">
      <Link href={kbHref(query, { page: page - 1 })} className={page > 1 ? link : disabled} aria-disabled={page <= 1}>
        ← 이전
      </Link>
      <span className="tabular-nums text-slate-600">
        {Math.min(page, pages)} / {pages}쪽
      </span>
      <Link href={kbHref(query, { page: page + 1 })} className={page < pages ? link : disabled} aria-disabled={page >= pages}>
        다음 →
      </Link>
    </nav>
  );
}
