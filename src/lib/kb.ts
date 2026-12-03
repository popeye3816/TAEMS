import "server-only";
import { createClient } from "@/lib/supabase/server";
import { KB_PAGE_SIZE } from "@/lib/kb-fields";

// 지식베이스 조회 (서버 전용). 모든 조회는 로그인한 사용자의 권한(RLS)으로 실행된다.

const LIST_SELECT = `id, number, kind, status, title, category, topic, product, tags, symptom, cause, content,
  learn_order, view_count, created_at, updated_at, source_note, customer:customers(name), helpful:kb_helpful(count)`;

export type KbFilters = {
  q?: string; // 검색어
  category?: string; // 분류(제품)
  topic?: string; // 주제
  kind?: string; // case | guide | basic
  status?: string; // draft | published
};

/**
 * 목록 한 쪽을 가져온다.
 * 인자: f — 조건, page — 쪽 번호(1부터), size — 한 쪽의 글 수
 * 돌려주는 값: { rows, total } — rows 는 이번 쪽의 글, total 은 조건에 맞는 전체 건수(쪽 번호 계산용)
 *
 * 순서
 *   - 검색어가 있으면 search_kb 함수의 순위대로 (제목에 들어간 낱말 우선)
 *   - 기본기만 볼 때는 제품 → 읽는 순서(1, 2, 3 …) 순. 순서가 없는 글은 뒤로 간다
 *   - 그 밖에는 최근 수정 순
 */
export async function searchKb(f: KbFilters, page = 1, size = KB_PAGE_SIZE) {
  const supabase = await createClient();
  const from = (Math.max(1, page) - 1) * size;

  let ids: string[] | null = null;
  if (f.q) {
    // 검색 결과는 최대 200건까지 순위를 매긴다. 그 이상은 검색어를 더 좁히는 편이 낫다.
    // (아래에서 글 번호 200개를 주소에 실어 다시 조회하는데, 더 늘리면 주소 길이 한도에 걸릴 수 있다)
    const { data, error } = await supabase.rpc("search_kb", { q: f.q, lim: 200 });
    if (error) throw new Error(`검색 실패: ${error.message}`);
    ids = data.map((r) => r.id);
    if (ids.length === 0) return { rows: [], total: 0 };
  }

  let query = supabase.from("kb_articles").select(LIST_SELECT, { count: "exact" });
  if (ids) query = query.in("id", ids);
  if (f.category) query = query.eq("category", f.category);
  if (f.topic) query = query.eq("topic", f.topic);
  if (f.kind) query = query.eq("kind", f.kind);
  if (f.status) query = query.eq("status", f.status);

  if (ids) {
    // 순위는 DB가 아니라 search_kb 가 돌려준 차례에 있으므로, 조건에 맞는 것을 모두 받아 여기서 정렬하고 자른다
    const { data, error } = await query;
    if (error) throw new Error(`지식베이스 조회 실패: ${error.message}`);
    const order = new Map(ids.map((id, i) => [id, i]));
    const all = data.map(withHelpful).sort((a, b) => order.get(a.id)! - order.get(b.id)!);
    return { rows: all.slice(from, from + size), total: all.length };
  }

  if (f.kind === "basic") {
    query = query
      .order("category")
      .order("learn_order", { ascending: true, nullsFirst: false })
      .order("title");
  } else {
    query = query.order("updated_at", { ascending: false });
  }
  const { data, count, error } = await query.range(from, from + size - 1);
  if (error) throw new Error(`지식베이스 조회 실패: ${error.message}`);
  return { rows: data.map(withHelpful), total: count ?? data.length };
}
export type KbRow = Awaited<ReturnType<typeof searchKb>>["rows"][number];

/** kb_helpful(count) 로 받은 [{count}] 모양을 숫자 하나(helpful_count)로 펴 준다. */
function withHelpful<T extends { helpful: { count: number }[] }>(a: T) {
  return { ...a, helpful_count: a.helpful[0]?.count ?? 0 };
}

export type KbFacet = { category: string; topic: string; kind: string; status: string; n: number };

