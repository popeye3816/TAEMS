-- 통합 시험: 고객사 계약 종료·재개·삭제 (20261129010000_customer_contract_end.sql) 가 실제 DB에서 뜻대로 동작하는가
--
-- 실행 (노트북 내부 구성, WSL Ubuntu 에서 저장소 폴더 기준):
--   docker exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1 < scripts/tests/customer-contract-db.test.sql
-- 실행 계정: postgres (권한 시험은 안에서 역할을 바꿔 가며 한다)
-- 전제: 마이그레이션이 적용돼 있어야 한다 (bash deploy/taems.sh migrate).
--
-- 안전: 전체가 한 트랜잭션이고 맨 끝에서 rollback 한다. 시험용 고객사(ZZ시험…)는 남지 않고 기존 자료도 바뀌지 않는다.
-- 결과: 시험마다 "통과: …" 를 찍는다. 틀리면 "실패: …" 오류로 멈춘다. 마지막 줄 "통과 N건" 이 나오면 전부 통과.

begin;

create temp table t_result (name text) on commit drop;

-- 시험 도우미: 조건이 참이면 통과로 적고, 거짓이면 오류를 내 멈춘다.
create function pg_temp.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception '실패: %', name; end if;
  insert into t_result values (name);
  raise notice '통과: %', name;
end $$;

-- ── 준비: 시험용 고객사 2곳과 점검 6건 ───────────────────────────────────
-- 종료일은 2026-06-15 로 잡는다. 점검은 종료일 앞·뒤, 날짜 있음·없음, 완료·미완료를 섞는다.
insert into public.customers (id, name) values
  ('00000000-0000-0000-0000-0000000000a1', 'ZZ시험 종료할 고객사'),
  ('00000000-0000-0000-0000-0000000000a2', 'ZZ시험 빈 고객사');

insert into public.inspections (customer_id, year, month, status, scheduled_date, summary) values
  ('00000000-0000-0000-0000-0000000000a1', 2026, 5, 'done',      '2026-05-20', 'A 종료 전 완료'),
  ('00000000-0000-0000-0000-0000000000a1', 2026, 6, 'scheduled', '2026-06-10', 'B 종료 전 날짜 확정'),
  ('00000000-0000-0000-0000-0000000000a1', 2026, 6, 'scheduled', '2026-06-25', 'C 종료 뒤 날짜 확정'),
  ('00000000-0000-0000-0000-0000000000a1', 2026, 6, 'planned',   null,         'D 종료한 달, 날짜 없음'),
  ('00000000-0000-0000-0000-0000000000a1', 2026, 7, 'planned',   null,         'E 다음 달, 날짜 없음'),
  ('00000000-0000-0000-0000-0000000000a1', 2026, 8, 'done',      '2026-08-01', 'F 종료 뒤지만 이미 완료');

-- ── 1. 계약 종료 ──────────────────────────────────────────────────────────
select pg_temp.ok(
  public.end_customer_contract('00000000-0000-0000-0000-0000000000a1', '2026-06-15', '  재계약 안 함  ') = 2,
  '계약 종료는 취소한 점검 건수(2건)를 돌려준다');

select pg_temp.ok(
  (select (status, ended_on, ended_reason) = ('ended', date '2026-06-15', '재계약 안 함')
   from public.customers where id = '00000000-0000-0000-0000-0000000000a1'),
  '상태·종료일·사유가 기록된다 (사유의 앞뒤 공백은 뗀다)');

select pg_temp.ok(
  (select array_agg(left(summary, 1) order by summary) from public.inspections
   where customer_id = '00000000-0000-0000-0000-0000000000a1' and status = 'canceled') = array['C', 'E'],
  '종료일 뒤의 미완료 점검(C, E)만 취소된다');

select pg_temp.ok(
  (select array_agg(left(summary, 1) || ':' || status order by summary) from public.inspections
   where customer_id = '00000000-0000-0000-0000-0000000000a1' and status <> 'canceled')
  = array['A:done', 'B:scheduled', 'D:planned', 'F:done'],
  '종료 전 점검·종료한 달의 날짜 없는 점검·완료한 점검은 그대로다');

