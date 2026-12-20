-- 최근 IBM 알림: 한글 요약 제목 칸 (2026-12-20)
--
-- 왜: 2026-12-16 에 "IBM 영문 제목은 한글을 주요 제목으로, 그 밑에 영문 원제목" 으로 정했는데(보안공지 목록은 반영),
--     12-18 에 새로 만든 "최근 IBM 알림" 칸은 메일 속 영문 링크 글자만 보여 주었다.
--     화면의 한글 제목은 대부분 규칙으로 만들지만(관련 보안공지의 한글 제목, 수정 파일 이름 등 — src/lib/security-bulletins.ts koreanMailTitle),
--     "안내" 문서와 관련 공지가 없는 수정본은 규칙으로 만들 수 없어서, 메일 저장 예약 작업(Claude)이 쓴 한 줄 한글 요약을 여기에 담는다.
--
-- 누가 쓰나: 메일 분류 스크립트(scripts/import/bulletins-mail.mjs --apply)가 service_role 로 넣고, 비어 있는 줄은 나중에 채운다.
-- 비어 있어도 된다(null) — 화면이 규칙으로 만든 제목이나 "IBM 안내 문서" 같은 일반 이름을 보여 준다.
-- 이전 코드에는 영향 없음(칸만 추가, 기존 select 는 이 칸을 읽지 않음).
-- 되돌리기: alter table public.security_mail_items drop column if exists title_ko;

alter table public.security_mail_items
  add column if not exists title_ko text
    check (title_ko is null or char_length(btrim(title_ko)) between 1 and 300);

comment on column public.security_mail_items.title_ko is '한 줄 한글 요약 (메일 저장 예약 작업이 씀). null 이면 화면이 규칙으로 한글 제목을 만든다';
