-- 지식베이스 분류 개편 (2026-11-29)
--
-- 무엇을 바꾸나
--   1. 분류(category)를 "제품" 기준으로 다시 나눈다.
--        이전: WAS, APM, OS, DB, 네트워크, 보안, 기타
--        이후: WebSphere, Liberty, IHS, JENNIFER, OS, DB, 네트워크, 보안, 기타
--      (WAS 한 칸에 WebSphere·Liberty·IHS 글이 모두 몰려 찾기 어려웠다)
--   2. 주제(topic) 칸을 새로 만든다: 설치·구성, 장애 해결, 성능·튜닝, 인증서·보안, 운영·점검, 이전·패치, 개념, 기타
--      → 화면 왼쪽에서 "제품 → 주제" 두 단계로 눌러서 찾아본다.
--   3. 종류(kind)에 '기본기'(basic)를 추가하고, 읽는 순서(learn_order)를 둔다.
--      → 신입 엔지니어가 제품별로 1번부터 차례로 읽는 "학습 순서" 화면에 쓴다.
--   4. 왼쪽 분류 목록의 건수를 한 번에 세는 함수 kb_facets() 를 만든다.
--
-- 값 목록은 src/lib/kb-fields.ts (화면) 와 scripts/import/worklog.py (가져오기) 에도 있다. 셋을 같이 고친다.
-- 되돌리기: 맨 아래 주석 참고.

-- ── 0. 기존 글의 수정 시각을 지킨다 ───────────────────────────────────────
-- 글을 update 하면 트리거(kb_articles_search)가 수정 시각(updated_at)을 "지금"으로 바꾼다.
-- 아래에서 분류·주제를 옮기느라 모든 글을 update 하므로, 그대로 두면 모든 글이 방금 수정한 것처럼 되어
-- "최근 수정 순" 목록이 뒤섞인다. 그래서 옮기는 동안 트리거를 꺼 두고, 맨 끝에서 다시 켠다.
-- (통합 시험 scripts/tests/kb-db.test.sql 이 이 문제를 잡아 2026-11-29 에 고쳤다)
alter table public.kb_articles disable trigger kb_articles_search;

-- ── 1. 분류: 예전 조건을 먼저 없애야 새 값을 넣을 수 있다 ─────────────────
alter table public.kb_articles drop constraint kb_articles_category_check;

-- WAS 글은 제품·제목·태그에 적힌 낱말로 나눈다. 순서에 뜻이 있다:
-- Liberty 글에도 "IHS", "WAS" 라는 말이 흔히 나오므로 Liberty 를 먼저 보고, 아무 낱말도 없으면 WebSphere 로 둔다.
-- (틀리게 나뉜 글은 화면의 수정에서 분류만 바꾸면 된다)
update public.kb_articles a
set category = case
  when h.hay ~ '(liberty|리버티|uniops)' then 'Liberty'
  when h.hay ~ '(ihs|http server|plugin-cfg|플러그인|웹서버)' then 'IHS'
  else 'WebSphere'
end
from (
  select id, lower(concat_ws(' ', product, title, array_to_string(tags, ' '))) as hay
  from public.kb_articles
) h
where h.id = a.id and a.category = 'WAS';

-- APM 은 지금 지원하는 제품이 제니퍼 하나라 그대로 옮긴다.
update public.kb_articles set category = 'JENNIFER' where category = 'APM';

alter table public.kb_articles
  add constraint kb_articles_category_check
  check (category in ('WebSphere', 'Liberty', 'IHS', 'JENNIFER', 'OS', 'DB', '네트워크', '보안', '기타'));

-- ── 2. 주제 ───────────────────────────────────────────────────────────────
alter table public.kb_articles
  add column topic text not null default '기타'
  check (topic in ('설치·구성', '장애 해결', '성능·튜닝', '인증서·보안', '운영·점검', '이전·패치', '개념', '기타'));

-- 이미 있는 글의 주제를 제목·태그의 낱말로 짐작해 넣는다. 위에서부터 처음 걸리는 것을 쓴다.
-- 아무 낱말도 없으면 사례는 '장애 해결'(사례의 대부분이 장애 대응이라서), 나머지는 '기타'.
update public.kb_articles a
set topic = case
  when h.hay ~ '(인증서|certificate|ssl|tls|keystore|kdb|취약점|보안)' then '인증서·보안'
  when h.hay ~ '(마이그레이션|이전|전환|업그레이드|패치|fix ?pack|픽스팩)' then '이전·패치'
  when h.hay ~ '(성능|튜닝|oom|outofmemory|heap|힙|gc|메모리|지연|느림|hang|스레드)' then '성능·튜닝'
  when h.hay ~ '(설치|구성|설정|install|이중화|클러스터|세션)' then '설치·구성'
  when h.hay ~ '(점검|운영|기동|중지|재기동|로그|백업|모니터링|스크립트)' then '운영·점검'
  when h.hay ~ '(개념|구조|아키텍처|이해|기본)' then '개념'
  when a.kind = 'case' then '장애 해결'
  else '기타'