/**
 * 분류·주제·종류·상태별 건수 (화면 왼쪽 목록의 숫자).
 * DB 함수 kb_facets 가 묶어서 세어 주므로 글 수가 늘어도 한 번의 호출로 끝난다.
 */
export async function getKbFacets(): Promise<KbFacet[]> {
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("kb_facets");
  if (error) throw new Error(`분류별 건수 조회 실패: ${error.message}`);
  return data;
}

/**
 * 건수 표에서 조건에 맞는 것만 더한다.
 * 인자: facets — getKbFacets 결과, where — 맞춰 볼 칸과 값 (값이 없는 칸은 따지지 않는다)
 */
export function sumFacets(facets: KbFacet[], where: Partial<Omit<KbFacet, "n">>): number {
  const keys = (Object.keys(where) as (keyof typeof where)[]).filter((k) => where[k]);
  return facets.filter((f) => keys.every((k) => f[k] === where[k])).reduce((sum, f) => sum + f.n, 0);
}

export async function getKb(id: string, userId: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("kb_articles")
    .select(
      `*, customer:customers(id, name), issue:issues(id, number, title),
       author:profiles!kb_articles_author_id_fkey(id, name), editor:profiles!kb_articles_updated_by_fkey(name),
       helpful:kb_helpful(user_id)`,
    )
    .eq("id", id)
    .maybeSingle();
  if (error) throw new Error(`지식베이스 조회 실패: ${error.message}`);
  if (!data) return null;
  return {
    ...data,
    helpful_count: data.helpful.length,
    helpful_by_me: data.helpful.some((h) => h.user_id === userId),
  };
}
export type KbDetail = NonNullable<Awaited<ReturnType<typeof getKb>>>;

/**
 * 기본기 글의 앞·뒤 글 (같은 제품 안에서 읽는 순서 기준).
 * 인자: a — 지금 보는 글
 * 돌려주는 값: { prev, next, position, total } — 순서가 없는 글이면 prev·next 모두 null
 * 초안은 차례에 넣지 않는다(게시된 글만 이어서 읽게 한다). 지금 보는 글이 초안이면 차례 밖이라 null.
 */
export async function getLearnNeighbors(a: { id: string; category: string; learn_order: number | null }) {
  const none = { prev: null, next: null, position: 0, total: 0 };
  if (a.learn_order == null) return none;
  const supabase = await createClient();
  const { data } = await supabase
    .from("kb_articles")
    .select("id, title, learn_order")
    .eq("kind", "basic")
    .eq("status", "published")
    .eq("category", a.category)
    .not("learn_order", "is", null)
    .order("learn_order")
    .order("title");
  const list = data ?? [];
  const i = list.findIndex((r) => r.id === a.id);
  if (i < 0) return none;
  return { prev: list[i - 1] ?? null, next: list[i + 1] ?? null, position: i + 1, total: list.length };
}

// 이슈 제목·내용과 비슷한 문서 (등록 화면 추천, 이슈 상세 사이드바, 문서 옆의 "관련 문서")
export async function suggestKb(text: string, limit = 5, excludeIssueId?: string, excludeId?: string) {
  if (text.trim().length < 2) return [];
  const supabase = await createClient();
  // 빼야 할 글(자기 자신)이 결과에 섞여 있을 수 있어 하나 더 받아 둔다
  const { data } = await supabase.rpc("search_kb", { q: text.slice(0, 300), lim: limit + 1 });
  const ids = (data ?? []).map((r) => r.id);
  if (ids.length === 0) return [];
  const { data: rows } = await supabase
    .from("kb_articles")
    .select("id, number, title, status, kind, category, cause, source_issue_id")
    .in("id", ids);
  return (rows ?? [])
    .filter((r) => (!excludeIssueId || r.source_issue_id !== excludeIssueId) && r.id !== excludeId)
    .sort((a, b) => ids.indexOf(a.id) - ids.indexOf(b.id))
    .slice(0, limit);
}
export type KbSuggestion = Awaited<ReturnType<typeof suggestKb>>[number];
