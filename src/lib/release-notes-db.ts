import "server-only";
import { createClient } from "@/lib/supabase/server";
import { searchWords, type RnQuery, type RnRelease } from "@/lib/release-notes";

// 한 번에 읽는 항목 수의 상한 (Supabase API 의 기본 최대 행 수 1000 보다 작게)
const RN_FETCH_MAX = 999;

export { pickReleases } from "@/lib/release-notes";
export type { RnRelease } from "@/lib/release-notes";

// 릴리즈 노트 조회 (서버 전용). 로그인한 사람의 권한(RLS)으로 실행되며, 관리자·엔지니어만 읽을 수 있다.

/**
 * 버전 목록 전체 (제품별 최신 순). 174건 정도라 한 번에 읽어 화면의 선택 상자·묶음 표시에 쓴다.
 * 제조사가 하나뿐이라 지금은 JENNIFER 만 읽는다.
 */
export async function listReleases(): Promise<RnRelease[]> {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("release_notes")
    .select("id, product, product_label, version, version_line, version_sort, release_date, source_url, notices, tags, vuln_ids, item_count")
    .eq("vendor", "JENNIFER")
    .order("product")
    .order("version_sort", { ascending: false });
  if (error) throw new Error(`릴리즈 노트 조회 실패: ${error.message}`);
  return data;
}

export type RnItem = {
  id: number;
  release_id: string;
  seq: number;
  category: string;
  category_raw: string | null;
  text: string;
  children: RnChild[];
  section_notices: string[];
  tags: string[];
  issue_ids: string[];
  vuln_ids: string[];
};
export type RnChild = { text: string; children: RnChild[] };

/**
 * 고른 버전들의 변경 항목을 모두 읽는다 (화면에 몇 건을 보일지는 화면이 정한다 — 최신 버전부터 잘라야 하므로).
 * 인자: releaseIds — pickReleases 결과의 id, q — 분류·태그·검색어
 * 검색어는 낱말마다 "모두 들어 있는" 항목을 찾는다 (예: "OOM 비동기" → 두 낱말이 다 있는 항목).
 * 전체가 690건 정도라 한 번에 읽는다. DB API 의 한 번 최대치(1000행)를 넘으면 오류로 알린다 — 그때는 쪽 나누기가 필요하다.
 */
export async function listItems(releaseIds: string[], q: RnQuery): Promise<RnItem[]> {
  if (releaseIds.length === 0) return [];
  const supabase = await createClient();
  let query = supabase
    .from("release_note_items")
    .select("id, release_id, seq, category, category_raw, text, children, section_notices, tags, issue_ids, vuln_ids")
    .in("release_id", releaseIds)
    .limit(RN_FETCH_MAX + 1); // 하나 더 받아 보고 넘쳤는지 안다
  if (q.category) query = query.eq("category", q.category);
  if (q.tag) query = query.contains("tags", [q.tag]);
  for (const word of searchWords(q.q)) query = query.ilike("search_text", `%${word}%`);
  const { data, error } = await query;
  if (error) throw new Error(`릴리즈 노트 항목 조회 실패: ${error.message}`);
  if (data.length > RN_FETCH_MAX) {
    throw new Error(`릴리즈 노트 항목이 ${RN_FETCH_MAX}건을 넘습니다. 조건을 좁히거나 화면을 쪽 나누기로 고쳐야 합니다.`);
  }
  return data as RnItem[];
}

/**
 * 지식베이스 검색어로 릴리즈 노트에서 몇 건이 걸리는지 센다 (지식베이스 목록의 "릴리즈 노트에서 n건" 안내용).
 * 건수만 필요하므로 행은 받지 않는다.
 */
export async function countItemsMatching(q: string | undefined): Promise<number> {
  const words = searchWords(q);
  if (words.length === 0) return 0;
  const supabase = await createClient();
  let query = supabase.from("release_note_items").select("id", { count: "exact", head: true });
  for (const word of words) query = query.ilike("search_text", `%${word}%`);
  const { count } = await query;
  return count ?? 0;
}
