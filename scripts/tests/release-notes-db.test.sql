-- 통합 시험: 릴리즈 노트 표·적재 함수(20261130000000_release_notes.sql)가 실제 DB에서 뜻대로 동작하는가
--
-- 실행 (노트북 내부 구성, WSL Ubuntu 에서 저장소 폴더 기준):
--   docker exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1 < scripts/tests/release-notes-db.test.sql
-- 실행 계정: postgres. 권한 시험은 안에서 역할을 바꿔 가며 한다.
-- 전제: 마이그레이션 적용. 실제 데이터가 적재돼 있으면 "실제 데이터" 시험(6절)도 확인한다(없으면 그 절은 통과로 둔다).
-- 안전: 한 트랜잭션이고 맨 끝에서 rollback. 시험용 제조사('ZZTEST')로만 넣으므로 실제 데이터와 섞이지 않는다.
-- 결과: 시험마다 "통과: …". 틀리면 "실패: …" 로 멈춘다. 마지막 줄 "통과 N건".

begin;

create temp table t_result (name text) on commit drop;
create function pg_temp.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception '실패: %', name; end if;
  insert into t_result values (name);
  raise notice '통과: %', name;
end $$;

-- 시험용 원천 데이터: 버전 3개(정렬이 문자열과 숫자로 다른 9·10 포함), 하위 항목 2단계
create temp table t_src (j jsonb) on commit drop;
insert into t_src values ($json$[
  {"product":"server","product_label":"Server","version":"5.6.4.9","version_line":"5.6.4","version_sort":[5,6,4,9],
   "release_date":"2024-01-01","notices":["안내문 A"],"tags":["security"],"vuln_ids":[],"item_count":2,
   "sections":[
     {"category":"security","category_raw":"보안","notices":[],"items":[
       {"text":"취약점 조치 ZZ키워드 (J5S-1)","children":[{"text":"하위1","children":[{"text":"하위1-1","children":[]}]},{"text":"하위2","children":[]}],
        "tags":["security"],"issue_ids":["J5S-1"],"vuln_ids":["KVE-2099-0001"]}]},
     {"category":"bugfix","category_raw":"버그 픽스","notices":["분류 안내"],"items":[
       {"text":"버그 수정","children":[],"tags":[],"issue_ids":[],"vuln_ids":[]}]}]},
  {"product":"server","product_label":"Server","version":"5.6.4.10","version_line":"5.6.4","version_sort":[5,6,4,10],
   "release_date":"2024-02-01","notices":[],"tags":[],"vuln_ids":[],"item_count":1,
   "sections":[{"category":"feature","category_raw":"기능 추가","notices":[],"items":[{"text":"새 기능","children":[],"tags":["upgrade_impact"],"issue_ids":[],"vuln_ids":[]}]}]},
  {"product":"agent_java","product_label":"Agent Java","version":"5.6.4.1","version_line":"5.6.4","version_sort":[5,6,4,1],
   "release_date":null,"sections":[{"category":"improvement","items":[{"text":"에이전트 개선"}]}]}
]$json$);

-- ── 1. 처음 적재 ──────────────────────────────────────────────────────────
select pg_temp.ok(
  (select (inserted, updated, items) = (3, 0, 4) from public.load_release_notes('ZZTEST', (select j from t_src))),
  '처음 적재: 새 버전 3, 덮어쓴 버전 0, 항목 4');

select pg_temp.ok(
  (select (release_date, notices, version_line) = (date '2024-01-01', array['안내문 A'], '5.6.4')
   from public.release_notes where vendor = 'ZZTEST' and version = '5.6.4.9'),
  '버전의 날짜·안내문·계열이 들어간다');

select pg_temp.ok(
  (select (release_date is null and item_count = 0 and notices = '{}' and product_label = 'Agent Java')
   from public.release_notes where vendor = 'ZZTEST' and version = '5.6.4.1'),
  '빠진 칸(날짜·안내문·건수)은 비어 있는 값으로 들어간다');

select pg_temp.ok(
  (select array_agg(category order by seq) = array['security', 'bugfix']
   from public.release_note_items i join public.release_notes r on r.id = i.release_id
   where r.vendor = 'ZZTEST' and r.version = '5.6.4.9'),
  '항목이 원문 순서(seq)대로 들어간다');

select pg_temp.ok(
  (select sub_text = '하위1 / 하위1-1 / 하위2' from public.release_note_items where text like '취약점 조치 ZZ키워드%'),
  '하위 항목을 원문 순서대로 한 줄로 잇는다 (2단계 포함)');

select pg_temp.ok(
  (select section_notices = array['분류 안내'] from public.release_note_items where text = '버그 수정'),
  '분류 안 안내문이 항목에 붙는다');

select pg_temp.ok(
  (select search_text like '%server 5.6.4.9%' and search_text like '%kve-2099-0001%' and search_text like '%j5s-1%' and search_text like '%하위1-1%'
   from public.release_note_items where text like '취약점 조치 ZZ키워드%'),
  '검색 문자열에 제품·버전·취약점·이슈 번호·하위 항목이 들어간다 (소문자)');

