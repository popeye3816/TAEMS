import "server-only";
import { createClient } from "@/lib/supabase/server";
import { ASANA_PAGE_SIZE, searchWords, type AsanaQuery, type AsanaStatus } from "@/lib/asana";

// 아사나(제니퍼 본사 문의) 조회 (서버 전용).
// 로그인한 사람의 권한(RLS)으로 실행되며, 관리자·엔지니어만 읽을 수 있다 (영업 계정은 0건).
// 데이터는 적재 스크립트(scripts/import/asana-load.mjs)로만 들어간다.

export type AsanaRow = {
  task_id: string;
  project: string;
  title: string;
  customer: string | null;
  poster: string | null;
  reason: string;
  answer: string;
  result: string;
  status: AsanaStatus;
  mail_date: string | null;
  first_seen: string;
  last_checked: string;
};

/**
 * 목록 한 쪽을 읽는다 (메일 받은 날 최신 순).
 * 인자: q — 검색어·상태·프로젝트 조건, page — 1부터
 * 돌려주는 값: rows — 이번 쪽의 작업, total — 조건에 맞는 전체 수
 * 검색어는 낱말마다 "모두 들어 있는" 작업을 찾는다 (예: "tomcat deadlock").
 */
export async function listAsanaTasks(q: AsanaQuery, page: number): Promise<{ rows: AsanaRow[]; total: number }> {
  const supabase = await createClient();
  const from = (page - 1) * ASANA_PAGE_SIZE;
  let query = supabase
    .from("asana_tasks")
    .select("task_id, project, title, customer, poster, reason, answer, result, status, mail_date, first_seen, last_checked", {
      count: "exact",
    })
    .order("mail_date", { ascending: false, nullsFirst: false })
    .order("task_id", { ascending: false })
    .range(from, from + ASANA_PAGE_SIZE - 1);
  if (q.status) query = query.eq("status", q.status);
  if (q.project) query = query.eq("project", q.project);
  for (const word of searchWords(q.q)) query = query.ilike("search_text", `%${word}%`);
  const { data, count, error } = await query;
  if (error) throw new Error(`아사나 문의 조회 실패: ${error.message}`);
  return { rows: data as AsanaRow[], total: count ?? 0 };
}

/**
 * 상태별·프로젝트별 건수 (화면 위쪽 거르기 단추의 숫자). 건수가 수백 건 수준이라 두 칸만 읽어 화면에서 센다.
 * 돌려주는 값: { total, pending, answered, projects: [[프로젝트, 건수] …] (건수 많은 순) }
 */
export async function asanaFacets() {
  const supabase = await createClient();
  const { data, error } = await supabase.from("asana_tasks").select("status, project").limit(5000);
  if (error) throw new Error(`아사나 문의 건수 조회 실패: ${error.message}`);
  const projects = new Map<string, number>();
  let pending = 0;
  for (const r of data) {
    if (r.status === "pending") pending++;
    if (r.project) projects.set(r.project, (projects.get(r.project) ?? 0) + 1);
  }
  return {
    total: data.length,
    pending,
    answered: data.length - pending,
    projects: [...projects].sort((a, b) => b[1] - a[1]),
  };
}

/**
 * 아사나 문의 전체 수, 또는 검색어가 있으면 걸리는 수 (지식베이스 목록의 왼쪽 "아사나 문의 n"과 검색 안내에 쓴다).
 * 건수만 필요하므로 행은 받지 않는다. 표가 아직 없는(마이그레이션 전) DB 에서는 0 을 돌려 지식베이스 화면이 깨지지 않게 한다.
 */
export async function countAsana(q?: string): Promise<number> {
  const supabase = await createClient();
  let query = supabase.from("asana_tasks").select("task_id", { count: "exact", head: true });
  for (const word of searchWords(q)) query = query.ilike("search_text", `%${word}%`);
  const { count, error } = await query;
  return error ? 0 : (count ?? 0);
}
