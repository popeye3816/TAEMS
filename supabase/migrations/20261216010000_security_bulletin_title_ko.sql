-- 보안공지 한글 제목 (2026-12-16)
--
-- 왜: IBM 공지 제목이 영어로 길어 목록에서 무슨 공지인지 바로 알아보기 어렵다.
--     화면은 "한글 제목(크게) + 영문 원제목(아래 작은 글씨)" 으로 보여 준다.
--
-- 한글 제목은 두 가지다.
--   1) 자동 제목 — 화면이 공지 내용(제품·원인 구성요소·CWE)으로 그때그때 만든다 (src/lib/security-bulletins.ts koreanTitle).
--      DB 에 저장하지 않으므로 규칙을 고치면 모든 공지에 바로 반영된다.
--   2) 사람이 고친 제목 — 이 칸(title_ko). 값이 있으면 자동 제목 대신 쓴다. 비우면 다시 자동 제목.
--
-- 재수집해도 이 칸은 지워지지 않는다: load_security_bulletin 은 이름을 적은 칸만 덮어쓰고 title_ko 는 건드리지 않는다.

alter table public.security_bulletins
  add column if not exists title_ko text
    check (title_ko is null or (length(btrim(title_ko)) between 1 and 200));

comment on column public.security_bulletins.title_ko is '사람이 고친 한글 제목. null 이면 화면이 자동 한글 제목을 만든다';

-- 화면에서 고칠 수 있는 칸: 분석 메모 + 한글 제목 (원문에서 뽑은 칸은 여전히 막는다)
grant update (title_ko) on public.security_bulletins to authenticated;

-- 되돌리기 (필요할 때만, 직접 실행):
--   revoke update (title_ko) on public.security_bulletins from authenticated;
--   alter table public.security_bulletins drop column if exists title_ko;