-- ── 2. 정렬: 문자열이 아니라 숫자로 ───────────────────────────────────────
select pg_temp.ok(
  (select array_agg(version order by version_sort) = array['5.6.4.9', '5.6.4.10']
   from public.release_notes where vendor = 'ZZTEST' and product = 'server'),
  '버전 정렬은 숫자 순 (5.6.4.9 < 5.6.4.10)');

select pg_temp.ok(
  (select array_agg(version) = array['5.6.4.10']
   from public.release_notes where vendor = 'ZZTEST' and product = 'server' and version_sort > '{5,6,4,9}'),
  '구간 조회(> 5.6.4.9)가 5.6.4.10 을 고른다');

-- ── 3. 다시 적재: 중복 없이 덮어쓰고 항목은 통째로 바뀐다 ─────────────────
update t_src set j = jsonb_set(j, '{0,sections}', '[{"category":"other","items":[{"text":"바뀐 항목"}]}]');
select pg_temp.ok(
  (select (inserted, updated, items) = (0, 3, 3) from public.load_release_notes('ZZTEST', (select j from t_src))),
  '다시 적재: 새 버전 0, 덮어쓴 버전 3, 항목 3');
select pg_temp.ok((select count(*) = 3 from public.release_notes where vendor = 'ZZTEST'), '다시 적재해도 버전이 중복되지 않는다');
select pg_temp.ok(
  (select array_agg(text) = array['바뀐 항목'] from public.release_note_items i join public.release_notes r on r.id = i.release_id
   where r.vendor = 'ZZTEST' and r.version = '5.6.4.9'),
  '다시 적재하면 그 버전의 예전 항목은 사라지고 새 항목만 남는다');

-- ── 4. 잘못된 입력: 아무것도 바뀌지 않는다 ───────────────────────────────
do $$
begin
  begin
    perform public.load_release_notes('ZZTEST', '[{"product":"server","version":"9.9.9.9","version_line":"9.9.9","version_sort":[9,9,9,9],
      "sections":[{"category":"없는분류","items":[{"text":"x"}]}]}]');
  exception when check_violation then
    perform pg_temp.ok(not exists (select 1 from public.release_notes where vendor = 'ZZTEST' and version = '9.9.9.9'),
                       '목록에 없는 분류가 있으면 거부하고, 그 버전도 남기지 않는다 (트랜잭션)');
    return;
  end;
  raise exception '실패(거부되지 않음): 없는 분류';
end $$;

do $$
begin
  begin
    perform public.load_release_notes('ZZTEST', '{"releases":[]}');
  exception when others then
    perform pg_temp.ok(sqlerrm like '%배열%', '배열이 아닌 입력은 이유와 함께 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 배열 아님';
end $$;

-- ── 5. 권한 ───────────────────────────────────────────────────────────────
-- 역할을 바꾼 상태에서는 시험 도우미를 쓸 수 없으므로 결과를 세션 변수에 담아 두고 돌아와서 확인한다.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select set_config('t.seen', (select count(*)::text from public.release_notes), true);
do $$
begin
  begin
    perform public.load_release_notes('ZZTEST', '[]');
    perform set_config('t.load', 'allowed', true);
  exception when insufficient_privilege then
    perform set_config('t.load', 'denied', true);
  end;
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.ok(current_setting('t.seen') = '0', '직원이 아닌 계정에는 릴리즈 노트가 보이지 않는다');
select pg_temp.ok(current_setting('t.load') = 'denied', '로그인한 일반 계정은 적재 함수를 부를 수 없다 (service_role 만)');

set local role anon;
select set_config('t.seen', (select count(*)::text from public.release_note_items), true);
reset role;
select pg_temp.ok(current_setting('t.seen') = '0', '로그인하지 않으면 변경 항목이 보이지 않는다');

-- ── 6. 실제 데이터 (적재돼 있을 때) ───────────────────────────────────────
select pg_temp.ok(
  (select count(*) = 0 or count(*) = 174 from public.release_notes where vendor = 'JENNIFER'),
  '실제 JENNIFER 데이터: 없거나, 있으면 버전 174개');
select pg_temp.ok(
  (select count(*) = 0 or count(*) = 690 from public.release_note_items i join public.release_notes r on r.id = i.release_id where r.vendor = 'JENNIFER'),
  '실제 JENNIFER 데이터: 없거나, 있으면 항목 690건');
select pg_temp.ok(
  not exists (select 1 from public.release_notes where vendor = 'JENNIFER')
  or exists (select 1 from public.release_note_items where 'KVE-2026-1016' = any(vuln_ids)),
  '실제 데이터: 취약점 번호(KVE-2026-1016)로 조치 항목을 찾을 수 있다');

select format('통과 %s건', count(*)) as 결과 from t_result;

rollback;
