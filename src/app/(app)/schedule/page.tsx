import { Suspense } from "react";
import Link from "next/link";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, Plus } from "lucide-react";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { listStaff } from "@/lib/customers";
import { countPendingPlans, listMonthInspections } from "@/lib/inspections";
import { conflictKeys, listSchedules, type ScheduleRow } from "@/lib/work-schedules";
import { createClient } from "@/lib/supabase/server";
import { todayKst } from "@/lib/format";
import {
  INSPECTION_STATUSES,
  STATUS_LABEL,
  STATUS_STYLE,
  parseYm,
  shiftMonth,
  ym,
  type InspectionStatus,
} from "@/lib/inspection-fields";
import {
  DAY_PART_LABEL,
  KIND_LABEL,
  KIND_STYLE,
  SCHEDULE_KINDS,
  dayCount,
  eachDay,
  formatRange,
  monthRange,
  workDays,
  type DayPart,
  type ScheduleKind,
} from "@/lib/schedule-fields";
import { ContentSkeleton, PageHeader } from "@/components/page-header";
import { ActionForm, Field } from "@/components/action-form";
import { addInspection, generateMonth, updateSchedule } from "./actions";

type Props = PageProps<"/schedule">;
type Inspection = Awaited<ReturnType<typeof listMonthInspections>>[number];
type Engineer = { id: string; name: string; profile_id: string | null };
type View = "calendar" | "engineers" | "list";

export default function SchedulePage({ searchParams }: Props) {
  return (
    <>
      <PageHeader
        title="월별 일정"
        description="정기점검·장애지원·기술지원 등 방문·원격 일정을 달력과 엔지니어별로 봅니다. 한 일정은 여러 날, 여러 명이 함께 갈 수 있습니다."
      />
      <Suspense fallback={<ContentSkeleton />}>
        <Schedule searchParams={searchParams} />
      </Suspense>
    </>
  );
}

async function Schedule({ searchParams }: Pick<Props, "searchParams">) {
  const user = await requireRole(pathRoles("/schedule"));
  const sp = await searchParams;
  const { year, month } = parseYm(typeof sp.ym === "string" ? sp.ym : undefined);
  const view: View = sp.view === "engineers" ? "engineers" : sp.view === "list" ? "list" : "calendar";
  const mine = sp.mine === "1";
  const isAdmin = user.role === "admin";
  const { from, to } = monthRange(year, month);

  const supabase = await createClient();
  const [inspections, schedules, engineers, pending, { data: customers }] = await Promise.all([
    listMonthInspections(year, month),
    listSchedules(from, to),
    listStaff("engineer"),
    countPendingPlans(year, month),
    supabase.from("customers").select("id, name").eq("status", "active").order("name"),
  ]);
  const myStaff = engineers.find((e) => e.profile_id === user.id);
  const shownSchedules = mine && myStaff ? schedules.filter((s) => s.engineers.some((e) => e.id === myStaff.id)) : schedules;
  const shownInspections = mine && myStaff ? inspections.filter((r) => r.engineer?.id === myStaff.id) : inspections;

  const prev = shiftMonth(year, month, -1);
  const next = shiftMonth(year, month, 1);
  const q = (o: Record<string, string | undefined>) => {
    const p = new URLSearchParams({ ym: ym(year, month), ...(view !== "calendar" ? { view } : {}), ...(mine ? { mine: "1" } : {}) });
    Object.entries(o).forEach(([k, v]) => (v === undefined ? p.delete(k) : p.set(k, v)));
    return `/schedule?${p}`;
  };
  const today = todayKst();
  const newDate = today.slice(0, 7) === from.slice(0, 7) ? today : from;

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Link href={q({ ym: ym(prev.year, prev.month) })} className="btn-secondary px-2" aria-label="이전 달">
            <ChevronLeft className="size-4" />
          </Link>
          <h2 className="min-w-28 text-center text-lg font-bold">
            {year}년 {month}월
          </h2>
          <Link href={q({ ym: ym(next.year, next.month) })} className="btn-secondary px-2" aria-label="다음 달">
            <ChevronRight className="size-4" />
          </Link>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          {(
            [
              ["calendar", "달력"],
              ["engineers", "엔지니어별"],
              ["list", "점검 목록"],
            ] as const
          ).map(([v, label]) => (
            <Link key={v} href={q({ view: v === "calendar" ? undefined : v })} className={clsx("btn-secondary", view === v && "bg-slate-100")}>
              {label}
            </Link>
          ))}
          {myStaff && (
            <Link href={q({ mine: mine ? undefined : "1" })} className={clsx("btn-secondary", mine && "bg-slate-100")}>
              내 일정만
            </Link>
          )}
          <Link href={`/schedule/work/new?date=${newDate}`} className="btn-primary">
            <Plus className="size-4" aria-hidden /> 일정 등록
          </Link>
        </div>
      </div>

      {pending > 0 && (
        <div className="card flex flex-wrap items-center justify-between gap-3 border-blue-200 bg-blue-50/50 p-4">
          <p className="text-sm text-slate-700">
            이 달에 점검해야 하는데 아직 점검 기록이 없는 고객사가 <strong>{pending}곳</strong> 있습니다.
          </p>
          {isAdmin ? (
            <ActionForm action={generateMonth} submitLabel={`${month}월 점검 만들기`}>
              <input type="hidden" name="year" value={year} />
              <input type="hidden" name="month" value={month} />
            </ActionForm>
          ) : (
            <p className="text-xs text-slate-500">관리자가 점검을 만들면 여기에 표시됩니다.</p>
          )}
        </div>
      )}

      <Workload inspections={inspections} schedules={schedules} engineers={engineers} from={from} to={to} />

      {view === "calendar" && <Calendar year={year} month={month} rows={shownSchedules} inspections={shownInspections} />}
      {view === "engineers" && <EngineerGrid from={from} to={to} rows={schedules} engineers={engineers} highlight={myStaff?.id} />}
      {view === "list" && (
        <>
          <InspectionTable rows={shownInspections} schedules={schedules} engineers={engineers} isAdmin={isAdmin} />
          <AddInspection customers={customers ?? []} engineers={engineers} />
        </>
      )}
    </div>
  );
}

