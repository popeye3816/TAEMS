#!/usr/bin/env bash
# TAEMS 내부 서버 운영 명령 (리눅스 + Docker Engine). 노트북(WSL2 Ubuntu)과 회사 서버에서 같게 쓴다.
#
#   bash deploy/taems.sh init [--host taems.localhost] [--port 8080]   처음 한 번: 비밀키 생성, deploy/.env 작성
#   bash deploy/taems.sh up            앱 빌드 + 전체 시작
#   bash deploy/taems.sh down          전체 중지 (데이터는 남음)
#   bash deploy/taems.sh ps | logs [서비스]
#   bash deploy/taems.sh migrate       supabase/migrations 중 아직 안 넣은 것 적용
#   bash deploy/taems.sh seed          가짜 예제 데이터·테스트 계정 (시험용)
#   bash deploy/taems.sh backup        DB 데이터 + 파일 → backups/internal-<날짜>/
#   bash deploy/taems.sh import <덤프.sql> [<files 폴더>]   클라우드 데이터 옮기기 (기존 데이터 모두 지움)
#   bash deploy/taems.sh restore <backups/internal-날짜>   backup으로 만든 백업 되돌리기
#
# 자세한 설명: docs/09_내부시스템_이전.md
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
ENV_FILE="$ROOT/deploy/.env"
dc() {
  docker compose --project-name taems --env-file "$ENV_FILE" \
    -f "$ROOT/deploy/supabase/docker-compose.yml" -f "$ROOT/deploy/docker-compose.taems.yml" "$@"
}
need_env() { [ -f "$ENV_FILE" ] || { echo "deploy/.env가 없습니다. 먼저: bash deploy/taems.sh init"; exit 1; }; }
psql_db() { dc exec -T db psql -v ON_ERROR_STOP=1 -U postgres -d postgres "$@"; }
envval() { grep -E "^$1=" "$ENV_FILE" | head -1 | cut -d= -f2-; }
rand_b64() { openssl rand -base64 "$1" | tr -d '\n'; }

cmd="${1:-help}"; shift || true

case "$cmd" in
init)
  host=taems.localhost; port=8080
  while [ $# -gt 0 ]; do
    case "$1" in
      --host) host="$2"; shift 2 ;;
      --port) port="$2"; shift 2 ;;
      *) echo "알 수 없는 옵션: $1"; exit 1 ;;
    esac
  done
  if [ -f "$ENV_FILE" ]; then echo "deploy/.env가 이미 있습니다. 비밀키를 바꾸면 기존 데이터를 못 읽으므로 지우지 마세요."; exit 1; fi
  url="http://$host:$port"
  cp "$ROOT/deploy/supabase/.env.example" "$ENV_FILE"
  (cd "$ROOT/deploy" && sh supabase/utils/generate-keys.sh --update-env >/dev/null && rm -f .env.old)
  set_env() { sed -i "s|^$1=.*$|$1=$2|" "$ENV_FILE"; }
  set_env SUPABASE_PUBLIC_URL "$url"
  set_env API_EXTERNAL_URL "$url/auth/v1"
  set_env SITE_URL "$url"
  set_env ADDITIONAL_REDIRECT_URLS ""
  # 회원가입은 막고(DISABLE_SIGNUP) 이메일 로그인은 켠다(ENABLE_EMAIL_SIGNUP — 끄면 전원 로그인 불가)
  set_env DISABLE_SIGNUP true
  set_env ENABLE_EMAIL_SIGNUP true
  set_env ENABLE_EMAIL_AUTOCONFIRM false
  set_env ENABLE_PHONE_SIGNUP false
  set_env ENABLE_PHONE_AUTOCONFIRM false
  set_env ENABLE_ANONYMOUS_USERS false
  set_env POOLER_TENANT_ID taems
  set_env STUDIO_DEFAULT_ORGANIZATION TAEMS
  set_env STUDIO_DEFAULT_PROJECT TAEMS
  set_env OPENAI_API_KEY ""
  set_env DASHBOARD_USERNAME taems-admin
  cat >> "$ENV_FILE" <<EOF

############
# TAEMS 앱
############
# 사용자가 접속하는 주소. 바꾸면 bash deploy/taems.sh up 으로 앱을 다시 빌드한다
TAEMS_HOST=$host
TAEMS_PORT=$port
TAEMS_URL=$url
# 0.0.0.0 = 다른 PC에서도 접속 가능, 127.0.0.1 = 이 PC에서만
TAEMS_BIND=0.0.0.0
# 접속정보·IP 암호화 키. 클라우드에서 옮길 때는 운영 키(.env.local의 ENCRYPTION_KEY)로 바꾼다
ENCRYPTION_KEY=$(rand_b64 32)
CRON_SECRET=$(openssl rand -hex 24)
# 외부 알림 (비워 두면 시스템 안 알림만)
RESEND_API_KEY=
MAIL_FROM=
KAKAOWORK_BOT_KEY=
SLACK_WEBHOOK_URL=
EOF
  chmod 600 "$ENV_FILE"
  echo "deploy/.env를 만들었습니다 (주소 $url). 이 파일은 git에 올라가지 않습니다 — 따로 안전하게 보관하세요."
  ;;