end
from (
  -- "에이전트" 안의 "이전" 이 '이전·패치'로 잘못 걸리지 않게, 낱말을 찾기 전에 영문으로 바꿔 둔다
  select id, replace(lower(concat_ws(' ', title, array_to_string(tags, ' '))), '에이전트', 'agent') as hay
  from public.kb_articles
) h
where h.id = a.id;

-- ── 3. 종류에 '기본기' 추가, 읽는 순서 ────────────────────────────────────
alter table public.kb_articles drop constraint kb_articles_kind_check;
alter table public.kb_articles
  add constraint kb_articles_kind_check check (kind in ('case', 'guide', 'basic'));

-- 기본기 글을 제품 안에서 읽는 순서 (1, 2, 3 …). 비워 두면 순서 없는 글로 맨 뒤에 나온다.
alter table public.kb_articles
  add column learn_order integer check (learn_order is null or learn_order between 1 and 999);

-- 왼쪽 분류 목록에서 "제품 → 주제"로 걸러 최근 순으로 볼 때 쓰는 색인
create index kb_articles_taxonomy_idx on public.kb_articles (category, topic, updated_at desc);

-- ── 검색용 문자열에 주제를 넣는다 ("튜닝", "인증서" 로 검색했을 때 주제로도 걸리게) ──
create or replace function public.kb_set_search_text()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.search_text := lower(concat_ws(' ',
    new.title, new.category, new.topic, new.product, new.symptom, new.cause, new.solution,
    new.content, new.environment, array_to_string(new.tags, ' ')));
  new.updated_at := now();
  return new;
end;
$$;

-- 이미 있는 글의 검색용 문자열을 새 규칙으로 다시 만든다.
-- 트리거가 꺼져 있으므로(0번) 트리거가 하던 계산을 여기서 직접 한다. 수정 시각은 건드리지 않는다.
update public.kb_articles
set search_text = lower(concat_ws(' ',
  title, category, topic, product, symptom, cause, solution, content, environment, array_to_string(tags, ' ')));

-- 0번에서 끈 트리거를 다시 켠다. 이 줄이 빠지면 이후 저장하는 글이 검색되지 않는다.
alter table public.kb_articles enable trigger kb_articles_search;

-- ── 4. 분류별 건수 ────────────────────────────────────────────────────────
-- 화면 왼쪽의 "WebSphere 31", "└ 장애 해결 12" 같은 숫자를 한 번의 호출로 얻는다.
-- 글을 전부 읽어 화면에서 세면 글이 1,000건을 넘을 때 잘리므로(API 기본 한도) DB에서 센다.
-- security invoker(기본값)라 RLS가 그대로 적용된다: 볼 수 없는 사람에게는 0건으로 나온다.
create or replace function public.kb_facets()
returns table (category text, topic text, kind text, status text, n integer)
language sql
stable
set search_path = ''
as $$
  select a.category, a.topic, a.kind, a.status, count(*)::int
  from public.kb_articles a
  group by a.category, a.topic, a.kind, a.status
$$;

-- ── 되돌리기 (필요할 때 손으로 실행) ──────────────────────────────────────
--   drop function public.kb_facets();
--   drop index public.kb_articles_taxonomy_idx;
--   alter table public.kb_articles drop column learn_order, drop column topic;
--   update public.kb_articles set kind = 'guide' where kind = 'basic';
--   alter table public.kb_articles drop constraint kb_articles_kind_check,
--     add constraint kb_articles_kind_check check (kind in ('case', 'guide'));
--   alter table public.kb_articles drop constraint kb_articles_category_check;
--   update public.kb_articles set category = 'WAS' where category in ('WebSphere', 'Liberty', 'IHS');
--   update public.kb_articles set category = 'APM' where category = 'JENNIFER';
--   alter table public.kb_articles add constraint kb_articles_category_check
--     check (category in ('WAS', 'APM', 'OS', 'DB', '네트워크', '보안', '기타'));
--   그리고 kb_set_search_text() 를 20261015070000_knowledge_base.sql 의 내용으로 되돌린다.
