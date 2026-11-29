-- 고객사 계약 종료·재개·삭제 (2026-11-29)
--
-- 무엇을 바꾸나
--   1. 고객사에 계약 종료일(ended_on)과 종료 사유(ended_reason)를 기록한다.
--      (이전에는 상태를 '계약종료'로 바꿀 수만 있었고, 언제·왜 끝났는지 남지 않았다)
--   2. end_customer_contract(): 계약 종료를 한 번에 처리한다.
--        - 상태를 '계약종료'로, 종료일·사유 기록
--        - 종료일 뒤에 잡혀 있는 "아직 하지 않은 점검"을 취소한다 (끝난 고객사의 점검이 일정·알림에 남지 않게)
--   3. resume_customer_contract(): 다시 계약중으로 되돌린다 (재계약, 잘못 누른 경우).
--   4. customer_delete_blockers(): 삭제해도 되는 고객사인지 알려 준다.
--      삭제는 "잘못 등록한 고객사"만 대상이다. 이슈·완료한 점검·결과서 파일이 하나라도 있으면
--      지원 이력이므로 삭제하지 않고 계약 종료로 남긴다 (화면에서 이 함수로 막는다).
--
-- 계약종료 고객사는 이미 월별 점검 생성·업무량·일정 선택 목록에서 빠진다 (customers.status = 'active' 조건).
-- 이 마이그레이션은 컬럼과 함수를 더하기만 하므로 이전 코드에서도 그대로 동작한다.
-- 되돌리기: 맨 아래 주석 참고.

alter table public.customers
  add column ended_on date,          -- 계약 종료일. 계약중이면 비어 있다
  add column ended_reason text;      -- 종료 사유 (예: 재계약 안 함, 타사 전환, 시스템 폐기)

comment on column public.customers.ended_on is '계약 종료일 (status = ended 일 때). 2026-11-29 이전에 종료 처리한 고객사는 비어 있을 수 있다';

-- 계약중인데 종료일이 남아 있는 어긋난 상태를 막는다.
-- (반대로 계약종료인데 종료일이 없는 것은 허용한다: 이 기능이 생기기 전에 종료 처리한 고객사가 그렇다)
alter table public.customers
  add constraint customers_ended_fields_check
  check (status = 'ended' or (ended_on is null and ended_reason is null));

-- ── 계약 종료 ─────────────────────────────────────────────────────────────
-- 인자: p_id 고객사, p_ended_on 종료일, p_reason 사유(없으면 null 또는 빈 문자열)
-- 돌려주는 값: 취소한 점검 건수
-- 권한: security invoker(기본값) → 호출한 사람의 권한(RLS)으로 실행된다. 관리자·엔지니어만 고객사와 점검을 고칠 수 있다.
-- 두 가지 변경이 한 함수 안에 있어, 중간에 실패하면 둘 다 되돌려진다 (반쯤 종료된 상태가 남지 않는다).
create or replace function public.end_customer_contract(p_id uuid, p_ended_on date, p_reason text default null)
returns integer
language plpgsql
set search_path = ''
as $$
declare
  canceled integer;
begin
  if p_ended_on is null then
    raise exception '종료일을 입력하세요.';
  end if;

  update public.customers
     set status = 'ended',
         ended_on = p_ended_on,
         ended_reason = nullif(btrim(coalesce(p_reason, '')), ''),
         updated_by = auth.uid()
   where id = p_id;
  if not found then
    -- 없는 고객사이거나, 권한이 없어 RLS 가 행을 숨긴 경우
    raise exception '고객사를 찾을 수 없거나 권한이 없습니다.';
  end if;

  -- 아직 하지 않은 점검(계획·일정 확정) 중 종료일 뒤의 것만 취소한다.
  --   날짜가 잡힌 점검: 그 날짜가 종료일 뒤
  --   날짜가 없는 점검: 그 달의 1일이 종료일 뒤 (= 종료한 달의 다음 달부터)
  -- 종료한 달에 날짜 없이 남은 점검은 실제로 했는지 사람이 판단해야 하므로 건드리지 않는다.
  -- 완료·결과서 제출된 점검은 이력이므로 손대지 않는다.
  update public.inspections
     set status = 'canceled', updated_by = auth.uid()
   where customer_id = p_id
     and status in ('planned', 'scheduled')
     and coalesce(scheduled_date, make_date(year, month, 1)) > p_ended_on;
  get diagnostics canceled = row_count;

  return canceled;
end;
$$;

-- ── 계약 재개 ─────────────────────────────────────────────────────────────
-- 다시 계약중으로 되돌리고 종료일·사유를 지운다.
-- 종료할 때 취소한 점검은 되살리지 않는다: 월별 일정 화면의 "이번 달 점검 만들기"가 빠진 점검을 다시 만든다.
create or replace function public.resume_customer_contract(p_id uuid)
returns void
language plpgsql
set search_path = ''
as $$
begin
  update public.customers
     set status = 'active', ended_on = null, ended_reason = null, updated_by = auth.uid()
   where id = p_id;
  if not found then
    raise exception '고객사를 찾을 수 없거나 권한이 없습니다.';
  end if;
end;
$$;

-- ── 삭제해도 되는지 ───────────────────────────────────────────────────────
-- 돌려주는 값(한 줄): 이슈 건수, 완료·결과서 제출된 점검 건수, 결과서 파일 건수.
-- 셋 다 0 이어야 삭제할 수 있다. 화면(deleteCustomer 액션)이 이 값을 보고 막는다.
-- (이슈는 DB 가 스스로도 막는다: issues.customer_id 가 on delete restrict)
create or replace function public.customer_delete_blockers(p_id uuid)
returns table (issues integer, done_inspections integer, report_files integer)
language sql
stable
set search_path = ''
as $$
  select
    (select count(*)::int from public.issues i where i.customer_id = p_id),
    (select count(*)::int from public.inspections n where n.customer_id = p_id and n.status in ('done', 'reported')),
    (select count(*)::int from public.inspection_reports r where r.customer_id = p_id)
$$;

-- ── 되돌리기 (필요할 때 손으로 실행) ──────────────────────────────────────
--   drop function public.customer_delete_blockers(uuid);
--   drop function public.resume_customer_contract(uuid);
--   drop function public.end_customer_contract(uuid, date, text);
--   alter table public.customers drop constraint customers_ended_fields_check,
--     drop column ended_reason, drop column ended_on;
