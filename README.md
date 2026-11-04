# TAEMS — 기술지원 통합관리 시스템

고객사별 점검기록·이슈·담당자·버전 정보를 한곳에 모으고, 엔지니어 배정과 월별 기술지원 일정을 관리하며, 처리 경험을 지식으로 축적하는 사내 시스템.

- 요구사항: [PRD.md](PRD.md)
- 설계: [docs/01_설계서.md](docs/01_설계서.md)
- 인수인계(다른 계정·PC에서 이어받기): [docs/05_인수인계.md](docs/05_인수인계.md)
- 운영: [docs/02_운영가이드.md](docs/02_운영가이드.md) · 사용 안내: [docs/03_사용자_안내.md](docs/03_사용자_안내.md) · [시범 운영 체크리스트](docs/04_시범운영_체크리스트.md)

## 구성

| 구분 | 서비스 | 계정 |
|---|---|---|
| 소스 | GitHub `taems` 저장소 | chlee@unipoint.co.kr |
| 호스팅 | Vercel | chlee@unipoint.co.kr |
| DB·인증·파일 | Supabase | chlee@unipoint.co.kr |

기술 스택: Next.js 16 (App Router, Cache Components) · TypeScript · Tailwind CSS 4 · Supabase (`@supabase/ssr`)

## 처음 설정하기

### 1. Supabase 프로젝트

