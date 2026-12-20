-- 통합 시험: 아사나 문의 표·적재 함수(20261220000000_asana_tasks.sql)가 실제 DB에서 뜻대로 동작하는가
--
-- 실행 (노트북 내부 구성, WSL Ubuntu 에서 저장소 폴더 기준):
--   docker exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1 < scripts/tests/asana-db.test.sql
-- 실행 계정: postgres. 권한 시험은 안에서 역할을 바꿔 가며 한다.
-- 전제: 마이그레이션 적용. 실제 정리분이 적재돼 있으면 "실제 데이터" 시험(5절)도 확인한다(없으면 통과로 둔다).
-- 안전: 한 트랜잭션이고 맨 끝에서 rollback. 시험용 작업번호(9999990000000001~)로만 넣으므로 실제 데이터와 섞이지 않는다.
-- 결과: 시험마다 "통과: …". 틀리면 "실패: …" 로 멈춘다. 마지막 줄 "통과 N건".

begin;

create temp table t_result (name text) on commit drop;
create function pg_temp.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception '실패: %', name; end if;
  insert into t_result values (name);
  raise notice '통과: %', name;
end $$;

-- ── 1. 처음 적재 ──────────────────────────────────────────────────────────
select pg_temp.ok(
  (select inserted = 2 and updated = 0 from public.load_asana_tasks($j$[
    {"task_id":"9999990000000001","project":"JENNIFER5","title":"시험 작업 하나","customer":"시험고객",
     "poster":"홍길동(시험) / 서버 5.6.4.19","reason":"ZZ키워드 이유","answer":"본사 답변 A","result":"답변 완료",
     "status":"answered","mail_date":"2026-12-17","first_seen":"2026-12-20","last_checked":"2026-12-20","source_doc":"a.md"},
    {"task_id":"9999990000000002","title":"시험 작업 둘","customer":"","reason":"","answer":"","result":"미결",
     "status":"pending","mail_date":"","first_seen":"2026-12-20","last_checked":"2026-12-20","source_doc":"a.md"}
  ]$j$)),
  '새 작업 2건을 넣으면 새로 2, 고침 0 을 돌려준다');

select pg_temp.ok(
  (select customer is null and mail_date is null and project = '' from public.asana_tasks where task_id = '9999990000000002'),
  '빈 고객사·메일 날짜는 null, 빠진 프로젝트는 빈 문자열로 들어간다');
select pg_temp.ok(
  (select search_text like '%zz키워드%' and search_text like '%홍길동%' and search_text like '%9999990000000001%'
     from public.asana_tasks where task_id = '9999990000000001'),
  '검색용 문자열에 이유·올린 사람·작업번호가 소문자로 들어간다');

-- ── 2. 다시 적재 (미결 → 답변 완료, 처음 정리한 날 보존) ──────────────────
select pg_temp.ok(
  (select inserted = 0 and updated = 1 from public.load_asana_tasks($j$[
    {"task_id":"9999990000000002","title":"시험 작업 둘","answer":"(Albert) 새 답변","result":"답변 완료",
     "status":"answered","first_seen":"2026-12-27","last_checked":"2026-12-28","source_doc":"b.md"}
  ]$j$)),
  '같은 작업번호를 다시 넣으면 고침 1 (중복 행이 생기지 않는다)');
select pg_temp.ok(
  (select status = 'answered' and first_seen = '2026-12-20' and last_checked = '2026-12-28' and source_doc = 'b.md'
     from public.asana_tasks where task_id = '9999990000000002'),
  '상태·확인일은 바뀌고, 처음 정리한 날은 더 이른 날(12-20)을 남긴다');
select pg_temp.ok((select count(*) = 2 from public.asana_tasks where task_id like '999999%'), '시험 작업은 여전히 2건');

-- 메일 날짜를 빼고 다시 넣어도 있던 메일 날짜는 지키고, 마지막 확인일은 뒤로 가지 않는다
select public.load_asana_tasks($j$[{"task_id":"9999990000000001","title":"시험 작업 하나","status":"answered",
  "first_seen":"2026-12-20","last_checked":"2026-12-20"}]$j$);
select pg_temp.ok(
  (select mail_date = '2026-12-17' from public.asana_tasks where task_id = '9999990000000001'),
  '메일 날짜가 빈 줄로 덮어도 있던 메일 날짜는 남는다');

-- ── 3. 잘못된 입력은 통째로 거부 (트랜잭션) ───────────────────────────────
do $$
begin
  begin
    perform public.load_asana_tasks($j$[
      {"task_id":"9999990000000003","title":"정상","status":"answered","first_seen":"2026-12-20","last_checked":"2026-12-20"},
      {"task_id":"9999990000000004","title":"상태 틀림","status":"done","first_seen":"2026-12-20","last_checked":"2026-12-20"}
    ]$j$);
  exception when check_violation then
    perform pg_temp.ok(not exists (select 1 from public.asana_tasks where task_id = '9999990000000003'),
                       '없는 상태값이 하나라도 있으면 거부하고, 앞의 정상 작업도 남기지 않는다');
    return;
  end;
  raise exception '실패(거부되지 않음): 없는 상태값';
