import { Suspense } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import clsx from "clsx";
import { AlertTriangle, ArrowLeft } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { listStaff } from "@/lib/customers";
import { createClient } from "@/lib/supabase/server";
import { findConflicts, getSchedule } from "@/lib/work-schedules";
import {
  DAY_PART_LABEL,
  KIND_LABEL,
  KIND_STYLE,
  SCHEDULE_STATUS_LABEL,
  dayCount,
  formatRange,
  type DayPart,
  type ScheduleKind,
  type ScheduleStatus,
} from "@/lib/schedule-fields";
import { ContentSkeleton } from "@/components/page-header";
import { ConfirmSubmit } from "@/components/action-form";
import { ScheduleForm } from "../schedule-form";
import { deleteSchedule } from "../../work-actions";

type Props = PageProps<"/schedule/work/[id]">;

export default function SchedulePage({ params }: Props) {
  return (
    <Suspense fallback={<ContentSkeleton />}>
      <ScheduleView params={params} />
    </Suspense>
  );
}

async function ScheduleView({ params }: Pick<Props, "params">) {
  const user = await requireRole(pathRoles("/schedule"));
  const { id } = await params;
  const s = await getSchedule(id);
  if (!s) notFound();

  const supabase = await createClient();
  const [engineers, { data: customers }, conflicts] = await Promise.all([
    listStaff("engineer"),
    supabase.from("customers").select("id, name").eq("status", "active").order("name"),
    s.status === "canceled"
      ? Promise.resolve([])
      : findConflicts({
          id: s.id,
          customerId: s.customer?.id ?? null,
          staffIds: s.engineers.map((e) => e.id),
          start: s.start_date,
          end: s.end_date,
          dayPart: s.day_part,
        }),
  ]);
  const canEdit = user.role === "admin" || s.created_by === user.id || s.engineers.some((e) => e.profile_id === user.id);
  const kind = s.kind as ScheduleKind;
  const days = dayCount(s.start_date, s.end_date);

  return (
    <div className="space-y-5">
      <div>
        <Link
          href={`/schedule?ym=${s.start_date.slice(0, 7)}`}
          className="inline-flex items-center gap-1 text-sm text-slate-500 hover:text-slate-800"
        >
          <ArrowLeft className="size-4" aria-hidden /> {s.start_date.slice(0, 7).replace("-", "년 ")}월 일정
        </Link>
        <div className="mt-2 flex flex-wrap items-center gap-2">
          <span className={clsx("rounded border px-2 py-0.5 text-xs font-medium", KIND_STYLE[kind])}>{KIND_LABEL[kind]}</span>
          <h1 className="text-xl font-bold text-slate-900">
            {s.customer ? (
              <Link href={`/customers/${s.customer.id}`} className="hover:underline">
                {s.customer.name}
              </Link>
            ) : (
              "사내 일정"
            )}
          </h1>
          <span className="rounded bg-slate-100 px-2 py-0.5 text-xs text-slate-700">
            {SCHEDULE_STATUS_LABEL[s.status as ScheduleStatus]}
          </span>
        </div>
        <p className="mt-1 text-sm text-slate-600">
          {formatRange(s.start_date, s.end_date)}
          {days > 1 && ` (${days}일)`} · {DAY_PART_LABEL[s.day_part as DayPart]} · {s.method} ·{" "}
          {s.engineers.length ? s.engineers.map((e) => e.name).join(", ") : <span className="text-red-700">담당 미정</span>}
        </p>
        {s.title && <p className="mt-1 text-sm text-slate-800">{s.title}</p>}
        {s.note && <p className="mt-1 whitespace-pre-wrap text-sm text-slate-600">{s.note}</p>}
        <div className="mt-2 flex flex-wrap gap-3 text-sm">
          {s.inspection && (
            <Link href={`/schedule/${s.inspection.id}`} className="text-blue-800 hover:underline">
              {s.inspection.month}월 점검 기록 (결과서)
            </Link>
          )}
          {s.issue && (
            <Link href={`/issues/${s.issue.id}`} className="text-blue-800 hover:underline">
              이슈 #{s.issue.number} {s.issue.title}
            </Link>
          )}
          {s.customer?.address && <span className="text-slate-500">{s.customer.address}</span>}
        </div>
      </div>

      {conflicts.length > 0 && (
        <div role="alert" className="flex gap-2 rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900">
          <AlertTriangle className="mt-0.5 size-4 shrink-0" aria-hidden />
          <div>
            <p className="font-medium">같은 날 다른 일정과 겹칩니다</p>
            <ul className="mt-1 space-y-0.5">
              {conflicts.map((c) => (
                <li key={c.id}>
                  <Link href={`/schedule/work/${c.id}`} className="hover:underline">
                    {c.start} {c.where}
                  </Link>{" "}
                  — {c.who}
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}

      {canEdit ? (
        <section className="card space-y-4 p-5">
          <div className="flex items-center justify-between">
            <h2 className="text-sm font-semibold text-slate-900">수정</h2>
            <ConfirmSubmit action={deleteSchedule} id={s.id} message="이 일정을 삭제할까요?" label="일정 삭제" />
          </div>
          <ScheduleForm
            defaults={{ ...s, customer_id: s.customer?.id ?? null, engineer_ids: s.engineers.map((e) => e.id) }}
            customers={customers ?? []}
            engineers={engineers}
          />
        </section>
      ) : (
        <p className="text-sm text-slate-500">관리자, 일정을 만든 사람, 담당 엔지니어만 수정할 수 있습니다.</p>
      )}
    </div>
  );
}
