-- 통합 시험: 지식베이스 분류 개편 마이그레이션(20261129000000_kb_taxonomy.sql)이 실제 DB에서 뜻대로 동작하는가
--
-- 실행 (노트북 내부 구성, WSL Ubuntu 에서 저장소 폴더 기준):
--   docker exec -i supabase-db psql -U postgres -v ON_ERROR_STOP=1 < scripts/tests/kb-db.test.sql
-- 실행 계정: postgres (RLS 시험은 안에서 역할을 바꿔 가며 한다)
-- 전제: 마이그레이션이 적용돼 있어야 한다 (bash deploy/taems.sh migrate).
--
-- 안전: 전체가 한 트랜잭션이고 맨 끝에서 rollback 한다. 시험용으로 넣은 글은 남지 않고 기존 글도 바뀌지 않는다.
-- 결과: 각 시험이 "통과: …" 를 한 줄씩 찍는다. 하나라도 틀리면 "실패: …" 오류로 그 자리에서 멈춘다.
--       마지막 줄에 "통과 N건" 이 나오면 전부 통과한 것이다.

begin;

-- 통과 건수를 세어 두는 임시 표 (트랜잭션이 끝나면 사라진다)
create temp table t_result (name text) on commit drop;

-- 시험 도우미: 조건이 참이면 통과로 적고, 거짓이면 오류를 내 멈춘다.
create function pg_temp.ok(cond boolean, name text) returns void language plpgsql as $$
begin
  if cond is not true then raise exception '실패: %', name; end if;
  insert into t_result values (name);
  raise notice '통과: %', name;
end $$;

-- 시험 도우미: 주어진 SQL 이 check 조건 위반으로 거부되면 통과. 받아들여지면 실패.
create function pg_temp.rejected(sql text, name text) returns void language plpgsql as $$
begin
  begin
    execute sql;
  exception when check_violation then
    perform pg_temp.ok(true, name);
    return;
  end;
  raise exception '실패(거부되지 않음): %', name;
end $$;

-- ── 1. 값 제한 ────────────────────────────────────────────────────────────
select pg_temp.ok(
  not exists (select 1 from public.kb_articles where category in ('WAS', 'APM')),
  '예전 분류(WAS·APM)로 남은 글이 없다');

select pg_temp.rejected(
  $$insert into public.kb_articles (title, category) values ('t', 'WAS')$$,
  '예전 분류 이름 WAS 는 저장을 거부한다');
select pg_temp.rejected(
  $$insert into public.kb_articles (title, category, topic) values ('t', 'Liberty', '없는주제')$$,
  '목록에 없는 주제는 저장을 거부한다');
select pg_temp.rejected(
  $$insert into public.kb_articles (title, kind) values ('t', 'memo')$$,
  '목록에 없는 종류는 저장을 거부한다');
select pg_temp.rejected(
  $$insert into public.kb_articles (title, kind, learn_order) values ('t', 'basic', 0)$$,
  '읽는 순서 0 은 거부한다 (1~999)');
select pg_temp.rejected(
  $$insert into public.kb_articles (title, kind, learn_order) values ('t', 'basic', 1000)$$,
  '읽는 순서 1000 은 거부한다 (1~999)');

-- ── 2. 새 값으로 저장, 기본값, 검색 ───────────────────────────────────────
insert into public.kb_articles (title, kind, status, category, topic, learn_order, content)
values ('ZZ시험 기본기 둘째', 'basic', 'published', 'Liberty', '개념', 2, '## 본문'),
       ('ZZ시험 기본기 첫째', 'basic', 'published', 'Liberty', '개념', 1, '## 본문'),
       ('ZZ시험 순서없는 기본기', 'basic', 'published', 'Liberty', '개념', null, '## 본문'),
       ('ZZ시험 튜닝 사례', 'case', 'draft', 'JENNIFER', '성능·튜닝', null, null);
insert into public.kb_articles (title) values ('ZZ시험 기본값');

