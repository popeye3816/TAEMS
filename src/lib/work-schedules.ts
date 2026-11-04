import "server-only";
import { createClient } from "@/lib/supabase/server";
import { addDays, overlaps } from "@/lib/schedule-fields";

const SELECT = `id, kind, title, start_date, end_date, day_part, method, status, note, created_by,
  inspection_id, issue_id,
  customer:customers(id, name, address),
  engineers:work_schedule_engineers(staff:staff(id, name, profile_id)),
  issue:issues(id, number, title),
  inspection:inspections(id, year, month)`;

type StaffRef = { id: string; name: string; profile_id: string | null };

// 담당자 목록을 [{ staff }] → [staff] 로 펼친다
function shape<T extends { engineers: { staff: StaffRef | null }[] }>(row: T): Omit<T, "engineers"> & { engineers: StaffRef[] } {
  return { ...row, engineers: row.engineers.map((e) => e.staff).filter((s): s is StaffRef => s !== null) };
}

// 기간에 걸치는 일정 (시작일 ≤ to, 종료일 ≥ from)
export async function listSchedules(from: string, to: string) {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("work_schedules")
    .select(SELECT)
    .lte("start_date", to)
    .gte("end_date", from)
    .order("start_date")
    .order("created_at");
  if (error) throw new Error(`일정 조회 실패: ${error.message}`);
  return data.map(shape);
}
export type ScheduleRow = Awaited<ReturnType<typeof listSchedules>>[number];

export async function getSchedule(id: string) {
  const supabase = await createClient();
  const { data, error } = await supabase.from("work_schedules").select(SELECT).eq("id", id).maybeSingle();
  if (error) throw new Error(`일정 조회 실패: ${error.message}`);
  return data ? shape(data) : null;
}

export async function listLinkedSchedules(link: { inspectionId?: string; issueId?: string }) {
  const supabase = await createClient();
  let query = supabase.from("work_schedules").select(SELECT).order("start_date");
  if (link.inspectionId) query = query.eq("inspection_id", link.inspectionId);
  if (link.issueId) query = query.eq("issue_id", link.issueId);
  const { data, error } = await query;
  if (error) throw new Error(`일정 조회 실패: ${error.message}`);
  return data.map(shape);
}

// 같은 엔지니어가 같은 날 다른 곳(다른 고객사 또는 사내 일정)에 겹쳐 잡힌 일정
export async function findConflicts(input: {
  id?: string | null;
  customerId: string | null;
  staffIds: string[];
  start: string;
  end: string;
  dayPart: string;
}) {
  if (input.staffIds.length === 0) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("work_schedules")
    .select("id, start_date, end_date, day_part, customer_id, customer:customers(name), title, kind, engineers:work_schedule_engineers!inner(staff_id, staff:staff(name))")
    .neq("status", "canceled")
    .lte("start_date", input.end)
    .gte("end_date", input.start)
    .in("engineers.staff_id", input.staffIds);
  return (data ?? [])
    .filter((s) => s.id !== input.id)
    .filter((s) => !(input.customerId && s.customer_id === input.customerId))
    .filter((s) => overlaps(s, { start_date: input.start, end_date: input.end, day_part: input.dayPart }))
    .map((s) => ({
      id: s.id,
      where: s.customer?.name ?? s.title ?? "사내 일정",
      start: s.start_date,
      who: s.engineers.map((e) => e.staff?.name).filter(Boolean).join(", "),
    }));
}

// 한 사람이 같은 날 같은 시간대에 서로 다른 곳에 잡힌 날 (엔지니어별 보기 강조용)
export function conflictKeys(rows: ScheduleRow[]) {
  const keys = new Set<string>();
  const active = rows.filter((r) => r.status !== "canceled");
  for (let i = 0; i < active.length; i++) {
    for (let j = i + 1; j < active.length; j++) {
      const a = active[i];
      const b = active[j];
      if (a.customer && b.customer && a.customer.id === b.customer.id) continue;
      if (!overlaps(a, b)) continue;
      const from = a.start_date > b.start_date ? a.start_date : b.start_date;
      const to = a.end_date < b.end_date ? a.end_date : b.end_date;
      for (const s of a.engineers) {
        if (!b.engineers.some((x) => x.id === s.id)) continue;
        for (let d = from; d <= to; d = addDays(d, 1)) keys.add(`${s.id}|${d}`);
      }
    }
  }
  return keys;
}
