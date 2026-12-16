-- 통합 시험: 보안공지 표·함수(20261216000000_security_bulletins.sql, 20261216010000_security_bulletin_title_ko.sql)가 실제 DB에서 뜻대로 동작하는가
--
-- 실행 (노트북 내부 구성. Windows PowerShell 에서 저장소 폴더 기준):
--   Get-Content scripts\tests\security-db.test.sql -Raw -Encoding utf8 | wsl -d Ubuntu-24.04 -u root -- docker exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1
--   (WSL Ubuntu 안에서는: docker exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1 < scripts/tests/security-db.test.sql)
-- 실행 계정: postgres. 권한 시험은 안에서 역할(authenticated)과 로그인 사용자(jwt)를 바꿔 가며 한다.
-- 안전: 한 트랜잭션이고 맨 끝에서 rollback. 시험용 공지(9999901~)·고객사(ZZ시험…)·계정(zz-test-…)만 만들고 모두 되돌린다.
-- 결과: 시험마다 "통과: …". 틀리면 "실패: …" 로 멈춘다. 마지막 줄 "통과 N건".

begin;

create temp table t_result (name text) on commit drop;
grant all on t_result to authenticated;
create function pg_temp.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception '실패: %', name; end if;
  insert into t_result values (name);
  raise notice '통과: %', name;
end $$;

-- 시험용 계정 (auth.users 에 넣으면 트리거가 profiles 를 만든다) — 엔지니어 1, 영업 1
insert into auth.users (id, email, raw_app_meta_data, raw_user_meta_data)
values ('00000000-0000-0000-0000-00000000e001', 'zz-test-eng@unipoint.co.kr', '{"role":"engineer"}', '{"name":"시험엔지니어"}'),
       ('00000000-0000-0000-0000-00000000e002', 'zz-test-sales@unipoint.co.kr', '{"role":"sales"}', '{"name":"시험영업"}');
-- 시험용 고객사
insert into public.customers (id, name, products) values
  ('00000000-0000-0000-0000-0000000c0001', 'ZZ시험고객A', '{WAS}'),
  ('00000000-0000-0000-0000-0000000c0002', 'ZZ시험고객B', '{WAS}');

