-- 아사나(제니퍼 본사 문의) 표 (2026-12-20)
--
-- 무엇을 담나
--   제니퍼소프트 파트너 지원용 아사나(Asana)에 올라온 작업(파트너 엔지니어의 문의) 하나가 한 줄이다.
--   매주 월요일 예약 작업(asana-jennifer-weekly)이 아사나를 읽어 정리 문서(md)를 만들고,
--   scripts/import/asana-load.mjs 가 그 문서를 읽어 이 표에 넣는다. 화면은 지식베이스 › 아사나 문의(/kb/asana).
--
-- 왜 지식베이스 글(kb_articles)이 아니라 별도 표인가 (2026-12-20 사용자 결정: "다른 카테고리와 구분")
--   - 아사나 문의는 우리 팀이 정리한 사례가 아니라 본사 답변을 "그대로" 옮긴 기록이라 제품 분류와 섞지 않는다.
--   - 미결이던 작업에 나중에 본사 답변이 달리면 같은 줄을 고쳐야 한다(작업 번호로 찾는다). 글로 넣으면 중복이 생긴다.
--   - 작업번호·올린 사람·고객사·상태(미결/답변 완료) 같은 칸으로 거르고 본다.
--
-- 쓰기는 화면에서 하지 않는다: 적재 스크립트(service_role)가 load_asana_tasks() 를 불러 한 번에(트랜잭션으로) 넣는다.
-- 되돌리기: 맨 아래 주석 참고.

create table public.asana_tasks (
  -- 아사나 작업 번호 (주소 https://app.asana.com/1/<작업공간>/task/<번호> 의 마지막 숫자). 다시 적재할 때의 기준.
  task_id      text primary key check (task_id ~ '^[0-9]{6,20}$'),
  project      text not null default '',               -- 아사나 프로젝트 (JENNIFER5, Kubernetes …)
  title        text not null check (btrim(title) <> ''),
  customer     text,                                   -- 고객사 (안 적혀 있으면 null)
  poster       text,                                   -- 올린 사람 줄 그대로 (이름(소속) / 버전 …)
  reason       text not null default '',               -- 엔지니어가 올린 이유 (마크다운)
  answer       text not null default '',               -- 제니퍼 본사 답변 (마크다운, 다시 확인할 때마다 뒤에 덧붙는다)
  result       text not null default '',               -- 결과·상태 설명 한두 줄
  status       text not null check (status in ('pending', 'answered')),  -- pending=미결, answered=답변 완료
  mail_date    date,                                   -- 아사나 알림 메일을 받은 날 (한국 날짜)
  first_seen   date not null,                          -- 처음 정리한 날
  last_checked date not null,                          -- 마지막으로 다시 확인한 날
  source_doc   text,                                   -- 마지막으로 반영한 정리 문서 파일 이름
  search_text  text not null default '',               -- 검색용 소문자 문자열 (적재 함수가 만든다)
  loaded_at    timestamptz not null default now(),
  check (last_checked >= first_seen)
);
-- 목록은 "메일 받은 날 최신 순"이 기본이다
create index asana_tasks_mail_date_idx on public.asana_tasks (mail_date desc nulls last, task_id desc);
create index asana_tasks_status_idx on public.asana_tasks (status);
-- 검색어 부분 일치(ilike '%…%')를 빠르게 (지식베이스·릴리즈 노트와 같은 방식)
create index asana_tasks_search_idx on public.asana_tasks using gin (search_text extensions.gin_trgm_ops);

-- ── 권한 (RLS) ────────────────────────────────────────────────────────────
-- 보기: 관리자·엔지니어 (지식베이스와 같다). 영업 계정은 못 본다. 쓰기 정책은 두지 않는다(화면에서 쓰지 않음).
alter table public.asana_tasks enable row level security;
create policy asana_tasks_staff_select on public.asana_tasks for select to authenticated
  using (public.is_staff_user());

-- ── 적재 함수 ─────────────────────────────────────────────────────────────
-- 인자: p_tasks — 작업 배열 (JSON). 칸 이름은 위 표와 같다. 미결 다시 확인으로 답변을 덧붙이는 계산은
--       적재 스크립트가 미리 해서 "완성된 줄"로 넘긴다 (이 함수는 넣거나 덮어쓰기만 한다).
-- 돌려주는 값: (새로 넣은 수, 고친 수)
-- 동작: task_id 가 있으면 덮어쓰고 없으면 넣는다. 처음 정리한 날(first_seen)은 더 이른 날을 남긴다.
--       함수 하나가 한 트랜잭션이므로, 중간에 하나라도 틀리면(빈 제목 등) 아무것도 바뀌지 않는다.
-- 권한: service_role 만 (아래 revoke). 화면·일반 계정에서는 부를 수 없다.
create or replace function public.load_asana_tasks(p_tasks jsonb)
returns table (inserted integer, updated integer)
language plpgsql
set search_path = ''
as $$
declare
  t        jsonb;
  was_new  boolean;
  n_ins    integer := 0;
  n_upd    integer := 0;
begin
  if jsonb_typeof(p_tasks) is distinct from 'array' then
    raise exception 'p_tasks 는 배열이어야 합니다.';
  end if;

  for t in select * from jsonb_array_elements(p_tasks) loop
    insert into public.asana_tasks as a (task_id, project, title, customer, poster, reason, answer, result, status,
                                         mail_date, first_seen, last_checked, source_doc, search_text, loaded_at)
    values (
      t->>'task_id',
      coalesce(t->>'project', ''),
      t->>'title',
      nullif(t->>'customer', ''),
      nullif(t->>'poster', ''),
      coalesce(t->>'reason', ''),
      coalesce(t->>'answer', ''),
      coalesce(t->>'result', ''),
      t->>'status',
      nullif(t->>'mail_date', '')::date,
      (t->>'first_seen')::date,
      (t->>'last_checked')::date,
      t->>'source_doc',
      -- 검색용: 번호·프로젝트·제목·고객사·올린 사람·이유·답변·결과 (소문자)
      lower(concat_ws(' ', t->>'task_id', t->>'project', t->>'title', t->>'customer', t->>'poster',
                      t->>'reason', t->>'answer', t->>'result')),
      now()
    )
    on conflict (task_id) do update set
      project = excluded.project, title = excluded.title, customer = excluded.customer, poster = excluded.poster,
      reason = excluded.reason, answer = excluded.answer, result = excluded.result, status = excluded.status,
      mail_date = coalesce(excluded.mail_date, a.mail_date),
      first_seen = least(a.first_seen, excluded.first_seen),
      last_checked = greatest(a.last_checked, excluded.last_checked),
      source_doc = excluded.source_doc, search_text = excluded.search_text, loaded_at = now()
    -- xmax = 0 이면 방금 새로 넣은 행, 아니면 기존 행을 고친 것 (Postgres 의 행 버전 정보)
    returning (a.xmax = 0) into was_new;

    if was_new then n_ins := n_ins + 1; else n_upd := n_upd + 1; end if;
  end loop;

  return query select n_ins, n_upd;
end;
$$;

revoke execute on function public.load_asana_tasks(jsonb) from public, anon, authenticated;
grant execute on function public.load_asana_tasks(jsonb) to service_role;

-- ── 되돌리기 (필요할 때 손으로 실행) ──────────────────────────────────────
--   drop function public.load_asana_tasks(jsonb);
--   drop table public.asana_tasks;
