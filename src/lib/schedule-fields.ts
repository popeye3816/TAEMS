// 작업 일정(방문·지원) 표시용 값과 날짜 계산 (클라이언트에서도 사용)

export const SCHEDULE_KINDS = ["inspection", "incident", "support", "install", "meeting", "etc"] as const;
export type ScheduleKind = (typeof SCHEDULE_KINDS)[number];

export const KIND_LABEL: Record<ScheduleKind, string> = {
  inspection: "정기점검",
  incident: "장애지원",
  support: "기술지원",
  install: "설치·패치",
  meeting: "회의·교육",
  etc: "기타",
};

// 달력에서 종류를 색으로 구분한다
export const KIND_STYLE: Record<ScheduleKind, string> = {
  inspection: "bg-blue-50 text-blue-800 border-blue-200",
  incident: "bg-red-50 text-red-800 border-red-200",
  support: "bg-violet-50 text-violet-800 border-violet-200",
  install: "bg-amber-50 text-amber-800 border-amber-200",
  meeting: "bg-slate-100 text-slate-700 border-slate-200",
  etc: "bg-slate-50 text-slate-600 border-slate-200",
};

// 고객사가 없어도 되는 종류 (사내 일정)
export const KIND_WITHOUT_CUSTOMER: readonly ScheduleKind[] = ["meeting", "etc"];

export const SCHEDULE_STATUSES = ["planned", "confirmed", "done", "canceled"] as const;
export type ScheduleStatus = (typeof SCHEDULE_STATUSES)[number];

export const SCHEDULE_STATUS_LABEL: Record<ScheduleStatus, string> = {
  planned: "예정",
  confirmed: "확정",
  done: "완료",
  canceled: "취소",
};

export const DAY_PARTS = ["all", "am", "pm"] as const;
export type DayPart = (typeof DAY_PARTS)[number];

export const DAY_PART_LABEL: Record<DayPart, string> = { all: "종일", am: "오전", pm: "오후" };

export const isKind = (v: unknown): v is ScheduleKind => typeof v === "string" && (SCHEDULE_KINDS as readonly string[]).includes(v);
export const isScheduleStatus = (v: unknown): v is ScheduleStatus =>
  typeof v === "string" && (SCHEDULE_STATUSES as readonly string[]).includes(v);
export const isDayPart = (v: unknown): v is DayPart => typeof v === "string" && (DAY_PARTS as readonly string[]).includes(v);

// ── 날짜 (YYYY-MM-DD 문자열, 시간대 없이 달력 날짜로만 다룬다) ─────────
export function addDays(ymd: string, days: number) {
  const d = new Date(`${ymd}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function dayCount(start: string, end: string) {
  return Math.round((Date.parse(`${end}T00:00:00Z`) - Date.parse(`${start}T00:00:00Z`)) / 86_400_000) + 1;
}

export function eachDay(start: string, end: string) {
  const n = dayCount(start, end);
  return Array.from({ length: Math.max(n, 0) }, (_, i) => addDays(start, i));
}

// 그 달의 첫날·마지막 날
export function monthRange(year: number, month: number) {
  const mm = String(month).padStart(2, "0");
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  return { from: `${year}-${mm}-01`, to: `${year}-${mm}-${String(last).padStart(2, "0")}` };
}

// 두 일정이 같은 날 같은 시간대에 겹치는지 (오전·오후는 서로 겹치지 않는다)
export function overlaps(
  a: { start_date: string; end_date: string; day_part: string },
  b: { start_date: string; end_date: string; day_part: string },
) {
  if (a.start_date > b.end_date || b.start_date > a.end_date) return false;
  if (a.day_part === "all" || b.day_part === "all") return true;
  // 둘 다 하루짜리가 아니면 같은 날이 여러 번 겹치므로 오전/오후가 달라도 하루는 겹친다고 본다
  if (a.start_date !== a.end_date || b.start_date !== b.end_date) return true;
  return a.day_part === b.day_part;
}

// 업무량용 일수 (오전·오후만이면 하루에 0.5일)
export function workDays(s: { start_date: string; end_date: string; day_part: string }, from?: string, to?: string) {
  const start = from && s.start_date < from ? from : s.start_date;
  const end = to && s.end_date > to ? to : s.end_date;
  if (start > end) return 0;
  return dayCount(start, end) * (s.day_part === "all" ? 1 : 0.5);
}

export function formatRange(start: string, end: string) {
  if (start === end) return start;
  return start.slice(0, 7) === end.slice(0, 7) ? `${start} ~ ${end.slice(8)}일` : `${start} ~ ${end}`;
}