end $$;

do $$
begin
  begin
    perform public.load_asana_tasks($j$[{"task_id":"abc","title":"x","status":"answered","first_seen":"2026-12-20","last_checked":"2026-12-20"}]$j$);
  exception when check_violation then
    perform pg_temp.ok(true, '숫자가 아닌 작업번호는 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 숫자 아닌 작업번호';
end $$;

do $$
begin
  begin
    perform public.load_asana_tasks($j$[{"task_id":"9999990000000005","title":"  ","status":"answered","first_seen":"2026-12-20","last_checked":"2026-12-20"}]$j$);
  exception when check_violation then
    perform pg_temp.ok(true, '빈 제목은 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 빈 제목';
end $$;

do $$
begin
  begin
    perform public.load_asana_tasks($j$[{"task_id":"9999990000000006","title":"x","status":"answered","first_seen":"2026-12-20","last_checked":"2026-12-19"}]$j$);
  exception when check_violation then
    perform pg_temp.ok(true, '마지막 확인일이 처음 정리한 날보다 앞서면 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 확인일 역전';
end $$;

do $$
begin
  begin
    perform public.load_asana_tasks('{"tasks":[]}');
  exception when others then
    perform pg_temp.ok(sqlerrm like '%배열%', '배열이 아닌 입력은 이유와 함께 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 배열 아님';
end $$;

-- ── 4. 권한 ───────────────────────────────────────────────────────────────
-- 역할을 바꾼 상태에서는 시험 도우미를 쓸 수 없으므로 결과를 세션 변수에 담아 두고 돌아와서 확인한다.
-- (1) 직원이 아닌(명단에 없는) 로그인 계정
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select set_config('t.seen', (select count(*)::text from public.asana_tasks), true);
do $$
begin
  begin
    perform public.load_asana_tasks('[]');
    perform set_config('t.load', 'allowed', true);
  exception when insufficient_privilege then
    perform set_config('t.load', 'denied', true);
  end;
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.ok(current_setting('t.seen') = '0', '직원이 아닌 계정에는 아사나 문의가 보이지 않는다');
select pg_temp.ok(current_setting('t.load') = 'denied', '로그인한 일반 계정은 적재 함수를 부를 수 없다 (service_role 만)');

-- (2) 로그인하지 않은 사람
set local role anon;
select set_config('t.seen', (select count(*)::text from public.asana_tasks), true);
reset role;
select pg_temp.ok(current_setting('t.seen') = '0', '로그인하지 않으면 아사나 문의가 보이지 않는다');

-- (3) 영업 계정과 엔지니어 계정 (명단에 있을 때만. 없으면 통과로 둔다)
select set_config('t.sales', coalesce((select id::text from public.profiles where role = 'sales' limit 1), ''), true);
select set_config('t.eng', coalesce((select id::text from public.profiles where role in ('engineer', 'admin') limit 1), ''), true);
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.sales'), 'role', 'authenticated')::text, true);
set local role authenticated;
select set_config('t.seen_sales', (select count(*)::text from public.asana_tasks), true);
reset role;
select set_config('request.jwt.claims', json_build_object('sub', current_setting('t.eng'), 'role', 'authenticated')::text, true);
set local role authenticated;
select set_config('t.seen_eng', (select count(*)::text from public.asana_tasks where task_id like '999999%'), true);
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.ok(current_setting('t.sales') = '' or current_setting('t.seen_sales') = '0', '영업 계정에는 아사나 문의가 보이지 않는다');
select pg_temp.ok(current_setting('t.eng') = '' or current_setting('t.seen_eng') = '2', '관리자·엔지니어 계정에는 아사나 문의가 보인다');

-- ── 5. 실제 데이터 (적재돼 있을 때) ───────────────────────────────────────
select pg_temp.ok(
  not exists (select 1 from public.asana_tasks where source_doc = '아사나_이슈정리_20261214-20261220.md')
  or (select count(*) >= 8 from public.asana_tasks where first_seen = '2026-12-20' and task_id not like '999999%'),
  '실제 데이터: 12/14~12/20 정리분이 있으면 8건 이상');
select pg_temp.ok(
  not exists (select 1 from public.asana_tasks where task_id = '1221514783099329')
  or (select status = 'pending' from public.asana_tasks where task_id = '1221514783099329' and last_checked = '2026-12-20'),
  '실제 데이터: 12/20 기준 미결 작업(ClassCastException)은 미결로 들어 있다');

select format('통과 %s건', count(*)) as 결과 from t_result;

rollback;
