// 지식베이스 글 읽기 화면
//
// 화면 구성
//   가운데: 위치(지식베이스 › 제품 › 주제), 제목, 본문. 사례는 증상 → 원인 → 해결 방법 순.
//   오른쪽(넓은 화면): 목차(본문의 ##·### 제목), 기본기 글의 앞·뒤 글, 관련 문서.
//   좁은 화면에서는 오른쪽 내용이 본문 아래로 내려간다.

import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { ArrowLeft, ArrowRight, ChevronRight, Eye, GraduationCap, Pencil, ThumbsUp } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { getKb, getLearnNeighbors, suggestKb } from "@/lib/kb";
import { KB_KIND_LABEL, extractToc, kbDates, kbHref, splitInlineCode, type KbKind, type TocItem } from "@/lib/kb-fields";
import { formatDateTime } from "@/lib/format";
import { ContentSkeleton } from "@/components/page-header";
import { ConfirmSubmit } from "@/components/action-form";
import { Markdown } from "@/components/markdown";
import { deleteKb, setKbStatus, toggleHelpful } from "../actions";
import { ViewRecorder } from "../view-recorder";

type Props = PageProps<"/kb/[id]">;

export default function KbArticlePage({ params }: Props) {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <Article params={params} />
    </Suspense>
  );
}

