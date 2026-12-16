"use server";

// 보안공지 화면의 저장 동작 (서버 액션). 모두 관리자·엔지니어만 (requireRole + DB 의 RLS 두 겹).
//
//   saveVerdict      판정 한 줄을 사람이 고친다 → 출처가 "사람"이 되어 자동 판정이 다시 덮어쓰지 않는다
//   resetVerdict     사람 판정을 자동 판정으로 되돌린다 (그 고객사를 바로 다시 판정)
//   saveNote         공지의 분석 메모
//   saveKoreanTitle  공지의 한글 제목 (비우면 자동 한글 제목으로 돌아간다)
//   saveServer       판정용 서버 등록·수정 → 그 고객사를 바로 다시 판정
//   deleteServer     판정용 서버 삭제 → 그 서버의 판정도 지워지고(DB cascade) 고객사를 다시 판정

import { refresh } from "next/cache";
import { requireRole } from "@/lib/auth";
import { pathRoles } from "@/lib/roles";
import { createClient } from "@/lib/supabase/server";
import { SB_ACTIONS, SB_SERVER_PRODUCTS, SB_STATUSES, parseFeatureList, parseVersion } from "@/lib/security-bulletins";
import { rejudge } from "@/lib/security-rejudge";
import { oneOf } from "@/lib/kb-fields";

export type FormState = { ok?: string; error?: string } | undefined;

const requireStaff = () => requireRole(pathRoles("/security"));

/** 폼 값 하나 (앞뒤 공백 제거, 빈 값은 null) */
function text(fd: FormData, key: string) {
  const v = String(fd.get(key) ?? "").trim();
  return v === "" ? null : v;
}

const isUuid = (v: string | null): v is string => Boolean(v && /^[0-9a-f-]{36}$/i.test(v));

export async function saveVerdict(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const id = text(fd, "id");
  const status = oneOf(SB_STATUSES, text(fd, "status"));
  if (!isUuid(id)) return { error: "판정을 찾을 수 없습니다. 화면을 새로 고친 뒤 다시 하세요." };
  if (!status) return { error: "판정(해당·미확인·해당 없음)을 고르세요." };
  const reason = text(fd, "reason");
  // 사람이 판정할 때는 근거를 꼭 남긴다 (나중에 왜 그렇게 봤는지 알 수 있게)
  if (!reason) return { error: "근거를 적어 주세요. 예: 운영 messages.log CWWKF0012I 확인 (12/16)" };
  const action = text(fd, "action_status");
  const supabase = await createClient();
  const { error } = await supabase
    .from("security_verdicts")
    .update({
      status,
      reason,
      how_to_check: text(fd, "how_to_check"),
      action_status: action ? (oneOf(SB_ACTIONS, action) ?? null) : null,
      source: "manual",
      updated_by: user.id,
    })
    .eq("id", id);
  if (error) return { error: `저장 실패: ${error.message}` };
  refresh();
  return { ok: "저장했습니다 (사람 판정 — 자동 판정이 덮어쓰지 않습니다)." };
}

export async function resetVerdict(fd: FormData): Promise<void> {
  const user = await requireStaff();
  const id = text(fd, "id");
  if (!isUuid(id)) return;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("security_verdicts")
    .update({ source: "auto", updated_by: user.id })
    .eq("id", id)
    .select("customer_id")
    .single();
  if (error || !data) throw new Error(`되돌리기 실패: ${error?.message ?? "판정 없음"}`);
  await rejudge(supabase, data.customer_id); // 바로 자동 판정 값으로 바꾼다
  refresh();
}

export async function saveNote(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireStaff();
  const id = text(fd, "id");
  if (!isUuid(id)) return { error: "공지를 찾을 수 없습니다." };
  const supabase = await createClient();
  const { error } = await supabase.from("security_bulletins").update({ analyst_note: text(fd, "analyst_note") }).eq("id", id);
  if (error) return { error: `저장 실패: ${error.message}` };
  refresh();
  return { ok: "분석 메모를 저장했습니다." };
}