1. [supabase.com](https://supabase.com)에서 새 프로젝트 생성 (Region: **Northeast Asia (Seoul)** 권장)
2. **SQL Editor**에 `supabase/migrations/` 안의 SQL 파일을 순서대로 붙여넣고 실행
   - 또는 CLI: `npx supabase login` → `npx supabase link --project-ref <프로젝트 ref>` → `npx supabase db push`
3. **Authentication › Sign In / Providers**: “Allow new users to sign up” **끄기** (관리자만 계정 생성)
4. **Authentication › URL Configuration**: Site URL을 운영 주소(Vercel 도메인)로, Redirect URLs에 `http://localhost:3000` 추가
5. **Project Settings › API Keys**에서 URL, Publishable key, Secret key 확인

### 2. 로컬 실행

```bash
npm install
```

`.env.example`을 `.env.local`로 복사하고 위 값 3개를 채운다. Secret key는 채팅·메신저로 공유하지 말고 파일에만 넣는다.

최초 관리자 계정 만들기:

```bash
npm run create-user -- --email chlee@unipoint.co.kr --name 이충호 --role admin --password 임시비밀번호8자이상
```

```bash
npm run dev
```

http://localhost:3000 에서 로그인한다. 이후 사용자는 **사용자 관리** 메뉴에서 추가한다.

> 운영이 시작된 뒤의 개발은 로컬 Supabase(Docker)와 가짜 데이터로 한다 → [docs/06_개발환경.md](docs/06_개발환경.md)

### 3. GitHub · Vercel 배포

1. GitHub에 `taems` 저장소(Private)를 만들고 push
2. Vercel에서 **Add New › Project** → `taems` 저장소 Import
3. Environment Variables에 `.env.local`과 같은 3개 값 입력 → Deploy
4. 배포 주소를 Supabase Site URL에 등록 (1-4단계)

## 기존 엑셀 가져오기

원본: `유지보수 고객사 현황_*.xlsx`(MA·계약 시트), `고객사인수인계문서_*.xlsx`. 결과물은 `.import/`에 생기며 git에 올라가지 않는다(고객 개인정보 포함).

```bash
npm run import:extract
```

`.import/name-map.csv`를 Excel로 열어 `고객사(확정)` 열을 확인·수정한다(`-`는 가져오지 않음). 수정했으면 위 명령을 다시 실행한다. `.import/검토요약.md`에서 고객사별 건수를 확인한다.

```bash
npm run import:load
```

미리보기로 건수를 확인한 뒤 실제로 넣는다. 다시 실행해도 중복되지 않는다(고객사는 이름, 계약은 계약번호 기준. 화면에서 입력한 항목은 유지).

```bash
npm run import:load -- --apply
```

점검 주기 초안: 고객사의 점검시기 문구로 주기를 만든다(주기가 없는 고객사만).

```bash
npm run import:plans -- --apply
```

지식베이스 초기 자료(문제 해결 사례 엑셀, `_공통/*.md` 가이드)는 사설 IP·전화번호·비밀번호 값을 가린 뒤 넣는다. 이미 넣은 문서는 다시 넣지 않는다.

```bash
npm run import:kb -- --apply
```

`ENCRYPTION_KEY`(접속정보 암호화 키)를 잃어버리면 암호화된 IP·계정을 복구할 수 없다. 안전한 곳에 따로 보관한다.

## 알림 채널 켜기

시스템 안의 알림은 설정 없이 동작한다. 외부 채널은 아래 값을 Vercel 환경변수(Production)에 넣고 다시 배포하면 켜진다. 사용자 관리 › 알림 채널에서 "나에게 시험 알림 보내기"로 확인한다.

| 채널 | 용도 | 환경변수 | 준비 |
|---|---|---|---|
| 메일 | 개인 알림 | `RESEND_API_KEY`, `MAIL_FROM` | resend.com 가입 → 도메인 `unipoint.co.kr` DNS 인증 → API 키 발급. `MAIL_FROM` 예: `TAEMS <noreply@unipoint.co.kr>` |
| 카카오워크 | 개인 메시지 (회사 이메일로 찾음) | `KAKAOWORK_BOT_KEY` | 카카오워크 관리자 › 봇 › 봇 만들기 → 앱 키 |
| Slack | 팀 채널 공지 (긴급 이슈, 결과서 제출, 아침 요약) | `SLACK_WEBHOOK_URL` | Slack 앱 › Incoming Webhooks → 채널 선택 → Webhook URL |

매일 아침 8시(한국 시간) `vercel.json`의 Cron이 `/api/cron/daily`를 호출한다(`CRON_SECRET`으로 인증). 보내는 알림: 점검 D-3, 지연 이슈, 월말 3일 전 미완료·결과서 미제출, 계약 만료 60일 전, 팀 아침 요약.

## 역할

| 역할 | 메뉴 |
|---|---|
| 관리자 | 전체 + 업무량, 사용자 관리 |
| 엔지니어 | 대시보드, 고객사, 월별 일정, 이슈, 지식베이스, 점검결과서 |
| 영업 | 대시보드, 점검결과서(담당 고객사 다운로드) |

메뉴와 페이지 접근 권한은 `src/lib/roles.ts`의 `NAV_ITEMS` 한 곳에서 정의하고, 데이터 접근은 DB RLS로 다시 막는다.

## 구조

```
src/
  proxy.ts                 세션 갱신, 미로그인 시 /login으로
  lib/auth.ts              getCurrentUser, requireRole (Data Access Layer)
  lib/roles.ts             역할·메뉴·권한 정의
  lib/supabase/            server / proxy / admin(service role) 클라이언트
  app/login/               로그인
  app/(app)/               로그인 후 화면 (사이드바 레이아웃)
    admin/users/           사용자 관리
supabase/migrations/       DB 스키마·RLS
scripts/create-user.mjs    계정 생성 스크립트
```

## 개발 단계

**1차 완료 (2026-10-15)**: M1 셋업·로그인·역할 ✅ → M2 고객사·엑셀 가져오기 ✅ → M3 점검 일정·결과서 ✅ → M4 이슈 ✅ → M5 지식베이스 ✅ → M6 알림·대시보드 ✅ → M7 운영 준비 ✅ → 로컬 개발환경 ✅ — [완료 보고서](docs/07_1차_완료보고서.md)

다음: 시범 운영 → 2차 프로젝트 — [2차 준비](docs/08_2차_프로젝트_준비.md)

**내부 시스템 이전 (2026-11-04~)**: 노트북(WSL2 + Docker) → 테스트 → 회사 개발 서버 — [내부 시스템 이전](docs/09_내부시스템_이전.md), `bash deploy/taems.sh`
