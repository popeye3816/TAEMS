-- 최근 IBM 알림 (2026-12-18)
--
-- 왜: 보안공지 화면은 "보안공지"만 보여서, IBM 이 수정본(iFix)·안내 메일만 보낸 날에는 화면이 그대로라
--     수집이 멈춘 것처럼 보였다 (12-16~18 메일은 모두 12-15 공지의 수정본·안내였는데 "12/15 에 멈춤"으로 보임).
--     메일 속 문서 링크를 한 줄씩 남겨, 보안공지 화면 위쪽 "최근 IBM 알림" 칸에 보인다.
--
-- 누가 쓰나: 메일 분류 스크립트(scripts/import/bulletins-mail.mjs --apply)가 service_role 로 넣는다.
--            같은 문서 주소(url)는 한 번만 — 여러 메일에 같은 문서가 나와도 처음 받은 날로 남는다.
-- 누가 보나: 관리자·엔지니어(is_staff_user).
-- 이전 코드에는 영향 없음(새 표만 추가).

create table public.security_mail_items (
  id           uuid primary key default gen_random_uuid(),
  url          text not null unique check (char_length(url) between 1 and 1000),  -- 추적 꼬리를 뗀 문서 주소
  received_at  timestamptz not null,                                                -- 이 문서가 처음 실린 메일을 받은 시각
  kind         text not null check (kind in ('bulletin', 'ifix', 'info')),          -- 보안공지 / 수정본(iFix) / 그 밖의 안내
  category     text not null default '' check (char_length(category) <= 100),      -- 메일 속 링크 앞머리 원문 (예: Downloads and drivers)
  title        text not null check (char_length(title) between 1 and 1000),
  node         text,                                                                -- IBM 지원 문서 번호 (있을 때)
  apar         text,                                                                -- 수정본의 APAR 번호 (DT506428 등)
  doc_no       text,                                                                -- 관련 보안공지 문서 번호 (보안공지는 자기 번호, 수정본은 APAR 로 찾은 공지)
  created_at   timestamptz not null default now()
);

create index security_mail_items_received_idx on public.security_mail_items (received_at desc);

alter table public.security_mail_items enable row level security;

-- 읽기만 화면에 연다. 쓰기는 service_role(정책 없음 = RLS 우회 계정만)만 한다.
create policy security_mail_items_staff_select on public.security_mail_items for select to authenticated
  using (public.is_staff_user());

revoke insert, update, delete on public.security_mail_items from anon, authenticated;
