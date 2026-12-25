-- 최근 IBM 알림: 문서별 한글 정리 칸 (2026-12-25)
--
-- 왜: 알림을 누르면 바로 IBM 영문 페이지로 나가서, 무슨 내용이고 왜 올라왔는지 알려면 영문을 다 읽어야 했다.
--     이제 누르면 시스템 안의 상세 화면에서 한글 정리를 먼저 보고, 거기서 IBM 페이지로 간다 (사용자 요청 2026-12-25).
--
-- 모양 (src/lib/security-mail.ts 의 SbBrief 와 같다)
--   { "what": "어떤 내용인가", "why": "왜 올렸나", "action": "할 일" 또는 null,
--     "basis": "page"(IBM 문서 원문을 읽음) | "mail"(로그인이 필요해 메일 글자만 봄),
--     "docs": ["관련 보안공지 번호"], "checked_on": "YYYY-MM-DD" 또는 null }
--
-- 누가 쓰나: 메일 저장 예약 작업(Claude)이 .import/bulletins/mail/brief/*.json 에 적고,
--            bulletins-mail.mjs --apply 가 service_role 로 넣는다. 파일을 고치면 다음 실행 때 DB 도 따라 바뀐다.
-- 비어 있어도 된다(null) — 화면이 "아직 한글 정리가 없습니다"와 종류 설명을 보여 준다.
-- 권한은 표의 기존 정책 그대로(관리자·엔지니어 읽기, 쓰기는 service_role). 이전 코드에는 영향 없음(칸만 추가).
-- 되돌리기: alter table public.security_mail_items drop column if exists brief;

alter table public.security_mail_items
  add column if not exists brief jsonb
    check (brief is null or (jsonb_typeof(brief) = 'object' and brief ? 'what' and brief ? 'why'));

comment on column public.security_mail_items.brief is '한글 정리 (what 내용, why 올린 이유, action 할 일, basis 근거, docs 관련 공지 번호). null 이면 아직 정리 없음';
