-- 보안공지 수집 기록 (2026-12-18)
--
-- 왜: 보안공지 화면에 "마지막으로 언제 확인했고 결과가 어땠는지"가 없어서, 새 공지가 없는 것인지
--     수집이 멈춘 것인지 구분할 수 없었다 (12-17 은 인터넷 연결 오류로 수집이 실패했는데 화면으로는 알 수 없었음).
--
-- 누가 쓰나: 수집 스크립트(bulletins-collect.mjs, 메일 분류 bulletins-mail.mjs)가 service_role 로 한 줄씩 넣는다.
-- 누가 보나: 관리자·엔지니어(is_staff_user) — 보안공지 화면 위쪽의 "마지막 확인" 한 줄.
-- 이전 코드에는 영향 없음(새 표만 추가).

create table public.security_collect_runs (
  id          uuid primary key default gen_random_uuid(),
  ran_at      timestamptz not null default now(),
  source      text not null check (source in ('collect', 'mail')),  -- collect: IBM 수집·판정, mail: 메일 분류
  ok          boolean not null,
  new_count   integer not null default 0 check (new_count >= 0),     -- 새로 넣은 공지 수 (mail 은 새로 찾은 공지 번호 수)
  summary     text not null check (char_length(summary) between 1 and 2000)  -- 사람이 읽는 한 줄 요약
);

create index security_collect_runs_ran_at_idx on public.security_collect_runs (ran_at desc);

alter table public.security_collect_runs enable row level security;

-- 읽기만 화면에 연다. 넣기는 service_role(정책 없음 = RLS 우회 계정만)만 한다.
create policy security_collect_runs_staff_select on public.security_collect_runs for select to authenticated
  using (public.is_staff_user());

revoke insert, update, delete on public.security_collect_runs from anon, authenticated;