async function Article({ params }: Pick<Props, "params">) {
  const user = await requireRole(pathRoles("/kb"));
  const { id } = await params;
  const a = await getKb(id, user.id);
  if (!a) notFound();
  const draft = a.status === "draft";
  const canDelete = user.role === "admin" || a.author?.id === user.id;

  // 관련 문서: 제목과 태그를 검색어로 써서 비슷한 글을 찾는다 (자기 자신은 뺀다)
  const [related, learn] = await Promise.all([
    suggestKb([a.title, ...a.tags].join(" "), 5, undefined, a.id),
    a.kind === "basic" ? getLearnNeighbors(a) : null,
  ]);
  // 목차는 제목이 3개 이상일 때만 보여 준다. 짧은 글에 목차가 붙으면 오히려 어수선하다.
  const toc = extractToc(a.content);
  const showToc = toc.length >= 3;
  const hasAside = showToc || related.length > 0 || Boolean(learn?.position);
  const d = kbDates(a);

  return (
    <div className={clsx("mx-auto grid gap-6", hasAside ? "max-w-6xl lg:grid-cols-[minmax(0,1fr)_16rem]" : "max-w-4xl")}>
      <article className="min-w-0 space-y-5">
        <ViewRecorder id={a.id} />
        <header>
          {/* 위치 표시: 누르면 그 제품·주제의 목록으로 돌아간다 */}
          <nav aria-label="위치" className="flex flex-wrap items-center gap-1 text-sm text-slate-500">
            <Link href="/kb" className="hover:text-slate-800">지식베이스</Link>
            <ChevronRight className="size-3.5" aria-hidden />
            <Link href={kbHref({}, { category: a.category })} className="hover:text-slate-800">{a.category}</Link>
            <ChevronRight className="size-3.5" aria-hidden />
            <Link href={kbHref({}, { category: a.category, topic: a.topic })} className="hover:text-slate-800">{a.topic}</Link>
          </nav>
          <div className="mt-2 flex flex-wrap items-center gap-1.5 text-xs">
            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-slate-700">{KB_KIND_LABEL[a.kind as KbKind]}</span>
            <span className="text-slate-400">#{a.number}</span>
            {draft && <span className="rounded bg-amber-50 px-1.5 py-0.5 text-amber-800">초안</span>}
          </div>
          <h1 className="mt-1 text-2xl font-bold leading-snug text-slate-900">{a.title}</h1>
          {/* 날짜를 제목 바로 아래에 둔다 (예전에는 글 맨 아래에만 있어 잘 보이지 않았다) */}
          <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-slate-500">
            {d.worked && <span>작업일 {d.worked}</span>}
            <span>등록 {d.registered}{a.author && ` (${a.author.name})`}</span>
            {d.updated && <span>수정 {formatDateTime(a.updated_at)}{a.editor && ` (${a.editor.name})`}</span>}
          </p>
          <p className="mt-1 flex flex-wrap gap-x-3 text-sm text-slate-500">
            {a.product && <span>{a.product}</span>}
            {a.environment && <span>{a.environment}</span>}
            {a.customer && (
              <Link href={`/customers/${a.customer.id}`} className="hover:underline">{a.customer.name}</Link>
            )}
            {a.issue && (
              <Link href={`/issues/${a.issue.id}`} className="hover:underline">이슈 #{a.issue.number}에서 작성</Link>
            )}
            {a.source_note && !a.issue && <span>출처: {a.source_note}</span>}
          </p>
          {a.tags.length > 0 && (
            <p className="mt-1 flex flex-wrap gap-2 text-xs">
              {a.tags.map((t) => (
                <Link key={t} href={kbHref({}, { q: t })} className="text-blue-700 hover:underline">#{t}</Link>
              ))}
            </p>
          )}
        </header>

        {draft && (
          <div className="card flex flex-wrap items-center justify-between gap-3 border-amber-200 bg-amber-50/60 p-4 text-sm text-amber-900">
            <span>초안입니다. 고객사 고유 정보(IP·계정)가 없는지 확인하고 내용을 다듬은 뒤 게시해 주세요.</span>
            <form action={setKbStatus}>
              <input type="hidden" name="id" value={a.id} />
              <input type="hidden" name="status" value="published" />
              <button type="submit" className="btn-primary">게시</button>
            </form>
          </div>
        )}

        {a.kind === "case" ? (
          <div className="space-y-4">
            <Section title="증상" body={a.symptom} />
            <Section title="원인" body={a.cause} emptyHint="아직 적지 않았습니다. 알게 되면 수정에서 채워 주세요." />
            <Section title="해결 방법" body={a.solution} highlight />
            {a.content && (
              <section className="card p-5">
                <h2 className="text-sm font-semibold text-slate-600">추가 설명</h2>
                <div className="mt-2"><Markdown>{a.content}</Markdown></div>
              </section>
            )}
          </div>
        ) : (
          <section className="card p-6 sm:p-8">
            {a.content ? <Markdown>{a.content}</Markdown> : <p className="text-sm text-slate-500">본문이 없습니다.</p>}
          </section>
        )}

        {/* 기본기: 글 끝에서 바로 다음 글로 넘어가게 한다 */}
        {learn?.position ? <LearnNav learn={learn} category={a.category} /> : null}

        <div className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 pt-4 text-sm">
          <div className="flex flex-wrap items-center gap-3 text-slate-500">
            <form action={toggleHelpful}>
              <input type="hidden" name="id" value={a.id} />
              <input type="hidden" name="on" value={String(!a.helpful_by_me)} />
              <button
                type="submit"
                className={clsx("btn-secondary", a.helpful_by_me && "border-emerald-300 bg-emerald-50 text-emerald-800")}
              >
                <ThumbsUp className="size-4" aria-hidden /> 도움됨 {a.helpful_count > 0 && a.helpful_count}
              </button>
            </form>
            <span className="inline-flex items-center gap-1"><Eye className="size-4" aria-hidden /> {a.view_count}</span>
            <span>
              작성 {a.author?.name ?? "—"} · {formatDateTime(a.created_at).slice(0, 10)}
              {a.editor && ` · 수정 ${a.editor.name} ${formatDateTime(a.updated_at)}`}
            </span>
          </div>
          <div className="flex items-center gap-3">
            {!draft && (
              <form action={setKbStatus}>
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="status" value="draft" />
                <button type="submit" className="text-xs text-slate-600 hover:underline">초안으로 내리기</button>
              </form>
            )}
            {canDelete && <ConfirmSubmit action={deleteKb} id={a.id} message="이 문서를 삭제할까요?" />}
            <Link href={`/kb/${a.id}/edit`} className="btn-secondary">
              <Pencil className="size-4" aria-hidden /> 수정
            </Link>
          </div>
        </div>
      </article>

      {hasAside && (
        <aside className="space-y-4 lg:sticky lg:top-4 lg:h-fit lg:max-h-[calc(100vh-2rem)] lg:overflow-y-auto">
          {showToc && <Toc items={toc} />}
          {related.length > 0 && (
            <section className="card p-4">
              <h2 className="text-xs font-semibold text-slate-500">관련 문서</h2>
              <ul className="mt-2 space-y-2 text-sm">
                {related.map((r) => (
                  <li key={r.id}>
                    <Link href={`/kb/${r.id}`} className="text-blue-900 hover:underline">{r.title}</Link>
                    <span className="ml-1 text-xs text-slate-500">
                      {r.category}
                      {r.status === "draft" && " · 초안"}
                    </span>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </aside>
      )}
    </div>
  );
}

/**
 * 사례의 칸 하나(증상·원인·해결 방법).
 * 인자: body — 평문, highlight — 해결 방법처럼 눈에 띄게 할지, emptyHint — 비어 있을 때 보여 줄 안내
 * 본문은 줄바꿈을 그대로 살리고(whitespace-pre-wrap), `백틱` 으로 감싼 명령·설정값만 코드 모양으로 꾸민다.
 */
function Section({ title, body, highlight, emptyHint }: { title: string; body: string | null; highlight?: boolean; emptyHint?: string }) {
  return (
    <section className={clsx("card p-5", highlight && "border-emerald-200 bg-emerald-50/30")}>
      <h2 className={clsx("text-sm font-semibold", highlight ? "text-emerald-800" : "text-slate-600")}>{title}</h2>
      {body ? (
        <p className="mt-2 whitespace-pre-wrap break-words text-[15px] leading-7 text-slate-900">
          {splitInlineCode(body).map((part, i) =>
            part.code ? (
              <code key={i} className="rounded bg-slate-100 px-1 py-0.5 font-mono text-[0.85em] text-slate-900">{part.text}</code>
            ) : (
              part.text
            ),
          )}
        </p>
      ) : (
        <p className="mt-2 text-sm text-slate-400">{emptyHint ?? "—"}</p>
      )}
    </section>
  );
}

/** 본문 목차. 누르면 그 제목으로 이동한다 (이름은 Markdown 컴포넌트가 같은 규칙으로 붙여 둔다). */
function Toc({ items }: { items: TocItem[] }) {
  return (
    <nav aria-label="목차" className="card p-4">
      <h2 className="text-xs font-semibold text-slate-500">목차</h2>
      <ul className="mt-2 space-y-1 text-sm">
        {items.map((t) => (
          <li key={t.id} className={clsx(t.level === 3 && "pl-3")}>
            <a href={`#${t.id}`} className={clsx("block hover:text-blue-800", t.level === 3 ? "text-slate-500" : "text-slate-700")}>
              {t.text}
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

type Learn = NonNullable<Awaited<ReturnType<typeof getLearnNeighbors>>>;

/** 기본기 글 아래의 "이전 글 / 다음 글". 몇 번째 글인지도 알려 준다. */
function LearnNav({ learn, category }: { learn: Learn; category: string }) {
  return (
    <nav aria-label="학습 순서" className="card p-4">
      <p className="flex items-center gap-1.5 text-xs font-semibold text-slate-500">
        <GraduationCap className="size-4 text-blue-800" aria-hidden />
        <Link href={kbHref({}, { kind: "basic", category })} className="hover:underline">{category} 기본기</Link>
        <span className="font-normal">· {learn.total}편 중 {learn.position}번째</span>
      </p>
      <div className="mt-2 grid gap-2 sm:grid-cols-2">
        {learn.prev ? (
          <Link href={`/kb/${learn.prev.id}`} className="rounded-md border border-slate-200 p-3 text-sm hover:border-blue-300">
            <span className="flex items-center gap-1 text-xs text-slate-500"><ArrowLeft className="size-3" aria-hidden /> 이전 글</span>
            <span className="mt-0.5 block font-medium text-blue-900">{learn.prev.title}</span>
          </Link>
        ) : (
          <span className="hidden sm:block" />
        )}
        {learn.next ? (
          <Link href={`/kb/${learn.next.id}`} className="rounded-md border border-slate-200 p-3 text-right text-sm hover:border-blue-300">
            <span className="flex items-center justify-end gap-1 text-xs text-slate-500">다음 글 <ArrowRight className="size-3" aria-hidden /></span>
            <span className="mt-0.5 block font-medium text-blue-900">{learn.next.title}</span>
          </Link>
        ) : (
          <p className="rounded-md bg-slate-50 p-3 text-right text-sm text-slate-500">마지막 글입니다.</p>
        )}
      </div>
    </nav>
  );
}
