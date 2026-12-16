"use client";

// 보안공지 화면의 입력 폼 (브라우저 쪽). 저장은 모두 서버 액션(actions.ts)이 하고, 권한도 거기서 다시 확인한다.
//
//   NoteForm        공지의 분석 메모
//   TitleForm       공지의 한글 제목 고치기 (펼침 상자, 비우면 자동 제목)
//   VerdictEditor   판정 한 줄 고치기 (펼침 상자) + 자동 판정으로 되돌리기
//   ServerForm      판정용 서버 등록·수정 (켜진 피처는 messages.log 의 CWWKF0012I 줄을 그대로 붙여 넣는다)

import { ActionForm, ConfirmSubmit, Field } from "@/components/action-form";
import { SB_ACTIONS, SB_SERVER_PRODUCTS, SB_STATUSES, SB_STATUS_LABEL, SB_PRODUCT_LABEL } from "@/lib/security-bulletins";
import { deleteServer, resetVerdict, saveKoreanTitle, saveNote, saveServer, saveVerdict } from "./actions";

export function NoteForm({ id, note }: { id: string; note: string | null }) {
  return (
    <ActionForm action={saveNote} keepInputs submitLabel="메모 저장">
      <input type="hidden" name="id" value={id} />
      <textarea
        name="analyst_note"
        defaultValue={note ?? ""}
        rows={3}
        className="input w-full"
        placeholder="예: iFix 는 26.0.0.6·26.0.0.9·26.0.0.11 용만 있음 — 그 밖의 버전은 먼저 올린 뒤 적용"
        aria-label="분석 메모"
      />
    </ActionForm>
  );
}

/** 한글 제목 고치기. value = 사람이 고친 제목(없으면 빈칸), auto = 규칙으로 만든 제목(빈칸일 때 쓰이는 값) */
export function TitleForm({ id, value, auto }: { id: string; value: string | null; auto: string }) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer text-blue-800 hover:underline">한글 제목 고치기</summary>
      <div className="mt-2 max-w-xl rounded-md border border-slate-200 bg-white p-3 shadow-sm">
        <ActionForm action={saveKoreanTitle} keepInputs submitLabel="제목 저장">
          <input type="hidden" name="id" value={id} />
          <Field label="한글 제목">
            <input name="title_ko" defaultValue={value ?? ""} maxLength={200} className="input w-full" placeholder={auto} />
          </Field>
          <p className="text-slate-500">비워 두고 저장하면 자동 제목을 씁니다: {auto}</p>
        </ActionForm>
      </div>
    </details>
  );
}

type VerdictValue = { id: string; status: string; reason: string | null; how_to_check: string | null; action_status: string | null; source: string };

export function VerdictEditor({ verdict: v, label }: { verdict: VerdictValue; label: string }) {
  return (
    <details className="text-xs">
      <summary className="cursor-pointer whitespace-nowrap text-blue-800 hover:underline" aria-label={label}>고치기</summary>
      <div className="mt-2 w-80 space-y-3 rounded-md border border-slate-200 bg-white p-3 shadow-sm">
        <ActionForm action={saveVerdict} keepInputs>
          <input type="hidden" name="id" value={v.id} />
          <Field label="판정">
            <select name="status" defaultValue={v.status} className="input w-full">
              {SB_STATUSES.map((s) => <option key={s} value={s}>{SB_STATUS_LABEL[s]}</option>)}
            </select>
          </Field>
          <Field label="근거 (필수)">
            <textarea name="reason" defaultValue={v.reason ?? ""} rows={3} className="input w-full" />
          </Field>
          <Field label="확인 방법 · 조치 메모">
            <textarea name="how_to_check" defaultValue={v.how_to_check ?? ""} rows={2} className="input w-full" />
          </Field>
          <Field label="조치 상태">
            <select name="action_status" defaultValue={v.action_status ?? ""} className="input w-full">
              <option value="">-</option>
              {SB_ACTIONS.map((a) => <option key={a}>{a}</option>)}
            </select>
          </Field>
        </ActionForm>
        {v.source === "manual" && (
          <ConfirmSubmit
            action={resetVerdict}
            id={v.id}
            label="자동 판정으로 되돌리기"
            message="사람이 적은 판정·근거를 버리고 규칙에 따른 자동 판정으로 바꿉니다. 계속할까요?"
          />
        )}
      </div>
    </details>
  );
}

export type ServerValue = {
  id?: string;
  customer_id?: string;
  server_name?: string;
  product?: string;
  version?: string | null;
  edition?: string | null;
  features?: string[] | null;
  features_checked_on?: string | null;
  check_method?: string | null;
  note?: string | null;
};

export function ServerForm({ server: s = {}, customers }: { server?: ServerValue; customers: { id: string; name: string }[] }) {
  return (
    <ActionForm action={saveServer} keepInputs resetOnSuccess={!s.id} submitLabel={s.id ? "저장" : "등록"}>
      {s.id && <input type="hidden" name="id" value={s.id} />}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Field label="고객사">
          <select name="customer_id" defaultValue={s.customer_id ?? ""} className="input w-full" required>
            <option value="">고르세요</option>
            {customers.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </Field>
        <Field label="서버 이름">
          <input name="server_name" defaultValue={s.server_name ?? ""} className="input w-full" placeholder="예: dlibwas" required />
        </Field>
        <Field label="제품">
          <select name="product" defaultValue={s.product ?? "Liberty"} className="input w-full">
            {SB_SERVER_PRODUCTS.map((p) => <option key={p} value={p}>{SB_PRODUCT_LABEL[p]}</option>)}
          </select>
        </Field>
        <Field label="버전">
          <input name="version" defaultValue={s.version ?? ""} className="input w-full font-mono" placeholder="예: 26.0.0.10" />
        </Field>
        <Field label="에디션">
          <input name="edition" defaultValue={s.edition ?? ""} className="input w-full" placeholder="예: ND, Base" />
        </Field>
        <Field label="피처 확인일">
          <input type="date" name="features_checked_on" defaultValue={s.features_checked_on ?? ""} className="input w-full" />
        </Field>
        <Field label="확인 방법" className="sm:col-span-2">
          <input name="check_method" defaultValue={s.check_method ?? ""} className="input w-full" placeholder="예: 운영 messages.log CWWKF0012I (담당자 전달)" />
        </Field>
      </div>
      <Field label="켜진 피처 (Liberty만) — messages.log 의 마지막 CWWKF0012I 줄을 그대로 붙여 넣거나 쉼표로 나눠 적습니다. 비우면 '확인 안 함'(피처 조건 공지는 미확인)">
        <textarea
          name="features"
          defaultValue={s.features ? s.features.join(", ") : ""}
          rows={3}
          className="input w-full font-mono text-xs"
          placeholder="CWWKF0012I: The server installed the following features: [collectiveMember-1.0, restConnector-2.0, servlet-4.0, …]."
        />
      </Field>
      <Field label="메모">
        <input name="note" defaultValue={s.note ?? ""} className="input w-full" />
      </Field>
    </ActionForm>
  );
}

export function DeleteServerButton({ id, name }: { id: string; name: string }) {
  return (
    <ConfirmSubmit action={deleteServer} id={id} message={`서버 ${name} 를 지웁니다. 이 서버의 판정(사람이 적은 것 포함)도 함께 지워집니다. 계속할까요?`} />
  );
}
