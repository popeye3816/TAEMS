"use server";

// 고객사 계약 종료·재개·삭제 (서버 액션)
//
// 왜 따로 두었나: 세 가지 모두 되돌리기 어렵거나 영향 범위가 큰 작업이라, 일반 정보 수정(actions.ts 의 saveCustomer)과
// 섞지 않고 한 파일에서 규칙을 읽을 수 있게 했다.
//
// 규칙
//   계약 종료: 관리자·엔지니어. 종료일(필수)·사유를 남기고, 종료일 뒤의 아직 하지 않은 점검을 취소한다.
//   계약 재개: 관리자·엔지니어. 종료일·사유를 지운다. 취소한 점검은 되살리지 않는다.
//   삭제:      관리자만. 이슈·완료한 점검·결과서 파일이 하나라도 있으면 거부한다(이력 보존 → 계약 종료를 쓴다).
//              고객사 이름을 그대로 입력해야 한다(다른 고객사를 실수로 지우는 것을 막음).
// DB 쪽 처리는 supabase/migrations/20261129010000_customer_contract_end.sql 의 함수가 한다.

import { refresh } from "next/cache";
import { redirect } from "next/navigation";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { deleteBlockMessage, isValidDate } from "@/lib/customer-contract";

export type FormState = { ok?: string; error?: string } | undefined;

const requireStaff = () => requireRole(pathRoles("/customers"));

/** 폼에서 값 하나를 읽어 앞뒤 공백을 떼고, 비어 있으면 null. */
function text(fd: FormData, key: string) {
  const v = String(fd.get(key) ?? "").trim();
  return v === "" ? null : v;
}

/**
 * 계약 종료.
 * 폼 값: id(고객사), ended_on(종료일 YYYY-MM-DD), ended_reason(사유, 선택)
 * 돌려주는 값: 성공하면 { ok: 안내 문장 }, 실패하면 { error: 무엇이 틀렸고 어떻게 하면 되는지 }
 */
export async function endContract(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireStaff();
  const id = text(fd, "id");
  const endedOn = text(fd, "ended_on");
  if (!id) return { error: "고객사를 알 수 없습니다. 화면을 새로 고친 뒤 다시 시도하세요." };
  if (!endedOn || !isValidDate(endedOn)) return { error: "종료일을 날짜(예: 2026-11-30)로 입력하세요." };

  const supabase = await createClient();
  const { data, error } = await supabase.rpc("end_customer_contract", {
    p_id: id,
    p_ended_on: endedOn,
    p_reason: text(fd, "ended_reason") ?? undefined,
  });
  if (error) return { error: `계약 종료 실패: ${error.message}` };

  refresh(); // 상세 화면의 상태 표시·점검 목록을 새로 그린다
  return { ok: data > 0 ? `계약 종료로 바꿨습니다. 종료일 뒤의 점검 ${data}건을 취소했습니다.` : "계약 종료로 바꿨습니다." };
}

/** 계약 재개(다시 계약중). 폼 값: id */
export async function resumeContract(fd: FormData) {
  await requireStaff();
  const id = text(fd, "id");
  if (!id) return;
  const supabase = await createClient();
  const { error } = await supabase.rpc("resume_customer_contract", { p_id: id });
  // 이 액션은 확인 버튼(ConfirmSubmit)에서 불러 결과 문장을 보여 줄 자리가 없다. 실패는 오류 화면으로 알린다.
  if (error) throw new Error(`계약 재개 실패: ${error.message}`);
  refresh();
}

/**
 * 고객사 삭제 (관리자만).
 * 폼 값: id, confirm_name(확인용으로 입력한 고객사 이름)
 * 지워지는 것: 고객사와 그 담당자·시스템·접속정보·계약·담당 배정·점검 주기·취소/미실시 점검·작업 일정.
 * 지식베이스 글은 남고 고객사 연결만 끊긴다.
 */
export async function deleteCustomer(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireRole(["admin"]);
  const id = text(fd, "id");
  if (!id) return { error: "고객사를 알 수 없습니다. 화면을 새로 고친 뒤 다시 시도하세요." };

  const supabase = await createClient();
  const { data: customer } = await supabase.from("customers").select("name").eq("id", id).maybeSingle();
  if (!customer) return { error: "이미 삭제됐거나 없는 고객사입니다." };
  if (text(fd, "confirm_name") !== customer.name) {
    return { error: `확인을 위해 고객사 이름 "${customer.name}" 을(를) 그대로 입력하세요.` };
  }

  // 이력이 있으면 삭제하지 않는다
  const { data: blockers, error: checkError } = await supabase.rpc("customer_delete_blockers", { p_id: id });
  if (checkError || !blockers?.[0]) return { error: `삭제 전 확인 실패: ${checkError?.message ?? "결과 없음"}` };
  const blocked = deleteBlockMessage(blockers[0]);
  if (blocked) return { error: blocked };

  const { error } = await supabase.from("customers").delete().eq("id", id);
  if (error) return { error: `삭제 실패: ${error.message}` };
  // 다시 읽어 정말 지워졌는지 확인한다 (RLS 가 삭제를 조용히 막으면 오류 없이 0건이 지워진다)
  const { data: still } = await supabase.from("customers").select("id").eq("id", id).maybeSingle();
  if (still) return { error: "삭제되지 않았습니다. 관리자 권한인지 확인하세요." };
  redirect("/customers");
}