// ── 엔지니어별 이번 달 요약 ─────────────────────────────────────────
function Workload({
  inspections,
  schedules,
  engineers,
  from,
  to,
}: {
  inspections: Inspection[];
  schedules: ScheduleRow[];
  engineers: Engineer[];
  from: string;
  to: string;
}) {
  const insp = inspections.filter((r) => r.status !== "canceled");
  const active = schedules.filter((s) => s.status !== "canceled");
  if (insp.length === 0 && active.length === 0) return null;
  const stats = engineers
    .map((e) => {
      const mineInsp = insp.filter((r) => r.engineer?.id === e.id);
      const mineSch = active.filter((s) => s.engineers.some((x) => x.id === e.id));
      return {
        name: e.name,
        insp: mineInsp.length,
        reported: mineInsp.filter((r) => r.status === "reported").length,
        days: mineSch.reduce((a, s) => a + workDays(s, from, to), 0),
        visitDays: mineSch.filter((s) => s.method === "방문").reduce((a, s) => a + workDays(s, from, to), 0),
        incident: mineSch.filter((s) => s.kind === "incident").length,
      };
    })
    .filter((s) => s.insp > 0 || s.days > 0);
  const unassignedInsp = insp.filter((r) => !r.engineer).length;
  const unassignedSch = active.filter((s) => s.engineers.length === 0).length;
  const avg = stats.reduce((a, s) => a + s.days, 0) / Math.max(stats.length, 1);

  return (
    <section className="card p-4">
      <h3 className="text-sm font-semibold text-slate-900">엔지니어별 이번 달 업무</h3>
      <div className="mt-3 flex flex-wrap gap-3">
        {stats.map((s) => {
          const heavy = stats.length > 1 && s.days >= avg * 1.5 && s.days > 0;
          return (
            <div
              key={s.name}
              className={clsx("min-w-40 rounded-lg border px-3 py-2 text-sm", heavy ? "border-amber-300 bg-amber-50" : "border-slate-200")}
            >
              <p className="font-medium">{s.name}</p>
              <p className="text-slate-600">
                일정 {s.days}일 <span className="text-xs text-slate-500">(방문 {s.visitDays}일)</span>
              </p>
              <p className="text-xs text-slate-500">
                점검 {s.insp}건 · 결과서 {s.reported}/{s.insp}
                {s.incident > 0 && ` · 장애지원 ${s.incident}건`}
              </p>
              {heavy && <p className="text-xs text-amber-800">평균보다 많음</p>}
            </div>
          );
        })}
        {(unassignedInsp > 0 || unassignedSch > 0) && (
          <div className="min-w-36 rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-sm">
            <p className="font-medium text-red-800">담당 미정</p>
            <p className="text-xs text-red-700">
              점검 {unassignedInsp}건 · 일정 {unassignedSch}건
            </p>
          </div>
        )}
      </div>
    </section>
  );
}

