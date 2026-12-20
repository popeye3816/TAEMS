// 지식베이스 › 아사나 문의 (제니퍼 본사 문의 기록)
//
// 무엇을 보여 주나
//   제니퍼소프트 파트너 지원용 아사나(Asana)에 올라온 문의를 작업 하나씩, 정리한 그대로 보여 준다:
//   제목 · 올린 사람 · 고객사 · 올린 이유 · 본사 답변 · 결과 · 상태(미결/답변 완료).
//   지식베이스의 제품 분류(WebSphere·Liberty·JENNIFER …)와 섞지 않으려고 별도 화면·별도 표(asana_tasks)로 둔다
//   (2026-12-20 사용자 결정).
//
// 조건(검색어·상태·프로젝트·쪽)은 모두 주소(/kb/asana?q=…&status=pending)에 담긴다 → 즐겨찾기·공유가 된다. 규칙은 asanaHref.
// 데이터는 매주 월요일 예약 작업이 만든 정리 문서를 scripts/import/asana-load.mjs 로 넣는다. 이 화면은 읽기만 한다.

import { Suspense } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ArrowLeft, ExternalLink } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { asanaFacets, listAsanaTasks, type AsanaRow } from "@/lib/asana-db";
import {
  ASANA_PAGE_SIZE,
  ASANA_STATUSES,
  ASANA_STATUS_LABEL,
  asanaHref,
  asanaTaskUrl,
  type AsanaQuery,
} from "@/lib/asana";
import { oneOf } from "@/lib/kb-fields";
import { Markdown } from "@/components/markdown";
import { ContentSkeleton, PageHeader } from "@/components/page-header";

type Props = PageProps<"/kb/asana">;

export default function AsanaPage({ searchParams }: Props) {
  return (
    <>
      <Link href="/kb" className="mb-2 inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800">
        <ArrowLeft className="size-4" aria-hidden /> 지식베이스
      </Link>
      <PageHeader
        title="아사나 문의 · JENNIFER 본사"
        description="파트너 엔지니어가 아사나로 제니퍼 본사에 문의한 내용과 본사 답변을 그대로 모았습니다. 매주 월요일 정리분이 올라옵니다."
      />
      <Suspense fallback={<ContentSkeleton />}>
        <AsanaList searchParams={searchParams} />
      </Suspense>
    </>
  );
}

/** 주소의 값 하나를 꺼낸다. 같은 이름이 여러 번 오거나 빈 값이면 없는 것으로 본다. */
const p = (v: string | string[] | undefined) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

async function AsanaList({ searchParams }: Pick<Props, "searchParams">) {
  await requireRole(pathRoles("/kb"));
  const sp = await searchParams;
  const facets = await asanaFacets();
  // 주소창에서 온 값은 목록에 있는 것만 받는다 (프로젝트는 DB 에 있는 이름만)
  const query: AsanaQuery = {
    q: p(sp.q),
    status: oneOf(ASANA_STATUSES, p(sp.status)),
    project: oneOf(
      facets.projects.map(([name]) => name),
      p(sp.project),
    ),
  };
  const page = Math.max(1, Number.parseInt(p(sp.page) ?? "1", 10) || 1);
  const { rows, total } = await listAsanaTasks(query, page);
  const pages = Math.max(1, Math.ceil(total / ASANA_PAGE_SIZE));

  const chip = "inline-flex items-center gap-1 rounded-full border px-3 py-1 text-sm";
  const on = "border-blue-300 bg-blue-50 font-semibold text-blue-900";
  const off = "border-slate-200 text-slate-700 hover:bg-slate-50";
  const n = (v: number) => <span className="text-xs tabular-nums text-slate-500">{v}</span>;

  return (
    <div className="space-y-4">
      <form className="card flex flex-wrap gap-2 p-3" role="search" action="/kb/asana">
        {/* 검색해도 지금 고른 상태·프로젝트가 유지되도록 숨은 칸으로 함께 보낸다 */}
        {(["status", "project"] as const).map((k) => query[k] && <input key={k} type="hidden" name={k} value={query[k]} />)}
        <input
          name="q"
          defaultValue={query.q}
          placeholder="제목, 고객사, 올린 사람, 답변 내용으로 검색 (예: inst_id, Tomcat, MFA)"
          aria-label="검색어"
          className="input min-w-56 flex-1"
        />
        <button type="submit" className="btn-primary">검색</button>
      </form>

      <nav aria-label="상태와 프로젝트" className="flex flex-wrap items-center gap-2">
        <Link href={asanaHref(query, { status: undefined })} className={clsx(chip, query.status ? off : on)}>
          전체 {n(facets.total)}
        </Link>
        {ASANA_STATUSES.map((s) => (
          <Link
            key={s}
            href={asanaHref(query, { status: query.status === s ? undefined : s })}
            className={clsx(chip, query.status === s ? on : off)}
            aria-current={query.status === s ? "page" : undefined}
          >
            {ASANA_STATUS_LABEL[s]} {n(s === "pending" ? facets.pending : facets.answered)}
          </Link>
        ))}
        {facets.projects.length > 1 && <span className="mx-1 h-5 w-px bg-slate-200" aria-hidden />}
        {facets.projects.length > 1 &&
          facets.projects.map(([name, cnt]) => (
            <Link
              key={name}
              href={asanaHref(query, { project: query.project === name ? undefined : name })}
              className={clsx(chip, query.project === name ? on : off)}
              aria-current={query.project === name ? "page" : undefined}
            >
              {name} {n(cnt)}
            </Link>
          ))}
      </nav>

      <p className="text-sm text-slate-600" aria-live="polite">
        {query.q || query.status || query.project ? "조건에 맞는 문의 " : "전체 문의 "}
        <strong>{total}건</strong>
        {(query.q || query.status || query.project) && (
          <Link href="/kb/asana" className="ml-2 text-blue-700 hover:underline">조건 지우기</Link>
        )}
      </p>

      {rows.length === 0 ? (
        <div className="card p-6 text-center text-sm text-slate-600">
          {facets.total === 0
            ? "아직 올라온 아사나 문의가 없습니다. 매주 월요일 정리 문서를 적재하면 여기에 나타납니다."
            : "조건에 맞는 문의가 없습니다. 검색어를 줄이거나 조건을 지워 보세요."}
        </div>
      ) : (
        <ul className="space-y-2">
          {rows.map((r) => (
            <li key={r.task_id}>
              <TaskCard row={r} />
            </li>
          ))}
        </ul>
      )}

      {pages > 1 && (
        <nav aria-label="쪽" className="flex items-center justify-center gap-3 text-sm">
          {page > 1 ? <Link href={asanaHref(query, { page: page - 1 })} className="btn-secondary">이전</Link> : null}
          <span className="tabular-nums text-slate-600">{page} / {pages}</span>
          {page < pages ? <Link href={asanaHref(query, { page: page + 1 })} className="btn-secondary">다음</Link> : null}
        </nav>
      )}
    </div>
  );
}

