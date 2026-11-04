"use server";

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { after } from "next/server";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { scheduleAssigned } from "@/lib/events";
import { findConflicts } from "@/lib/work-schedules";
import {
  KIND_WITHOUT_CUSTOMER,
  isDayPart,
  isKind,
  isScheduleStatus,
  type DayPart,
  type ScheduleKind,
  type ScheduleStatus,
} from "@/lib/schedule-fields";

export type FormState = { ok?: string; error?: string } | undefined;

function text(fd: FormData, key: string) {
  const v = String(fd.get(key) ?? "").trim();
  return v === "" ? null : v;
}
function fail(e: { message: string } | null, what: string): FormState {
  if (!e) return undefined;
  if (/row-level security|permission/i.test(e.message)) return { error: `${what}: 권한이 없습니다. (관리자, 일정을 만든 사람, 담당 엔지니어만 수정)` };
  return { error: `${what} 실패: ${e.message}` };
}

// 일정 등록·수정. 등록하면 상세 화면으로 이동하고, 수정하면 겹치는 일정이 있는지 알려 준다.
export async function saveSchedule(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireRole(pathRoles("/schedule"));
  const id = text(fd, "id");
  const kind = text(fd, "kind");
  const customerId = text(fd, "customer_id");
  const start = text(fd, "start_date");
  const end = text(fd, "end_date") ?? start;
  const dayPart = text(fd, "day_part") ?? "all";
  const status = text(fd, "status") ?? "planned";
  const method = text(fd, "method") === "원격" ? "원격" : "방문";

  if (!isKind(kind)) return { error: "종류를 선택하세요." };
  if (!customerId && !KIND_WITHOUT_CUSTOMER.includes(kind)) return { error: "고객사를 선택하세요. (회의·교육, 기타만 고객사 없이 등록할 수 있습니다)" };
  if (!start || !end) return { error: "날짜를 입력하세요." };
  if (end < start) return { error: "종료일이 시작일보다 빠릅니다." };
  if (!isDayPart(dayPart)) return { error: "시간대를 선택하세요." };
  if (!isScheduleStatus(status)) return { error: "상태를 선택하세요." };

  const supabase = await createClient();
  const { data: me } = await supabase.from("staff").select("id").eq("profile_id", user.id).maybeSingle();
  let staffIds = [...new Set(fd.getAll("engineer_ids").map(String).filter(Boolean))];
  // 엔지니어가 새로 만드는 일정에는 본인을 넣는다 (본인 일정 등록)
  if (!id && user.role !== "admin" && me && !staffIds.includes(me.id)) staffIds = [me.id, ...staffIds];

  const row = {
    kind: kind as ScheduleKind,
    customer_id: customerId,
    title: text(fd, "title"),
    start_date: start,
    end_date: end,
    day_part: dayPart as DayPart,
    method: method as "방문" | "원격",
    status: status as ScheduleStatus,
    note: text(fd, "note"),
    inspection_id: kind === "inspection" ? text(fd, "inspection_id") : null,
    issue_id: text(fd, "issue_id"),
    updated_by: user.id,
  };

  let scheduleId = id;
  let before: string[] = [];
  if (id) {
    const { data: cur } = await supabase.from("work_schedule_engineers").select("staff_id").eq("schedule_id", id);
    before = (cur ?? []).map((e) => e.staff_id);
    const { error } = await supabase.from("work_schedules").update(row).eq("id", id);
    const err = fail(error, "일정 저장");
    if (err) return err;
  } else {
    const { data, error } = await supabase
      .from("work_schedules")
      .insert({ ...row, created_by: user.id })
      .select("id")
      .single();
    const err = fail(error, "일정 등록");
    if (err) return err;
    scheduleId = data!.id;
  }

  // 담당자: 새로 넣고 나서 빠진 사람을 지운다 (본인을 빼도 권한 확인이 먼저 끝나도록)
  const added = staffIds.filter((s) => !before.includes(s));
  const removed = before.filter((s) => !staffIds.includes(s));
  if (added.length) {
    const { error } = await supabase
      .from("work_schedule_engineers")
      .insert(added.map((staff_id) => ({ schedule_id: scheduleId!, staff_id })));
    const err = fail(error, "담당자 저장");
    if (err) return err;
  }
  if (removed.length) {
    await supabase.from("work_schedule_engineers").delete().eq("schedule_id", scheduleId!).in("staff_id", removed);
  }

  // 정기점검 일정인데 점검에 담당이 없으면 첫 담당자를 점검 담당으로
  if (row.inspection_id && staffIds.length) {
    await supabase.from("inspections").update({ engineer_id: staffIds[0] }).eq("id", row.inspection_id).is("engineer_id", null);
  }

  const notifyIds = added.filter((s) => s !== me?.id);
  if (notifyIds.length) after(() => scheduleAssigned(scheduleId!, notifyIds));

  refresh();
  if (!id) redirect(`/schedule/work/${scheduleId}`);

  const conflicts = await findConflicts({ id, customerId, staffIds, start, end, dayPart });
  return {
    ok: conflicts.length
      ? `저장했습니다. 같은 날 다른 일정과 겹칩니다: ${conflicts.map((c) => `${c.start} ${c.where}(${c.who})`).join(", ")}`
      : "저장했습니다.",
  };
}

export async function setScheduleStatus(fd: FormData) {
  await requireRole(pathRoles("/schedule"));
  const status = String(fd.get("status"));
  if (!isScheduleStatus(status)) return;
  const supabase = await createClient();
  await supabase.from("work_schedules").update({ status }).eq("id", String(fd.get("id")));
  refresh();
}

export async function deleteSchedule(fd: FormData) {
  await requireRole(pathRoles("/schedule"));
  const supabase = await createClient();
  const { data } = await supabase
    .from("work_schedules")
    .delete()
    .eq("id", String(fd.get("id")))
    .select("start_date")
    .maybeSingle();
  refresh();
  redirect(data ? `/schedule?ym=${data.start_date.slice(0, 7)}` : "/schedule");
}
