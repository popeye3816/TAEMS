import { ActionForm, Field } from "@/components/action-form";
import {
  DAY_PARTS,
  DAY_PART_LABEL,
  KIND_LABEL,
  SCHEDULE_KINDS,
  SCHEDULE_STATUSES,
  SCHEDULE_STATUS_LABEL,
} from "@/lib/schedule-fields";
import { saveSchedule } from "../work-actions";

export type ScheduleDefaults = {
  id?: string;
  kind: string;
  customer_id: string | null;
  title: string | null;
  start_date: string;
  end_date: string;
  day_part: string;
  method: string;
  status: string;
  note: string | null;
  inspection_id: string | null;
  issue_id: string | null;
  engineer_ids: string[];
};

// 일정 등록·수정 폼 (새 일정, 상세 화면 공용)
export function ScheduleForm({
  defaults,
  customers,
  engineers,
}: {
  defaults: ScheduleDefaults;
  customers: { id: string; name: string }[];
  engineers: { id: string; name: string }[];
}) {
  return (
    <ActionForm action={saveSchedule} submitLabel={defaults.id ? "저장" : "등록"}>
      {defaults.id && <input type="hidden" name="id" value={defaults.id} />}
      {defaults.inspection_id && <input type="hidden" name="inspection_id" value={defaults.inspection_id} />}
      {defaults.issue_id && <input type="hidden" name="issue_id" value={defaults.issue_id} />}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="종류 *">
          <select name="kind" defaultValue={defaults.kind} className="input">
            {SCHEDULE_KINDS.map((k) => (
              <option key={k} value={k}>
                {KIND_LABEL[k]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="고객사 (회의·교육·기타는 비워도 됨)" className="lg:col-span-2">
          <select name="customer_id" defaultValue={defaults.customer_id ?? ""} className="input">
            <option value="">— 사내 일정 —</option>
            {customers.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </Field>
        <Field label="상태">
          <select name="status" defaultValue={defaults.status} className="input">
            {SCHEDULE_STATUSES.map((s) => (
              <option key={s} value={s}>
                {SCHEDULE_STATUS_LABEL[s]}
              </option>
            ))}
          </select>
        </Field>

        <Field label="시작일 *">
          <input name="start_date" type="date" required defaultValue={defaults.start_date} className="input" />
        </Field>
        <Field label="종료일 (하루면 같은 날)">
          <input name="end_date" type="date" defaultValue={defaults.end_date} className="input" />
        </Field>
        <Field label="시간대">
          <select name="day_part" defaultValue={defaults.day_part} className="input">
            {DAY_PARTS.map((p) => (
              <option key={p} value={p}>
                {DAY_PART_LABEL[p]}
              </option>
            ))}
          </select>
        </Field>
        <Field label="방식">
          <select name="method" defaultValue={defaults.method} className="input">
            <option>방문</option>
            <option>원격</option>
          </select>
        </Field>

        <Field label="내용" className="sm:col-span-2 lg:col-span-4">
          <input
            name="title"
            defaultValue={defaults.title ?? ""}
            placeholder="예: WAS 응답 지연 원인 분석, 패치 적용, 3일 상주 점검"
            className="input"
          />
        </Field>
      </div>

      <fieldset className="space-y-1.5 text-sm">
        <legend className="text-slate-600">담당 엔지니어 (여러 명 선택 가능)</legend>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {engineers.map((e) => (
            <label key={e.id} className="inline-flex items-center gap-1.5">
              <input type="checkbox" name="engineer_ids" value={e.id} defaultChecked={defaults.engineer_ids.includes(e.id)} />
              {e.name}
            </label>
          ))}
        </div>
      </fieldset>

      <Field label="메모">
        <textarea name="note" rows={2} defaultValue={defaults.note ?? ""} className="input" />
      </Field>
    </ActionForm>
  );
}