export async function saveKoreanTitle(_prev: FormState, fd: FormData): Promise<FormState> {
  await requireStaff();
  const id = text(fd, "id");
  if (!isUuid(id)) return { error: "공지를 찾을 수 없습니다." };
  // 줄바꿈·연속 공백은 한 칸으로 (목록에서 한 줄로 보이는 제목이라)
  const value = (text(fd, "title_ko") ?? "").replace(/\s+/g, " ").trim();
  if (value.length > 200) return { error: `한글 제목은 200자까지 적을 수 있습니다 (지금 ${value.length}자).` };
  const supabase = await createClient();
  // 빈 값이면 null 로 저장 → 화면이 다시 자동 한글 제목을 쓴다
  const { error } = await supabase.from("security_bulletins").update({ title_ko: value || null }).eq("id", id);
  if (error) return { error: `저장 실패: ${error.message}` };
  refresh();
  return { ok: value ? "한글 제목을 저장했습니다." : "자동 한글 제목으로 되돌렸습니다." };
}

export async function saveServer(_prev: FormState, fd: FormData): Promise<FormState> {
  const user = await requireStaff();
  const id = text(fd, "id");
  const customerId = text(fd, "customer_id");
  const serverName = text(fd, "server_name");
  const product = oneOf(SB_SERVER_PRODUCTS, text(fd, "product"));
  const version = text(fd, "version");
  const checkedOn = text(fd, "features_checked_on");
  if (!isUuid(customerId)) return { error: "고객사를 고르세요." };
  if (!serverName) return { error: "서버 이름을 적어 주세요. 예: dlibwas" };
  if (!product) return { error: "제품(Liberty·tWAS·IHS)을 고르세요." };
  if (version && (!parseVersion(version) || version.split(".").length < 2)) {
    return { error: `버전은 숫자와 점으로 적어 주세요. 예: 26.0.0.10, 9.0.5.18 (받은 값: ${version})` };
  }
  if (checkedOn && !/^\d{4}-\d{2}-\d{2}$/.test(checkedOn)) return { error: "확인일은 날짜로 고르세요." };
  // 피처 목록: messages.log 의 CWWKF0012I 줄을 그대로 붙여 넣어도 된다. 비우면 "확인 안 함"(→ 피처 조건 공지는 미확인)
  const features = parseFeatureList(text(fd, "features"));
  if (features !== null && product !== "Liberty") return { error: "켜진 피처 목록은 Liberty 서버에만 적습니다." };
  if (features !== null && !checkedOn) return { error: "피처 목록을 적었으면 확인일도 적어 주세요 (언제 기준 목록인지 남기려고)." };

  const row = {
    customer_id: customerId,
    server_name: serverName,
    product,
    version,
    edition: text(fd, "edition"),
    features,
    features_checked_on: features === null ? null : checkedOn,
    check_method: text(fd, "check_method"),
    note: text(fd, "note"),
    updated_by: user.id,
  };
  const supabase = await createClient();
  let oldCustomer: string | null = null;
  if (id) {
    if (!isUuid(id)) return { error: "서버를 찾을 수 없습니다." };
    const { data: before } = await supabase.from("security_servers").select("customer_id").eq("id", id).maybeSingle();
    oldCustomer = before?.customer_id ?? null;
    const { error } = await supabase.from("security_servers").update(row).eq("id", id);
    if (error) return { error: error.code === "23505" ? "같은 고객사에 같은 이름·제품의 서버가 이미 있습니다." : `저장 실패: ${error.message}` };
  } else {
    const { error } = await supabase.from("security_servers").insert(row);
    if (error) return { error: error.code === "23505" ? "같은 고객사에 같은 이름·제품의 서버가 이미 있습니다." : `등록 실패: ${error.message}` };
  }
  // 저장한 서버의 고객사(와 고객사를 바꿨으면 예전 고객사)를 바로 다시 판정
  const r = await rejudge(supabase, customerId);
  if (oldCustomer && oldCustomer !== customerId) await rejudge(supabase, oldCustomer);
  refresh();
  return { ok: `저장했습니다. 다시 판정: 새로 ${r.inserted} · 바뀜 ${r.updated} · 지움 ${r.deleted} (사람 판정 ${r.kept_manual}건은 그대로)` };
}

export async function deleteServer(fd: FormData): Promise<void> {
  await requireStaff();
  const id = text(fd, "id");
  if (!isUuid(id)) return;
  const supabase = await createClient();
  const { data, error } = await supabase.from("security_servers").delete().eq("id", id).select("customer_id").single();
  if (error || !data) throw new Error(`삭제 실패: ${error?.message ?? "서버 없음"}`);
  await rejudge(supabase, data.customer_id);
  refresh();
}