-- ── 1. 공지 적재 함수 ─────────────────────────────────────────────────────
select pg_temp.ok(
  (select inserted from public.load_security_bulletin('{"doc_no":"9999901","url":"https://www.ibm.com/support/pages/node/9999901",
     "title":"Security Bulletin: 시험","published_on":"2026-12-15","products":["Liberty"],"max_cvss":"7.7",
     "cves":[{"id":"CVE-2099-1"}],"cve_ids":["CVE-2099-1"],"features":["restConnector-2.0"],"apars":["DT000001"],
     "affected":[{"product":"Liberty","label":"17.0.0.3 - 26.0.0.11","from":"17.0.0.3","to":"26.0.0.11","prefix":null}]}')),
  '처음 적재하면 새로 넣었다고 알려 준다');

select pg_temp.ok(
  (select (published_on, max_cvss, features, cve_ids, kind) = (date '2026-12-15', 7.7::numeric, array['restConnector-2.0'], array['CVE-2099-1'], 'security')
   from public.security_bulletins where doc_no = '9999901'),
  '날짜·점수·피처·CVE·종류(기본 security)가 들어간다');

update public.security_bulletins set analyst_note = '사람 메모' where doc_no = '9999901';
select pg_temp.ok(
  (select not inserted from public.load_security_bulletin('{"doc_no":"9999901","url":"u","title":"Security Bulletin: 시험 (개정)","max_cvss":"8.1"}')),
  '같은 문서 번호를 다시 넣으면 덮어쓴다 (새로 넣음 아님)');
select pg_temp.ok(
  (select (title, max_cvss, analyst_note) = ('Security Bulletin: 시험 (개정)', 8.1::numeric, '사람 메모')
   from public.security_bulletins where doc_no = '9999901'),
  '덮어써도 사람이 적은 분석 메모는 남는다');
select pg_temp.ok((select count(*) = 1 from public.security_bulletins where doc_no = '9999901'), '다시 넣어도 중복되지 않는다');

do $$
begin
  begin
    perform public.load_security_bulletin('{"doc_no":"abc","title":"x","url":"u"}');
  exception when others then
    perform pg_temp.ok(sqlerrm like '%숫자가 아닙니다%', '문서 번호가 숫자가 아니면 이유와 함께 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 문서 번호';
end $$;

do $$
begin
  begin
    perform public.load_security_bulletin('{"doc_no":"9999902","title":"  ","url":"u"}');
  exception when others then
    perform pg_temp.ok(sqlerrm like '%제목이 비어%' and not exists (select 1 from public.security_bulletins where doc_no = '9999902'),
                       '제목이 비면(공지 모양이 바뀐 경우) 거부하고 아무것도 남기지 않는다');
    return;
  end;
  raise exception '실패(거부되지 않음): 빈 제목';
end $$;

-- ── 2. 판정용 서버 값 제한 ────────────────────────────────────────────────
do $$
begin
  begin
    insert into public.security_servers (customer_id, server_name, product, version)
    values ('00000000-0000-0000-0000-0000000c0001', 'x', 'Liberty', '26.0.0.10-beta');
  exception when check_violation then
    perform pg_temp.ok(true, '버전 모양이 틀리면(26.0.0.10-beta) 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 버전 모양';
end $$;

do $$
begin
  begin
    insert into public.security_servers (customer_id, server_name, product) values ('00000000-0000-0000-0000-0000000c0001', 'x', 'JBoss');
  exception when check_violation then
    perform pg_temp.ok(true, '목록에 없는 제품(JBoss)은 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 제품';
end $$;

insert into public.security_servers (id, customer_id, server_name, product, version) values
  ('00000000-0000-0000-0000-00000000a001', '00000000-0000-0000-0000-0000000c0001', 'zzwas1', 'Liberty', '26.0.0.10'),
  ('00000000-0000-0000-0000-00000000a002', '00000000-0000-0000-0000-0000000c0001', 'zzwas2', 'Liberty', '26.0.0.10');

do $$
begin
  begin
    insert into public.security_servers (customer_id, server_name, product) values ('00000000-0000-0000-0000-0000000c0001', 'zzwas1', 'Liberty');
  exception when unique_violation then
    perform pg_temp.ok(true, '같은 고객사에 같은 이름·제품의 서버는 하나만');
    return;
  end;
  raise exception '실패(거부되지 않음): 중복 서버';
end $$;

-- ── 3. 판정 반영 함수 ─────────────────────────────────────────────────────
create temp table t_ids as select id from public.security_bulletins where doc_no = '9999901';
grant select on t_ids to authenticated;

-- 자동 판정 3줄: 서버 2대(미확인) + 고객사 B 전체(미확인, 서버 미등록)
select pg_temp.ok(
  (select (inserted, updated, deleted, kept_manual) = (3, 0, 0, 0) from public.sync_security_verdicts(
     array(select id from t_ids),
     (select jsonb_agg(x) from (
        select jsonb_build_object('bulletin_id', (select id from t_ids), 'customer_id', '00000000-0000-0000-0000-0000000c0001',
               'server_id', '00000000-0000-0000-0000-00000000a001', 'status', 'unknown', 'reason', 'r1') x
        union all select jsonb_build_object('bulletin_id', (select id from t_ids), 'customer_id', '00000000-0000-0000-0000-0000000c0001',
               'server_id', '00000000-0000-0000-0000-00000000a002', 'status', 'unknown', 'reason', 'r2')
        union all select jsonb_build_object('bulletin_id', (select id from t_ids), 'customer_id', '00000000-0000-0000-0000-0000000c0002',
               'server_id', null, 'status', 'unknown', 'reason', '서버 미등록')) s))),
  '처음 반영: 3줄 새로 (서버 단위 2 + 고객사 전체 1)');

-- 같은 고객사 전체(서버 null) 판정이 두 줄 생기지 않는다 (nulls not distinct)
do $$
begin
  begin
    insert into public.security_verdicts (bulletin_id, customer_id, server_id, status)
    values ((select id from t_ids), '00000000-0000-0000-0000-0000000c0002', null, 'unknown');
  exception when unique_violation then
    perform pg_temp.ok(true, '고객사 전체 판정(서버 없음)도 한 자리에 하나만');
    return;
  end;
  raise exception '실패(거부되지 않음): 고객사 전체 판정 중복';
end $$;

-- 사람이 zzwas1 을 "해당 없음"으로 고침
update public.security_verdicts set status = 'not_affected', reason = '사람 확인', source = 'manual'
 where server_id = '00000000-0000-0000-0000-00000000a001';
-- zzwas2 의 조치 상태를 사람이 적어 둠 (출처는 자동 그대로)
update public.security_verdicts set action_status = '조치 예정' where server_id = '00000000-0000-0000-0000-00000000a002';

-- 다시 반영: zzwas1 은 자동이 "해당"이라 해도 사람 판정 유지, zzwas2 는 해당으로 바뀜, 고객사 B 는 이번 결과에 없어 지움
select pg_temp.ok(
  (select (inserted, updated, deleted, kept_manual) = (0, 1, 1, 1) from public.sync_security_verdicts(
     array(select id from t_ids),
     (select jsonb_agg(x) from (
        select jsonb_build_object('bulletin_id', (select id from t_ids), 'customer_id', '00000000-0000-0000-0000-0000000c0001',
               'server_id', '00000000-0000-0000-0000-00000000a001', 'status', 'affected', 'reason', 'auto') x
        union all select jsonb_build_object('bulletin_id', (select id from t_ids), 'customer_id', '00000000-0000-0000-0000-0000000c0001',
               'server_id', '00000000-0000-0000-0000-00000000a002', 'status', 'affected', 'reason', 'auto')) s))),
  '다시 반영: 바뀜 1 · 지움 1 · 사람 판정 유지 1');
select pg_temp.ok(
  (select (status, reason, source) = ('not_affected', '사람 확인', 'manual') from public.security_verdicts where server_id = '00000000-0000-0000-0000-00000000a001'),
  '사람 판정은 자동 판정이 덮어쓰지 않는다');
select pg_temp.ok(
  (select (status, action_status) = ('affected', '조치 예정') from public.security_verdicts where server_id = '00000000-0000-0000-0000-00000000a002'),
  '자동 판정이 바뀌어도 사람이 적은 조치 상태는 남는다');
select pg_temp.ok(
  not exists (select 1 from public.security_verdicts where customer_id = '00000000-0000-0000-0000-0000000c0002'),
  '이번 결과에 없는 예전 자동 판정은 지운다');

-- 고객사 범위: A 만 다시 판정하면서 빈 결과를 넘겨도 B 의 판정은 건드리지 않는다
insert into public.security_verdicts (bulletin_id, customer_id, status, reason)
values ((select id from t_ids), '00000000-0000-0000-0000-0000000c0002', 'unknown', 'B');
select pg_temp.ok(
  (select deleted = 1 from public.sync_security_verdicts(array(select id from t_ids), '[]', '00000000-0000-0000-0000-0000000c0001')),
  '고객사 범위를 주면 그 고객사의 자동 판정만 지운다 (zzwas2 1줄, 사람 판정은 그대로)');
select pg_temp.ok(
  exists (select 1 from public.security_verdicts where customer_id = '00000000-0000-0000-0000-0000000c0002')
  and exists (select 1 from public.security_verdicts where server_id = '00000000-0000-0000-0000-00000000a001'),
  '다른 고객사(B)의 판정과 A 의 사람 판정은 남는다');

do $$
begin
  begin
    perform public.sync_security_verdicts(array(select id from t_ids),
      jsonb_build_array(jsonb_build_object('bulletin_id', (select id from t_ids), 'customer_id', '00000000-0000-0000-0000-0000000c0001',
        'server_id', '00000000-0000-0000-0000-00000000a002', 'status', 'maybe')));
  exception when others then
    perform pg_temp.ok(sqlerrm like '%판정 값이 틀립니다%', '틀린 판정 값은 이유와 함께 거부한다');
    return;
  end;
  raise exception '실패(거부되지 않음): 판정 값';
end $$;

-- 서버를 지우면 그 서버의 판정도 지워진다 (cascade)
delete from public.security_servers where id = '00000000-0000-0000-0000-00000000a001';
select pg_temp.ok(
  not exists (select 1 from public.security_verdicts where server_id = '00000000-0000-0000-0000-00000000a001'),
  '서버를 지우면 그 서버의 판정(사람 판정 포함)도 지워진다');

-- ── 4. 권한 ───────────────────────────────────────────────────────────────
-- 역할을 바꾼 뒤에는 결과를 세션 변수에 담아 두고, 돌아와서 확인한다.
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e001","role":"authenticated"}', true);
select set_config('t.eng_seen', (select count(*)::text from public.security_bulletins where doc_no = '9999901'), true);
do $$
begin
  update public.security_bulletins set analyst_note = '엔지니어 메모' where doc_no = '9999901';
  perform set_config('t.note', 'allowed', true);
  begin
    update public.security_bulletins set title = '바꿈' where doc_no = '9999901';
    perform set_config('t.title', 'allowed', true);
  exception when insufficient_privilege then
    perform set_config('t.title', 'denied', true);
  end;
  begin
    perform public.load_security_bulletin('{"doc_no":"9999903","title":"x","url":"u"}');
    perform set_config('t.load', 'allowed', true);
  exception when insufficient_privilege then
    perform set_config('t.load', 'denied', true);
  end;
  -- 엔지니어는 판정용 서버를 넣고 판정 반영 함수를 부를 수 있다 (화면의 서버 저장)
  insert into public.security_servers (customer_id, server_name, product, version)
  values ('00000000-0000-0000-0000-0000000c0002', 'zzeng', 'tWAS', '9.0.5.18');
  perform public.sync_security_verdicts((select array_agg(id) from public.security_bulletins where doc_no = '9999901'), '[]',
                                        '00000000-0000-0000-0000-0000000c0002');
  perform set_config('t.eng_write', 'allowed', true);
end $$;
reset role;
select pg_temp.ok(current_setting('t.eng_seen') = '1', '엔지니어는 공지를 본다');
select pg_temp.ok(current_setting('t.note') = 'allowed'
                  and (select analyst_note = '엔지니어 메모' from public.security_bulletins where doc_no = '9999901'),
                  '엔지니어는 분석 메모를 고칠 수 있다');
select pg_temp.ok(current_setting('t.title') = 'denied', '엔지니어도 원문에서 뽑은 칸(제목 등)은 고칠 수 없다');
select pg_temp.ok(current_setting('t.load') = 'denied', '로그인 계정은 공지 적재 함수를 부를 수 없다 (service_role 만)');
select pg_temp.ok(current_setting('t.eng_write', true) = 'allowed', '엔지니어는 판정용 서버를 넣고 다시 판정할 수 있다');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e002","role":"authenticated"}', true);
select set_config('t.sales_b', (select count(*)::text from public.security_bulletins), true);
select set_config('t.sales_v', (select count(*)::text from public.security_verdicts), true);
select set_config('t.sales_s', (select count(*)::text from public.security_servers), true);
do $$
begin
  insert into public.security_servers (customer_id, server_name, product) values ('00000000-0000-0000-0000-0000000c0002', 'zzsales', 'IHS');
  perform set_config('t.sales_ins', 'allowed', true);
exception when insufficient_privilege then
  perform set_config('t.sales_ins', 'denied', true);
end $$;
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.ok(current_setting('t.sales_b') = '0' and current_setting('t.sales_v') = '0' and current_setting('t.sales_s') = '0',
                  '영업 계정에는 공지·판정·서버가 보이지 않는다');
select pg_temp.ok(current_setting('t.sales_ins') = 'denied', '영업 계정은 판정용 서버를 넣을 수 없다');

set local role anon;
select set_config('t.anon', (select count(*)::text from public.security_bulletins), true);
reset role;
select pg_temp.ok(current_setting('t.anon') = '0', '로그인하지 않은 접속에는 아무것도 보이지 않는다');

-- ── 4-2. 한글 제목 (title_ko, 2026-12-16 추가) ─────────────────────────────
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e001","role":"authenticated"}', true);
do $$
begin
  update public.security_bulletins set title_ko = '시험 한글 제목' where doc_no = '9999901';
  perform set_config('t.title_ko', 'allowed', true);
exception when insufficient_privilege then
  perform set_config('t.title_ko', 'denied', true);
end $$;
reset role;
select pg_temp.ok(current_setting('t.title_ko') = 'allowed'
                  and (select title_ko = '시험 한글 제목' from public.security_bulletins where doc_no = '9999901'),
                  '엔지니어는 한글 제목을 고칠 수 있다');

select public.load_security_bulletin('{"doc_no":"9999901","url":"u","title":"Security Bulletin: 시험 (재개정)"}');
select pg_temp.ok((select (title, title_ko) = ('Security Bulletin: 시험 (재개정)', '시험 한글 제목') from public.security_bulletins where doc_no = '9999901'),
                  '공지를 다시 적재해도 사람이 고친 한글 제목은 남는다');

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000e002","role":"authenticated"}', true);
update public.security_bulletins set title_ko = '영업이 바꿈' where doc_no = '9999901'; -- RLS 로 보이지 않아 0행
reset role;
select set_config('request.jwt.claims', '', true);
select pg_temp.ok((select title_ko = '시험 한글 제목' from public.security_bulletins where doc_no = '9999901'),
                  '영업 계정은 한글 제목을 바꿀 수 없다');

do $$
begin
  begin
    update public.security_bulletins set title_ko = '   ' where doc_no = '9999901';
  exception when check_violation then
    perform pg_temp.ok(true, '한글 제목에 공백만 넣으면 거부한다 (비우려면 null)');
    return;
  end;
  perform pg_temp.ok(false, '한글 제목에 공백만 넣으면 거부한다 (비우려면 null)');
end $$;
update public.security_bulletins set title_ko = null where doc_no = '9999901';
select pg_temp.ok((select title_ko is null from public.security_bulletins where doc_no = '9999901'), '한글 제목을 비우면(null) 자동 제목으로 돌아간다');

-- ── 5. 실제 데이터 (노트북 랩에 시드가 들어가 있을 때) ────────────────────
select pg_temp.ok(
  (select count(*) = 0 or count(*) >= 6 from public.security_bulletins where doc_no in ('7300691','7300800','7300776','7300764','7300780','7300748')),
  '시드 공지: 없거나, 있으면 6건');
select pg_temp.ok(
  not exists (select 1 from public.security_bulletins where doc_no = '7300691')
  or (select count(*) = 5 from public.security_verdicts v join public.security_bulletins b on b.id = v.bulletin_id
       join public.customers c on c.id = v.customer_id
      where b.doc_no = '7300691' and c.name = '국회도서관' and v.status = 'affected'),
  '시드: 국회도서관 7300691 은 서버 5대 모두 해당');
select pg_temp.ok(
  not exists (select 1 from public.security_bulletins where doc_no = '7300780')
  or not exists (select 1 from public.security_verdicts v join public.security_bulletins b on b.id = v.bulletin_id
                  join public.customers c on c.id = v.customer_id
                 where b.doc_no = '7300780' and c.name = '국회도서관' and v.status <> 'not_affected'),
  '시드: 국회도서관 7300780(tWAS 전용)은 모두 해당 없음');

select format('통과 %s건', count(*)) as 결과 from t_result;

rollback;
