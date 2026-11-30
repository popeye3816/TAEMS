-- 제품 릴리즈 노트 (2026-11-30) — 첫 대상: JENNIFER5 Hotfix 릴리즈 노트 (174개 버전, 변경 항목 690건)
--
-- 왜 지식베이스 글(kb_articles)이 아니라 별도 표인가
--   - 기술지원에서 묻는 것은 대부분 "버전 구간"이다: "고객이 5.6.4.20 인데 5.6.4.48 로 올리면 무엇이 바뀌나,
--     그 사이 보안 패치는 몇 건이고 업그레이드할 때 조치할 것은 무엇인가". 글로 넣으면 이 비교를 할 수 없다.
--   - 버전 174개를 글 174개로 넣으면 지식베이스 목록이 릴리즈 노트로 뒤덮인다.
--   → 버전·항목을 구조 그대로 넣고, 지식베이스 안에 "릴리즈 노트" 화면을 따로 둔다.
--     사람이 정리한 분석(보안 조치 버전 비교, 업그레이드 조치)은 지식베이스 가이드 글로 넣어 두 곳을 서로 잇는다.
--
-- 다른 제품(WebSphere·Liberty Fix Pack 등)도 같은 표에 넣을 수 있게 vendor 칸을 둔다.
-- 적재는 scripts/import/releasenotes-load.mjs 가 load_release_notes() 를 불러 한 번에(트랜잭션으로) 한다.
-- 되돌리기: 맨 아래 주석 참고.

-- ── 버전 ─────────────────────────────────────────────────────────────────
create table public.release_notes (
  id                 uuid primary key default gen_random_uuid(),
  vendor             text not null,                -- 'JENNIFER' (나중에 'WebSphere', 'Liberty' 등)
  product            text not null,                -- server | agent_java | agent_dotnet (원천 데이터의 값 그대로)
  product_label      text not null,                -- 화면 표기: Server, Agent Java …
  version            text not null,                -- 5.6.4.48
  version_line       text not null,                -- 5.6.4 (계열, 필터용)
  -- 정렬·구간 비교용 정수 배열. Postgres 는 배열을 앞자리부터 숫자로 비교하므로 {5,6,4,9} < {5,6,4,10} 이 맞게 나온다.
  -- (문자열 '5.6.4.9' 와 '5.6.4.10' 을 비교하면 거꾸로 나온다)
  version_sort       integer[] not null check (cardinality(version_sort) between 1 and 6),
  release_date       date,
  source_page_title  text,
  source_url         text,
  notices            text[] not null default '{}', -- 버전 맨 위 안내문 (주의사항이 여기 많다)
  tags               text[] not null default '{}', -- 항목 태그의 합집합 (자동 태그)
  vuln_ids           text[] not null default '{}', -- CVE-…, KVE-…
  item_count         integer not null default 0,
  raw                jsonb not null,               -- 원천 레코드 전체 (원본 보존, 재가공용)
  loaded_at          timestamptz not null default now(),
  unique (vendor, product, version)                -- 다시 적재할 때의 기준 (같으면 덮어쓴다)
);
create index release_notes_sort_idx on public.release_notes (vendor, product, version_sort desc);

-- ── 변경 항목 ─────────────────────────────────────────────────────────────
create table public.release_note_items (
  id            bigint generated always as identity primary key,
  release_id    uuid not null references public.release_notes (id) on delete cascade,
  seq           integer not null,                  -- 버전 안에서의 순서 (원문 순서)
  category      text not null check (category in ('feature', 'improvement', 'bugfix', 'security', 'other')),
  category_raw  text,                              -- 원문 분류명 (기능 추가, 변경 및 개선 …)
  text          text not null,
  children      jsonb not null default '[]',       -- 하위 항목 (원문 들여쓰기 구조 그대로, 재귀)
  sub_text      text not null default '',          -- 하위 항목을 한 줄로 이은 것 (검색·미리보기용)
  section_notices text[] not null default '{}',    -- 분류 안 안내문
  tags          text[] not null default '{}',      -- 자동 태그 (키워드 판정, 제조사 공식 분류 아님)
  issue_ids     text[] not null default '{}',      -- 제조사 이슈 번호 (J5S-1440, ARIES-11211 …)
  vuln_ids      text[] not null default '{}',
  search_text   text not null default '',          -- 검색용 소문자 문자열 (적재 함수가 만든다)
  unique (release_id, seq)
);
create index release_note_items_release_idx on public.release_note_items (release_id, seq);
create index release_note_items_search_idx on public.release_note_items using gin (search_text extensions.gin_trgm_ops);
create index release_note_items_tags_idx on public.release_note_items using gin (tags);

-- ── 권한 (RLS) ────────────────────────────────────────────────────────────
-- 보기: 관리자·엔지니어 (지식베이스와 같다). 쓰기: 화면에서는 하지 않는다 — 적재 스크립트(service_role)만.
alter table public.release_notes enable row level security;
alter table public.release_note_items enable row level security;
create policy release_notes_staff_select on public.release_notes for select to authenticated
  using (public.is_staff_user());
create policy release_note_items_staff_select on public.release_note_items for select to authenticated
  using (public.is_staff_user());