-- ── 2. 잘못된 입력 ────────────────────────────────────────────────────────
do $$
begin
  begin
    perform public.end_customer_contract('00000000-0000-0000-0000-0000000000a2', null, null);
  exception when others then
    perform pg_temp.ok(sqlerrm like '%종료일%', '종료일이 없으면 거부하고 이유를 알려 준다');
    return;
  end;
  raise exception '실패(거부되지 않음): 종료일 없는 계약 종료';
end $$;

do $$
begin
  begin
    perform public.end_customer_contract('00000000-0000-0000-0000-00000000dead', '2026-06-15', null);
  exception when others then
    perform pg_temp.ok(sqlerrm like '%찾을 수 없%', '없는 고객사는 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 없는 고객사 계약 종료';
end $$;

do $$
begin
  begin
    update public.customers set ended_on = '2026-01-01' where id = '00000000-0000-0000-0000-0000000000a2';
  exception when check_violation then
    perform pg_temp.ok(true, '계약중인 고객사에 종료일만 넣는 것은 DB 가 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 계약중 + 종료일';
end $$;

-- ── 3. 삭제해도 되는지 ────────────────────────────────────────────────────
select pg_temp.ok(
  (select (issues, done_inspections, report_files) = (0, 2, 0)
   from public.customer_delete_blockers('00000000-0000-0000-0000-0000000000a1')),
  '완료한 점검이 2건 있는 고객사는 삭제 차단 대상으로 나온다');

select pg_temp.ok(
  (select (issues, done_inspections, report_files) = (0, 0, 0)
   from public.customer_delete_blockers('00000000-0000-0000-0000-0000000000a2')),
  '이력이 없는 고객사는 삭제할 수 있다고 나온다');

-- ── 4. 계약 재개 ──────────────────────────────────────────────────────────
select public.resume_customer_contract('00000000-0000-0000-0000-0000000000a1');
select pg_temp.ok(
  (select status = 'active' and ended_on is null and ended_reason is null
   from public.customers where id = '00000000-0000-0000-0000-0000000000a1'),
  '계약 재개는 계약중으로 되돌리고 종료일·사유를 지운다');
select pg_temp.ok(
  (select count(*) = 2 from public.inspections
   where customer_id = '00000000-0000-0000-0000-0000000000a1' and status = 'canceled'),
  '계약 재개는 취소한 점검을 되살리지 않는다');

-- ── 5. 권한 (RLS) ─────────────────────────────────────────────────────────
-- 역할을 바꾼 상태에서는 시험 도우미(임시 표·함수)를 쓸 권한이 없으므로, 결과를 세션 변수에 담아 두고 돌아와서 확인한다.
-- 직원으로 등록되지 않은 계정이 계약 종료를 부르면: RLS 가 고객사 행을 숨겨 "찾을 수 없음" 으로 거부돼야 한다.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
do $$
begin
  begin
    perform public.end_customer_contract('00000000-0000-0000-0000-0000000000a2', '2026-06-15', null);
    perform set_config('t.seen', 'allowed', true);
  exception when others then
    perform set_config('t.seen', 'denied', true);
  end;
end $$;
reset role;
-- 위에서 꾸민 가짜 로그인 정보를 지운다. 남겨 두면 아래 호출이 "수정한 사람"에 없는 사용자 번호를 적으려다 실패한다.
select set_config('request.jwt.claims', '', true);
select pg_temp.ok(current_setting('t.seen') = 'denied', '직원이 아닌 계정은 계약 종료를 할 수 없다');
select pg_temp.ok(
  (select status = 'active' from public.customers where id = '00000000-0000-0000-0000-0000000000a2'),
  '거부된 뒤 고객사 상태는 그대로다');

-- 로그인하지 않은 사람(anon)은 삭제 차단 확인 함수로도 건수를 알아낼 수 없어야 한다 (RLS 로 0 이 나온다)
select public.end_customer_contract('00000000-0000-0000-0000-0000000000a1', '2026-06-15', null);  -- 다시 종료 상태로
set local role anon;
select set_config('t.seen',
  (select done_inspections::text from public.customer_delete_blockers('00000000-0000-0000-0000-0000000000a1')), true);
reset role;
select pg_temp.ok(current_setting('t.seen') = '0', '로그인하지 않으면 삭제 차단 확인 함수에 건수가 보이지 않는다');

select format('통과 %s건', count(*)) as 결과 from t_result;

rollback;