up)
  need_env
  dc up -d --build
  dc ps --format 'table {{.Name}}\t{{.Status}}'
  echo "접속: $(envval TAEMS_URL)  /  DB 관리 화면: http://127.0.0.1:8000 (아이디 $(envval DASHBOARD_USERNAME))"
  ;;

down) need_env; dc down ;;
ps) need_env; dc ps --format 'table {{.Name}}\t{{.Status}}' ;;
logs) need_env; dc logs --tail 100 "$@" ;;

migrate)
  need_env
  psql_db -q -c "create schema if not exists supabase_migrations;
    create table if not exists supabase_migrations.schema_migrations (version text primary key, statements text[], name text);"
  applied=0
  for f in "$ROOT"/supabase/migrations/*.sql; do
    base="$(basename "$f" .sql)"; version="${base%%_*}"; name="${base#*_}"
    if [ -n "$(psql_db -tAc "select 1 from supabase_migrations.schema_migrations where version = '$version'")" ]; then continue; fi
    echo "적용: $base"
    { echo "begin;"; cat "$f"; echo; echo "insert into supabase_migrations.schema_migrations (version, name) values ('$version', '$name');"; echo "commit;"; } | psql_db -q
    applied=$((applied + 1))
  done
  # PostgREST가 새 표·함수를 바로 알도록
  psql_db -q -c "notify pgrst, 'reload schema';"
  echo "마이그레이션 완료 (새로 적용 $applied개)"
  ;;

seed)
  need_env
  dc --profile tools run --rm --build --no-deps tools node scripts/seed-local.mjs
  ;;

backup)
  need_env
  dir="$ROOT/backups/internal-$(date +%Y-%m-%d-%H%M)"
  mkdir -p "$dir"
  dc exec -T db pg_dump -U postgres -d postgres --data-only --schema=public --schema=auth --schema=storage \
    --exclude-table=auth.schema_migrations --exclude-table=storage.migrations > "$dir/data.sql"
  docker run --rm -v taems_taems-storage:/s:ro -v "$dir:/b" alpine:3.22 tar czf /b/storage.tgz -C /s .
  cp "$ENV_FILE" "$dir/env.backup" && chmod 600 "$dir/env.backup"
  echo "백업 완료: $dir (데이터·파일·비밀키 — 고객 정보가 들어 있으니 안전한 곳에 보관)"
  ;;

import|restore)
  need_env
  src="${1:?덤프 파일 또는 백업 폴더를 지정하세요}"
  # docker run -v는 절대 경로만 받는다
  src="$(cd "$(dirname "$src")" && pwd)/$(basename "$src")"
  if [ "$cmd" = restore ]; then dump="$src/data.sql"; files=""; else dump="$src"; files="${2:-}"; fi
  [ -f "$dump" ] || { echo "파일이 없습니다: $dump"; exit 1; }
  read -r -p "DB의 데이터를 모두 지우고 $dump 로 바꿉니다. 계속할까요? (y/N) " yn
  [ "$yn" = y ] || { echo "중단했습니다."; exit 1; }
  # 트리거·외래키 검사를 끄고 한 트랜잭션으로 넣는다. 클라우드 덤프의 파일 목록(storage.objects)은 빼고 파일을 다시 올린다
  {
    echo "set session_replication_role = replica;"
    echo "do \$\$ declare r record; begin
      for r in select schemaname, tablename from pg_tables
                where schemaname in ('public', 'auth', 'storage') and tablename not in ('schema_migrations', 'migrations')
      loop execute format('truncate table %I.%I cascade', r.schemaname, r.tablename); end loop; end \$\$;"
    if [ "$cmd" = import ]; then
      awk '/^COPY storage\.objects /{skip=1} !skip{print} skip&&/^\\\.$/{skip=0}' "$dump"
    else
      cat "$dump"
    fi
  } | dc exec -T db psql -v ON_ERROR_STOP=1 -q -1 -U supabase_admin -d postgres
  if [ "$cmd" = restore ] && [ -f "$src/storage.tgz" ]; then
    docker run --rm -v taems_taems-storage:/s -v "$src:/b:ro" alpine:3.22 sh -c "rm -rf /s/* && tar xzf /b/storage.tgz -C /s"
  fi
  if [ -n "$files" ]; then
    dc --profile tools run --rm --build --no-deps -v "$(cd "$files" && pwd):/files:ro" tools node scripts/upload-files.mjs /files
  fi
  # 클라우드 데이터에는 작업 일정이 없으므로 점검 날짜를 일정으로 옮긴다 (이미 있으면 건너뜀)
  echo "점검 날짜 → 작업 일정: $(psql_db -At -c "select public.backfill_work_schedules()")건"
  psql_db -At -c "select 'customers', count(*) from customers union all select 'profiles', count(*) from profiles
    union all select 'issues', count(*) from issues union all select 'files', count(*) from storage.objects" | tr '|' ' '
  echo "완료. 클라우드에서 옮겼다면 deploy/.env의 ENCRYPTION_KEY가 운영 키와 같은지 확인하고 bash deploy/taems.sh up"
  ;;

*)
  sed -n '2,15p' "$0" | sed 's/^# \{0,1\}//'
  ;;
esac
