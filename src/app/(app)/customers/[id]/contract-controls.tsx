"use client";

// 고객사 상세 화면 오른쪽 위의 "계약 종료 / 계약 재개 / 삭제" 버튼과 입력 칸.
//
// 화면 흐름
//   계약중:   [계약 종료] 를 누르면 종료일(기본값 오늘)·사유 칸이 펼쳐진다 → [계약 종료 처리]
//   계약종료: [계약 재개] 는 확인 창을 거쳐 바로 처리. 관리자에게는 [삭제] 도 보인다.
//   삭제:     고객사 이름을 그대로 입력해야 한다(다르면 서버가 거부). 이력이 있어도 서버가 거부하고 이유를 알려 준다.
// 실제 처리와 권한 확인은 ../contract-actions.ts (서버) 가 한다. 여기서 숨긴 버튼은 편의일 뿐 보안 장치가 아니다.

import { useState } from "react";
import { Ban, RotateCcw, Trash2 } from "lucide-react";
import { ActionForm, ConfirmSubmit, Field } from "@/components/action-form";
import { deleteCustomer, endContract, resumeContract } from "../contract-actions";

/**
 * 인자
 *   id, name — 고객사
 *   ended    — 지금 계약종료 상태인가
 *   isAdmin  — 관리자인가 (삭제 버튼을 보일지)
 *   today    — 오늘 날짜(한국 시간, YYYY-MM-DD). 서버에서 계산해 넘긴다(브라우저 시계·시간대에 기대지 않기 위해)
 */
export function ContractControls({ id, name, ended, isAdmin, today }: { id: string; name: string; ended: boolean; isAdmin: boolean; today: string }) {
  // 지금 펼쳐 둔 입력 칸: 없음 / 계약 종료 / 삭제
  const [open, setOpen] = useState<null | "end" | "delete">(null);
  // 삭제 확인용으로 입력한 이름. 고객사 이름과 다르면 아래에 안내를 보여 주고, 서버도 거부한다.
  const [typed, setTyped] = useState("");

  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex flex-wrap items-center justify-end gap-2">
        {!ended && (
          <button type="button" className="btn-secondary" onClick={() => setOpen(open === "end" ? null : "end")} aria-expanded={open === "end"}>
            <Ban className="size-4" aria-hidden /> 계약 종료
          </button>
        )}
        {ended && (
          <span className="inline-flex items-center gap-1 rounded-md border border-slate-300 bg-white px-3 py-1.5 text-sm">
            <RotateCcw className="size-4 text-slate-500" aria-hidden />
            <ConfirmSubmit
              action={resumeContract}
              id={id}
              label="계약 재개"
              message={`${name} 을(를) 다시 계약중으로 되돌릴까요?\n종료할 때 취소한 점검은 되살아나지 않습니다. 월별 일정에서 다시 만들어 주세요.`}
            />
          </span>
        )}
        {isAdmin && (
          <button
            type="button"
            className="inline-flex items-center gap-1 text-xs text-red-700 hover:underline"
            onClick={() => setOpen(open === "delete" ? null : "delete")}
            aria-expanded={open === "delete"}
          >
            <Trash2 className="size-3.5" aria-hidden /> 삭제
          </button>
        )}
      </div>

      {open === "end" && (
        <div className="card w-full max-w-md p-4 text-left">
          <p className="mb-3 text-sm text-slate-600">
            계약 종료로 바꾸면 목록의 &quot;계약종료&quot;로 옮겨지고, 종료일 뒤에 잡힌 아직 하지 않은 점검이 취소됩니다. 정보와 이력은 그대로 남습니다.
          </p>
          <ActionForm action={endContract} submitLabel="계약 종료 처리" onSuccess={() => setOpen(null)}>
            <input type="hidden" name="id" value={id} />
            <Field label="종료일 *">
              <input type="date" name="ended_on" required defaultValue={today} className="input" />
            </Field>
            <Field label="사유 (선택)">
              <input name="ended_reason" placeholder="예: 재계약 안 함, 타사 전환, 시스템 폐기" maxLength={200} className="input" />
            </Field>
          </ActionForm>
        </div>
      )}

      {open === "delete" && (
        <div className="card w-full max-w-md border-red-200 p-4 text-left">
          <p className="mb-3 text-sm text-slate-700">
            <strong className="text-red-700">삭제는 되돌릴 수 없습니다.</strong> 잘못 등록한 고객사만 삭제하세요. 담당자·시스템·접속정보·계약·점검 주기가 함께 지워집니다.
            이슈나 완료한 점검이 있으면 삭제되지 않으니, 그런 고객사는 &quot;계약 종료&quot;를 쓰세요.
          </p>
          <ActionForm action={deleteCustomer} submitLabel="영구 삭제" keepInputs>
            <input type="hidden" name="id" value={id} />
            <Field label={`확인: 고객사 이름 "${name}" 을(를) 그대로 입력`}>
              <input name="confirm_name" value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" className="input" />
            </Field>
            {typed.trim() !== name && <p className="text-xs text-slate-500">이름이 같아야 삭제됩니다.</p>}
          </ActionForm>
        </div>
      )}
    </div>
  );
}