/**
 * 작업 하나. 접힌 상태에서는 제목·상태·고객사·날짜만, 펼치면 올린 이유·본사 답변·결과를 보여 준다.
 * <details> 를 써서 자바스크립트 없이 펼치고 접는다.
 */
function TaskCard({ row: r }: { row: AsanaRow }) {
  const url = asanaTaskUrl(r.task_id);
  return (
    <details className="card group p-0">
      <summary className="flex cursor-pointer list-none flex-wrap items-center gap-x-3 gap-y-1 p-3 hover:bg-slate-50">
        <span
          className={clsx(
            "rounded px-1.5 py-0.5 text-xs font-semibold",
            r.status === "pending" ? "bg-amber-100 text-amber-900" : "bg-emerald-100 text-emerald-900",
          )}
        >
          {ASANA_STATUS_LABEL[r.status]}
        </span>
        <span className="min-w-0 flex-1 font-medium text-slate-900">{r.title}</span>
        <span className="text-xs text-slate-500">
          {[r.project, r.customer, r.mail_date ? `메일 ${r.mail_date}` : null].filter(Boolean).join(" · ")}
        </span>
      </summary>
      <div className="space-y-3 border-t border-slate-100 p-4 text-sm">
        <dl className="grid grid-cols-[6rem_minmax(0,1fr)] gap-x-3 gap-y-1 text-slate-700">
          <dt className="text-slate-500">작업번호</dt>
          <dd>
            {url ? (
              <a href={url} target="_blank" rel="noreferrer noopener" className="inline-flex items-center gap-1 text-blue-700 hover:underline">
                {r.task_id} <ExternalLink className="size-3.5" aria-label="아사나에서 열기 (새 탭)" />
              </a>
            ) : (
              r.task_id
            )}
          </dd>
          {r.poster && (
            <>
              <dt className="text-slate-500">올린 사람</dt>
              <dd>{r.poster}</dd>
            </>
          )}
          <dt className="text-slate-500">정리·확인</dt>
          <dd>
            처음 정리 {r.first_seen}
            {r.last_checked !== r.first_seen && ` · 마지막 확인 ${r.last_checked}`}
          </dd>
        </dl>
        <Part title="올린 이유" text={r.reason} />
        <Part title="본사 답변" text={r.answer} />
        <Part title="결과" text={r.result} />
      </div>
    </details>
  );
}

/** 제목이 붙은 마크다운 한 덩어리. 내용이 없으면 "적힌 내용 없음"을 보여 준다 (짐작해서 채우지 않는다). */
function Part({ title, text }: { title: string; text: string }) {
  return (
    <section>
      <h3 className="mb-1 text-xs font-semibold text-slate-500">{title}</h3>
      {text ? <Markdown>{text}</Markdown> : <p className="text-slate-400">적힌 내용 없음</p>}
    </section>
  );
}