function scheduleLabel(s: ScheduleRow) {
  return s.customer?.name ?? s.title ?? KIND_LABEL[s.kind as ScheduleKind];
}

function scheduleTitle(s: ScheduleRow) {
  return [
    KIND_LABEL[s.kind as ScheduleKind],
    scheduleLabel(s),
    formatRange(s.start_date, s.end_date),
    DAY_PART_LABEL[s.day_part as DayPart],
    s.method,
    s.engineers.map((e) => e.name).join(", ") || "담당 미정",
    s.title,
  ]
    .filter(Boolean)
    .join(" · ");
}

// ── 달력: 여러 날 일정은 날마다 (n/전체) 로 이어서 보여준다 ──────────────
function Calendar({ year, month, rows, inspections }: { year: number; month: number; rows: ScheduleRow[]; inspections: Inspection[] }) {
  const { from, to } = monthRange(year, month);
  const lead = new Date(year, month - 1, 1).getDay();
  const days = eachDay(from, to);
  const cells = [...Array(lead).fill(null), ...days];
  const today = todayKst();
  const undated = inspections.filter((r) => !r.scheduled_date && r.status !== "canceled");

  return (
    <div className="space-y-4">
      <div className="card overflow-x-auto">
        <div className="grid min-w-[840px] grid-cols-7 border-b border-slate-200 bg-slate-50 text-center text-xs text-slate-500">
          {["일", "월", "화", "수", "목", "금", "토"].map((d) => (
            <div key={d} className="py-2">
              {d}
            </div>
          ))}
        </div>
        <div className="grid min-w-[840px] grid-cols-7">
          {cells.map((d: string | null, i) => (
            <div
              key={i}
              className={clsx("min-h-28 border-r border-b border-slate-100 p-1.5", !d && "bg-slate-50/50", d === today && "bg-blue-50/40")}
            >
              {d && (
                <div className="flex items-center justify-between">
                  <span className={clsx("text-xs", i % 7 === 0 ? "text-red-600" : i % 7 === 6 ? "text-blue-700" : "text-slate-500")}>
                    {Number(d.slice(8))}
                  </span>
                  <Link href={`/schedule/work/new?date=${d}`} className="text-xs text-slate-300 hover:text-blue-700" aria-label={`${d} 일정 등록`}>
                    +
                  </Link>
                </div>
              )}
              {d &&
                rows
                  .filter((s) => s.start_date <= d && s.end_date >= d)
                  .map((s) => {
                    const n = dayCount(s.start_date, s.end_date);
                    const idx = dayCount(s.start_date, d);
                    return (
                      <Link
                        key={s.id}
                        href={`/schedule/work/${s.id}`}
                        title={scheduleTitle(s)}
                        className={clsx(
                          "mt-1 block truncate rounded border px-1.5 py-0.5 text-xs",
                          KIND_STYLE[s.kind as ScheduleKind],
                          s.status === "canceled" && "line-through opacity-50",
                          s.status === "done" && "opacity-70",
                        )}
                      >
                        {s.method === "방문" ? "●" : "○"} {scheduleLabel(s)}
                        {n > 1 && <span className="opacity-70"> ({idx}/{n})</span>}
                        {s.day_part !== "all" && <span className="opacity-70"> {DAY_PART_LABEL[s.day_part as DayPart]}</span>}
                        <span className="block truncate text-[11px] opacity-70">{s.engineers.map((e) => e.name).join(", ") || "담당 미정"}</span>
                      </Link>
                    );
                  })}
            </div>
          ))}
        </div>
      </div>
      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
        <span>● 방문 ○ 원격</span>
        {SCHEDULE_KINDS.map((k) => (
          <span key={k} className={clsx("rounded border px-1.5 py-0.5", KIND_STYLE[k])}>
            {KIND_LABEL[k]}
          </span>
        ))}
      </div>
      {undated.length > 0 && (
        <section className="card p-4">
          <h3 className="text-sm font-semibold text-slate-900">일정 미정 점검 {undated.length}건</h3>
          <p className="mt-0.5 text-xs text-slate-500">눌러서 방문·원격 일정을 잡으세요.</p>
          <div className="mt-2 flex flex-wrap gap-2">
            {undated.map((r) => (
              <Link
                key={r.id}
                href={`/schedule/work/new?inspection=${r.id}`}
                className="rounded bg-slate-100 px-2 py-1 text-xs hover:bg-slate-200"
              >
                {r.customer.name} · {r.engineer?.name ?? "미배정"}
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

// ── 엔지니어별: 사람 × 날짜. 같은 날 다른 곳에 겹치면 빨갛게 ────────────
function EngineerGrid({
  from,
  to,
  rows,
  engineers,
  highlight,
}: {
  from: string;
  to: string;
  rows: ScheduleRow[];
  engineers: Engineer[];
  highlight?: string;
}) {
  const days = eachDay(from, to);
  const active = rows.filter((s) => s.status !== "canceled");
  const conflicts = conflictKeys(active);
  const unassigned = active.filter((s) => s.engineers.length === 0);
  const today = todayKst();

  return (
    <div className="space-y-3">
      <div className="card overflow-x-auto">
        <table className="text-xs" style={{ minWidth: `${9 + days.length * 4.5}rem` }}>
          <thead>
            <tr className="border-b border-slate-200 bg-slate-50 text-slate-500">
              <th className="sticky left-0 z-10 w-24 bg-slate-50 px-2 py-2 text-left font-medium">엔지니어</th>
              {days.map((d) => {
                const dow = new Date(`${d}T00:00:00Z`).getUTCDay();
                return (
                  <th
                    key={d}
                    className={clsx(
                      "w-[4.5rem] px-1 py-2 text-center font-medium",
                      dow === 0 && "text-red-600",
                      dow === 6 && "text-blue-700",
                      d === today && "bg-blue-100",
                    )}
                  >
                    {Number(d.slice(8))}
                  </th>
                );
              })}
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100">
            {engineers.map((e) => (
              <tr key={e.id} className={clsx(e.id === highlight && "bg-blue-50/30")}>
                <td className="sticky left-0 z-10 bg-white px-2 py-1.5 font-medium">{e.name}</td>
                {days.map((d) => {
                  const items = active.filter((s) => s.start_date <= d && s.end_date >= d && s.engineers.some((x) => x.id === e.id));
                  const clash = conflicts.has(`${e.id}|${d}`);
                  return (
                    <td key={d} className={clsx("border-l border-slate-100 p-0.5 align-top", clash && "bg-red-50")}>
                      {items.map((s) => (
                        <Link
                          key={s.id}
                          href={`/schedule/work/${s.id}`}
                          title={scheduleTitle(s)}
                          className={clsx("mb-0.5 block truncate rounded border px-1 py-0.5", KIND_STYLE[s.kind as ScheduleKind])}
                        >
                          {s.method === "방문" ? "●" : "○"}
                          {scheduleLabel(s)}
                          {s.day_part !== "all" && ` ${DAY_PART_LABEL[s.day_part as DayPart]}`}
                        </Link>
                      ))}
                      {clash && <span className="block text-[10px] font-medium text-red-700">겹침</span>}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {unassigned.length > 0 && (
        <section className="card p-4">
          <h3 className="text-sm font-semibold text-red-800">담당 미정 일정 {unassigned.length}건</h3>
          <div className="mt-2 flex flex-wrap gap-2">
            {unassigned.map((s) => (
              <Link key={s.id} href={`/schedule/work/${s.id}`} className="rounded bg-red-50 px-2 py-1 text-xs text-red-800 hover:bg-red-100">
                {formatRange(s.start_date, s.end_date)} {scheduleLabel(s)}
              </Link>
            ))}
          </div>
        </section>
      )}
      <p className="text-xs text-slate-500">● 방문 ○ 원격 · 빨간 칸은 같은 사람이 같은 날 다른 곳에 잡힌 날입니다(오전·오후로 나뉘면 겹치지 않음).</p>
    </div>
  );
}

// ── 점검 목록 (결과서·대가 청구용 월 기록) ──────────────────────────────
function StatusBadge({ status }: { status: string }) {
  const s = status as InspectionStatus;
  return <span className={clsx("rounded px-1.5 py-0.5 text-xs font-medium", STATUS_STYLE[s])}>{STATUS_LABEL[s]}</span>;
}

function InspectionTable({
  rows,
  schedules,
  engineers,
  isAdmin,
}: {
  rows: Inspection[];
  schedules: ScheduleRow[];
  engineers: Engineer[];
  isAdmin: boolean;
}) {
  if (rows.length === 0) {
    return <p className="card p-8 text-center text-sm text-slate-500">이 달에 등록된 점검이 없습니다.</p>;
  }
  return (
    <div className="card overflow-x-auto">
      <table className="w-full min-w-[960px] text-sm">
        <thead className="border-b border-slate-200 bg-slate-50 text-left text-xs text-slate-500">
          <tr>
            <th className="px-3 py-2.5 font-medium">고객사</th>
            <th className="px-3 py-2.5 font-medium">상태</th>
            <th className="px-3 py-2.5 font-medium">방문·원격 일정</th>
            <th className="px-3 py-2.5 font-medium">방식 · 책임 담당 · 상태 변경</th>
            <th className="px-3 py-2.5 font-medium">결과서</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-slate-100">
          {rows.map((r) => {
            const linked = schedules.filter((s) => s.inspection_id === r.id);
            return (
              <tr key={r.id} className={clsx(r.status === "canceled" && "text-slate-400")}>
                <td className="px-3 py-2.5">
                  <Link href={`/schedule/${r.id}`} className="font-medium text-blue-800 hover:underline">
                    {r.customer.name}
                  </Link>
                  <p className="text-xs text-slate-500">{r.products.join(", ")}</p>
                </td>
                <td className="px-3 py-2.5">
                  <StatusBadge status={r.status} />
                </td>
                <td className="px-3 py-2.5 text-xs">
                  {linked.map((s) => (
                    <Link key={s.id} href={`/schedule/work/${s.id}`} className={clsx("block hover:underline", s.status === "canceled" && "line-through")}>
                      {formatRange(s.start_date, s.end_date)} {s.method} · {s.engineers.map((e) => e.name).join(", ") || "담당 미정"}
                    </Link>
                  ))}
                  {linked.length === 0 && r.scheduled_date && <span className="block text-slate-500">{r.scheduled_date}</span>}
                  <Link href={`/schedule/work/new?inspection=${r.id}`} className="text-blue-700 hover:underline">
                    + 일정
                  </Link>
                </td>
                <td className="px-3 py-2.5">
                  <form action={updateSchedule} className="flex flex-wrap items-center gap-2">
                    <input type="hidden" name="id" value={r.id} />
                    <select name="method" defaultValue={r.method ?? "방문"} aria-label="방식" className="input w-20 py-1">
                      <option>방문</option>
                      <option>원격</option>
                    </select>
                    {isAdmin ? (
                      <select name="engineer_id" defaultValue={r.engineer?.id ?? ""} aria-label="책임 담당" className="input w-28 py-1">
                        <option value="">미배정</option>
                        {engineers.map((e) => (
                          <option key={e.id} value={e.id}>
                            {e.name}
                          </option>
                        ))}
                      </select>
                    ) : (
                      <span className="w-20 text-sm">{r.engineer?.name ?? <span className="text-red-700">미배정</span>}</span>
                    )}
                    <select name="status" defaultValue={r.status} aria-label="상태" className="input w-28 py-1">
                      {INSPECTION_STATUSES.map((s) => (
                        <option key={s} value={s}>
                          {STATUS_LABEL[s]}
                        </option>
                      ))}
                    </select>
                    <button type="submit" className="btn-secondary py-1">
                      저장
                    </button>
                  </form>
                </td>
                <td className="px-3 py-2.5">
                  {r.reports.length > 0 ? (
                    <span className="text-emerald-700">{r.reports.length}건</span>
                  ) : ["done"].includes(r.status) ? (
                    <span className="text-amber-700">미제출</span>
                  ) : (
                    <span className="text-slate-300">—</span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

function AddInspection({ customers, engineers }: { customers: { id: string; name: string }[]; engineers: Engineer[] }) {
  return (
    <details className="card p-4">
      <summary className="cursor-pointer text-sm font-semibold text-slate-900">점검 기록 추가 (퍼콜 등 결과서가 필요한 지원)</summary>
      <p className="mt-2 text-xs text-slate-500">
        결과서·대가 청구가 필요 없는 장애지원·기술지원은 위의 <strong>일정 등록</strong>으로 잡으면 됩니다.
      </p>
      <div className="mt-4">
        <ActionForm action={addInspection} submitLabel="추가" resetOnSuccess>
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
            <Field label="고객사 *" className="lg:col-span-2">
              <select name="customer_id" required defaultValue="" className="input">
                <option value="" disabled>
                  선택
                </option>
                {customers.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="날짜 *">
              <input name="scheduled_date" type="date" required className="input" />
            </Field>
            <Field label="방식">
              <select name="method" className="input">
                <option>방문</option>
                <option>원격</option>
              </select>
            </Field>
            <Field label="담당 (비우면 정 담당)">
              <select name="engineer_id" defaultValue="" className="input">
                <option value="">정 담당</option>
                {engineers.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.name}
                  </option>
                ))}
              </select>
            </Field>
            <Field label="내용" className="sm:col-span-2 lg:col-span-5">
              <input name="summary" placeholder="예: 퍼콜 요청으로 방문 점검" className="input" />
            </Field>
          </div>
        </ActionForm>
      </div>
    </details>
  );
}
