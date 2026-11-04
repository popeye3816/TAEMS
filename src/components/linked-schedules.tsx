import Link from "next/link";
import clsx from "clsx";
import { CalendarPlus } from "lucide-react";
import {
  DAY_PART_LABEL,
  KIND_LABEL,
  KIND_STYLE,
  SCHEDULE_STATUS_LABEL,
  formatRange,
  type DayPart,
  type ScheduleKind,
  type ScheduleStatus,
} from "@/lib/schedule-fields";
import type { ScheduleRow } from "@/lib/work-schedules";

// 점검·이슈 화면에 붙는 "방문·지원 일정" 목록과 일정 잡기 버튼
export function LinkedSchedules({ rows, newHref, title = "방문·지원 일정" }: { rows: ScheduleRow[]; newHref: string; title?: string }) {
  return (
    <section className="card p-4">
      <div className="flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900">{title}</h2>
        <Link href={newHref} className="btn-secondary py-1 text-xs">
          <CalendarPlus className="size-3.5" aria-hidden /> 일정 잡기
        </Link>
      </div>
      {rows.length === 0 ? (
        <p className="mt-2 text-sm text-slate-500">잡힌 일정이 없습니다.</p>
      ) : (
        <ul className="mt-2 space-y-1.5 text-sm">
          {rows.map((s) => (
            <li key={s.id} className={clsx("flex flex-wrap items-center gap-x-2", s.status === "canceled" && "text-slate-400 line-through")}>
              <span className={clsx("rounded border px-1.5 py-0.5 text-xs", KIND_STYLE[s.kind as ScheduleKind])}>
                {KIND_LABEL[s.kind as ScheduleKind]}
              </span>
              <Link href={`/schedule/work/${s.id}`} className="text-blue-800 hover:underline">
                {formatRange(s.start_date, s.end_date)}
              </Link>
              <span className="text-xs text-slate-500">
                {DAY_PART_LABEL[s.day_part as DayPart]} · {s.method} · {s.engineers.map((e) => e.name).join(", ") || "담당 미정"} ·{" "}
                {SCHEDULE_STATUS_LABEL[s.status as ScheduleStatus]}
              </span>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