-- ── 적재 함수 ─────────────────────────────────────────────────────────────
-- 인자: p_vendor — 'JENNIFER', p_releases — 원천 JSON 의 releases 배열 그대로
-- 돌려주는 값: (새로 넣은 버전 수, 바뀐 버전 수, 항목 수)
-- 동작: 버전마다 (vendor, product, version) 로 찾아 있으면 덮어쓰고 없으면 넣는다. 그 버전의 항목은 지우고 다시 넣는다.
--       함수 하나가 한 트랜잭션이므로, 중간에 실패하면 아무것도 바뀌지 않는다(반쯤 적재된 상태가 남지 않는다).
-- 권한: service_role 만 실행할 수 있다 (아래 revoke). 화면·일반 계정에서는 부를 수 없다.
create or replace function public.load_release_notes(p_vendor text, p_releases jsonb)
returns table (inserted integer, updated integer, items integer)
language plpgsql
set search_path = ''
as $$
declare
  r          jsonb;
  s          jsonb;
  it         jsonb;
  rid        uuid;
  was_new    boolean;
  n_ins      integer := 0;
  n_upd      integer := 0;
  n_items    integer := 0;
  seq_no     integer;
begin
  if p_vendor is null or btrim(p_vendor) = '' then
    raise exception '제조사(vendor)를 지정하세요.';
  end if;
  if jsonb_typeof(p_releases) is distinct from 'array' then
    raise exception 'releases 는 배열이어야 합니다.';
  end if;

  for r in select * from jsonb_array_elements(p_releases) loop
    insert into public.release_notes as t (vendor, product, product_label, version, version_line, version_sort,
                                           release_date, source_page_title, source_url, notices, tags, vuln_ids,
                                           item_count, raw, loaded_at)
    values (
      p_vendor,
      r->>'product',
      coalesce(r->>'product_label', r->>'product'),
      r->>'version',
      r->>'version_line',
      array(select jsonb_array_elements_text(r->'version_sort')::integer),
      nullif(r->>'release_date', '')::date,
      r->>'source_page_title',
      r->>'source_url',
      array(select jsonb_array_elements_text(coalesce(r->'notices', '[]'))),
      array(select jsonb_array_elements_text(coalesce(r->'tags', '[]'))),
      array(select jsonb_array_elements_text(coalesce(r->'vuln_ids', '[]'))),
      coalesce((r->>'item_count')::integer, 0),
      r,
      now()
    )
    on conflict (vendor, product, version) do update set
      product_label = excluded.product_label, version_line = excluded.version_line,
      version_sort = excluded.version_sort, release_date = excluded.release_date,
      source_page_title = excluded.source_page_title, source_url = excluded.source_url,
      notices = excluded.notices, tags = excluded.tags, vuln_ids = excluded.vuln_ids,
      item_count = excluded.item_count, raw = excluded.raw, loaded_at = now()
    -- xmax = 0 이면 방금 새로 넣은 행, 아니면 기존 행을 고친 것 (Postgres 의 행 버전 정보)
    returning t.id, (t.xmax = 0) into rid, was_new;

    if was_new then n_ins := n_ins + 1; else n_upd := n_upd + 1; end if;

    -- 항목은 통째로 바꾼다 (원문에서 항목이 빠지거나 순서가 바뀌어도 그대로 따라가도록)
    delete from public.release_note_items where release_id = rid;
    seq_no := 0;
    for s in select * from jsonb_array_elements(coalesce(r->'sections', '[]')) loop
      for it in select * from jsonb_array_elements(coalesce(s->'items', '[]')) loop
        seq_no := seq_no + 1;
        insert into public.release_note_items (release_id, seq, category, category_raw, text, children, sub_text,
                                               section_notices, tags, issue_ids, vuln_ids, search_text)
        values (
          rid, seq_no,
          coalesce(s->>'category', 'other'),
          s->>'category_raw',
          it->>'text',
          coalesce(it->'children', '[]'),
          public.release_note_flatten(coalesce(it->'children', '[]')),
          array(select jsonb_array_elements_text(coalesce(s->'notices', '[]'))),
          array(select jsonb_array_elements_text(coalesce(it->'tags', '[]'))),
          array(select jsonb_array_elements_text(coalesce(it->'issue_ids', '[]'))),
          array(select jsonb_array_elements_text(coalesce(it->'vuln_ids', '[]'))),
          ''  -- 아래 update 에서 버전 번호까지 넣어 만든다
        );
      end loop;
    end loop;
    n_items := n_items + seq_no;

    -- 검색용 문자열: 제품·버전·분류·본문·하위 항목·태그·이슈·취약점 번호 (소문자)
    update public.release_note_items i
       set search_text = lower(concat_ws(' ', r->>'product_label', r->>'version', i.category_raw, i.text, i.sub_text,
                                         array_to_string(i.tags, ' '), array_to_string(i.issue_ids, ' '),
                                         array_to_string(i.vuln_ids, ' ')))
     where i.release_id = rid;
  end loop;

  return query select n_ins, n_upd, n_items;
end;
$$;

-- 하위 항목(재귀 JSON)을 " / " 로 이은 한 줄 문자열로 만든다. 예: "A / A-1 / A-2 / B"
create or replace function public.release_note_flatten(p_children jsonb)
returns text
language sql
immutable
set search_path = ''
as $$
  with recursive walk(node, path) as (
    select c, array[o::integer] from jsonb_array_elements(coalesce(p_children, '[]')) with ordinality as e(c, o)
    union all
    select c, w.path || o::integer
    from walk w, jsonb_array_elements(coalesce(w.node->'children', '[]')) with ordinality as e(c, o)
  )
  select coalesce(string_agg(node->>'text', ' / ' order by path), '') from walk
$$;

-- 적재 함수는 service_role 만 (화면에서 일반 계정이 원천 데이터를 덮어쓰지 못하게)
revoke execute on function public.load_release_notes(text, jsonb) from public, anon, authenticated;
grant execute on function public.load_release_notes(text, jsonb) to service_role;

-- ── 되돌리기 (필요할 때 손으로 실행) ──────────────────────────────────────
--   drop function public.load_release_notes(text, jsonb);
--   drop function public.release_note_flatten(jsonb);
--   drop table public.release_note_items;
--   drop table public.release_notes;