select pg_temp.ok(
  (select (kind, status, category, topic) = ('case', 'draft', '기타', '기타') from public.kb_articles where title = 'ZZ시험 기본값'),
  '아무것도 안 주면 사례·초안·분류 기타·주제 기타로 들어간다');

select pg_temp.ok(
  (select search_text like '%성능·튜닝%' and search_text like '%jennifer%' from public.kb_articles where title = 'ZZ시험 튜닝 사례'),
  '검색용 문자열에 주제와 분류가 들어간다');

select pg_temp.ok(
  exists (select 1 from public.search_kb('zz시험 성능·튜닝') s join public.kb_articles a on a.id = s.id where a.title = 'ZZ시험 튜닝 사례'),
  '주제 이름으로 검색하면 그 글이 나온다');

-- 화면(searchKb)이 기본기를 정렬하는 것과 같은 순서: 읽는 순서 오름차순, 순서 없는 글은 맨 뒤
select pg_temp.ok(
  (select array_agg(title order by learn_order asc nulls last, title)
   from public.kb_articles where title like 'ZZ시험%기본기%')
  = array['ZZ시험 기본기 첫째', 'ZZ시험 기본기 둘째', 'ZZ시험 순서없는 기본기'],
  '기본기는 읽는 순서대로, 순서 없는 글은 맨 뒤에 나온다');

-- ── 3. 분류별 건수 함수 ───────────────────────────────────────────────────
select pg_temp.ok(
  (select sum(n) from public.kb_facets()) = (select count(*) from public.kb_articles),
  'kb_facets 의 건수 합이 전체 글 수와 같다');

select pg_temp.ok(
  (select n from public.kb_facets() where category = 'Liberty' and topic = '개념' and kind = 'basic' and status = 'published')
  = (select count(*) from public.kb_articles where category = 'Liberty' and topic = '개념' and kind = 'basic' and status = 'published'),
  'kb_facets 의 Liberty·개념·기본기·게시 건수가 실제와 같다');

-- ── 4. 권한 (RLS) ─────────────────────────────────────────────────────────
-- 로그인하지 않은 사람(anon)과, 로그인은 했지만 직원으로 등록되지 않은 사람에게는 글도 건수도 보이면 안 된다.
-- 역할을 바꾼 상태에서는 시험 도우미(임시 표·함수)를 쓸 권한이 없다.
-- 그래서 그 역할로 본 값을 세션 변수(t.seen)에 담아 두고, 원래 역할로 돌아와서 맞는지 본다.
set local role anon;
select set_config('t.seen', (select coalesce(sum(n), 0) from public.kb_facets())::text, true);
reset role;
select pg_temp.ok(current_setting('t.seen') = '0', '로그인하지 않으면 kb_facets 건수가 0 이다');

-- 프로필이 없는 임의의 사용자 번호로 로그인한 것처럼 꾸민다
set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000001","role":"authenticated"}', true);
select set_config('t.seen',
  (select coalesce(sum(n), 0) from public.kb_facets())::text || '/' || (select count(*) from public.kb_articles)::text, true);
reset role;
select pg_temp.ok(current_setting('t.seen') = '0/0', '직원이 아닌 계정에는 글과 건수가 보이지 않는다');

-- ── 5. 기존 글의 수정 시각을 건드리지 않았는가 ────────────────────────────
-- 마이그레이션이 검색용 문자열을 다시 만들 때 수정 시각(updated_at)까지 "지금"으로 바꾸면 최근 문서 순서가 뒤섞인다.
-- 시험용 글(ZZ시험)을 뺀 기존 글이 모두 같은 시각이면 그런 일이 일어난 것이다. (글이 2건 미만이면 판단할 수 없어 통과로 둔다)
select pg_temp.ok(
  (select count(*) < 2 or count(distinct updated_at) > 1 from public.kb_articles where title not like 'ZZ시험%'),
  '기존 글의 수정 시각이 한꺼번에 바뀌지 않았다');

select format('통과 %s건', count(*)) as 결과 from t_result;

rollback;
