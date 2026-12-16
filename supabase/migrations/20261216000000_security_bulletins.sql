-- 보안공지 (2026-12-16) — IBM 보안 공지(Security Bulletin)와 고객사별 해당 여부
--
-- 왜 만드나
--   IBM My Notifications 메일이 하루 여러 통 오는데, 지금은 한 통씩 원문을 열어 고객사마다 해당 여부를 손으로 판단한다.
--   공지는 구조가 같아서(요약·CVE·영향 버전·조치·우회책) 규칙으로 뽑을 수 있고, 판정도 규칙으로 할 수 있다:
--     - Liberty 는 "특정 피처를 켠 서버만" 대상인 공지가 많다 → 서버에 실제로 켜진 피처(messages.log 의 CWWKF0012I)가 있어야 판정된다.
--     - tWAS 는 버전만으로 판정한다.
--   판정할 근거가 없으면 "미확인"으로 둔다. 추측으로 "해당 없음"을 넣지 않는다.
--
-- 표 3개
--   security_bulletins          공지 1건 = 1행. 수집 스크립트(scripts/import/bulletins-collect.mjs)가 load_security_bulletin() 으로 넣는다.
--   security_servers            판정에 쓰는 고객사 서버 1대 = 1행 (제품·버전·켜진 피처). 화면 "보안공지 › 판정용 서버"에서 고친다.
--                               기존 고객사 › 시스템 탭(customer_systems)은 자유 문장이 많아 판정에 쓰지 않는다 (2026-12-16 결정).
--   security_verdicts           공지 × 고객사(× 서버) 판정 1행. 자동 판정(source=auto)과 사람 판정(source=manual).
--                               자동 판정을 다시 돌려도 사람 판정은 덮어쓰지 않는다 (sync_security_verdicts).
--
-- 권한: 보기·판정 고치기는 관리자·엔지니어(지식베이스와 같다). 공지 적재는 service_role 만.
-- 되돌리기: 맨 아래 주석.

-- ── 공지 ─────────────────────────────────────────────────────────────────
create table public.security_bulletins (
  id             uuid primary key default gen_random_uuid(),
  vendor         text not null default 'IBM',
  doc_no         text not null unique,                 -- IBM 문서 번호 (support/pages/node/<번호>)
  url            text not null,
  title          text not null,
  kind           text not null default 'security' check (kind in ('security', 'informational')),
  published_on   date,                                 -- Initial Publish date
  modified_on    date,                                 -- Modified date (개정되면 바뀐다)
  products       text[] not null default '{}',         -- Liberty | tWAS | IHS | Java … (화면 필터용)
  summary        text,
  -- CVE 목록: [{id, description, cwe, cvss, cvss_source, vector}] — 한 공지에 여러 개
  cves           jsonb not null default '[]',
  cve_ids        text[] not null default '{}',         -- 검색용 (CVE-2026-…)
  max_cvss       numeric(3, 1),                        -- 가장 높은 CVSS 기본 점수 (목록 정렬·필터)
  -- 영향 버전: [{product, label, from, to, prefix}] — from/to 는 범위, prefix 는 "9.0" 처럼 계열 전체
  affected       jsonb not null default '[]',
  features       text[] not null default '{}',         -- Liberty 해당 조건 피처 (비어 있으면 피처 조건 없음)
  apars          text[] not null default '{}',         -- APAR / iFix 번호 (DT508623 …)
  remediation    text,                                 -- 조치 원문
  workarounds    text,                                 -- 우회책 원문 (대부분 None)
  target_fixes   text[] not null default '{}',         -- 근본 해결 픽스팩 (예: "27.0.0.1 (1Q2027 예정)")
  analyst_note   text,                                 -- 사람이 덧붙인 분석 (iFix 가 나온 버전 등). 재수집해도 지우지 않는다
  source         text not null default 'html',         -- html | csaf+html | manual
  raw_text       text,                                 -- 공지 본문 텍스트 (재분석용)
  collected_at   timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index security_bulletins_published_idx on public.security_bulletins (published_on desc);
create trigger security_bulletins_updated_at before update on public.security_bulletins
  for each row execute function public.set_updated_at();

-- ── 판정용 서버 ───────────────────────────────────────────────────────────
create table public.security_servers (
  id                   uuid primary key default gen_random_uuid(),
  customer_id          uuid not null references public.customers (id) on delete cascade,
  server_name          text not null,                  -- 예: dlibwas (Liberty 서버 이름 또는 tWAS 서버 이름)
  product              text not null check (product in ('Liberty', 'tWAS', 'IHS')),
  version              text check (version is null or version ~ '^\d+(\.\d+){1,3}$'),  -- 26.0.0.10 / 9.0.5.18
  edition              text,                           -- ND / Base / Core …
  -- 켜진 피처 (messages.log 의 CWWKF0012I 목록 그대로). null = 아직 확인 안 함 → 피처 조건 공지는 "미확인"
  features             text[],
  features_checked_on  date,                           -- 피처 목록을 확인한 날
  check_method         text,                           -- 예: "운영 messages.log CWWKF0012I", "랩 재현"
  note                 text,
  updated_at           timestamptz not null default now(),
  updated_by           uuid references public.profiles (id) on delete set null,
  unique (customer_id, server_name, product)
);
create index security_servers_customer_idx on public.security_servers (customer_id);
create trigger security_servers_updated_at before update on public.security_servers
  for each row execute function public.set_updated_at();

-- ── 판정 ─────────────────────────────────────────────────────────────────
create table public.security_verdicts (
  id             uuid primary key default gen_random_uuid(),
  bulletin_id    uuid not null references public.security_bulletins (id) on delete cascade,
  customer_id    uuid not null references public.customers (id) on delete cascade,
  server_id      uuid references public.security_servers (id) on delete cascade,  -- null = 고객사 전체에 대한 판정
  status         text not null check (status in ('affected', 'not_affected', 'unknown')),
  reason         text,                                 -- 근거
  how_to_check   text,                                 -- 확인 방법 (미확인일 때 무엇을 보면 되는지)
  action_status  text check (action_status in ('미조치', '조치 예정', '조치 완료')),
  source         text not null default 'auto' check (source in ('auto', 'manual')),
  updated_at     timestamptz not null default now(),
  updated_by     uuid references public.profiles (id) on delete set null
);
-- 같은 공지·고객사·서버에는 판정이 하나. server_id 가 null(고객사 전체)인 행도 하나만 (PG 15+ nulls not distinct)
create unique index security_verdicts_key on public.security_verdicts (bulletin_id, customer_id, server_id) nulls not distinct;
create index security_verdicts_customer_idx on public.security_verdicts (customer_id);
create trigger security_verdicts_updated_at before update on public.security_verdicts
  for each row execute function public.set_updated_at();

-- ── 권한 (RLS) ────────────────────────────────────────────────────────────
alter table public.security_bulletins enable row level security;
alter table public.security_servers enable row level security;
alter table public.security_verdicts enable row level security;

-- 공지: 보기만 (넣기·고치기는 service_role 적재 함수). 분석 메모는 화면에서 고칠 수 있게 update 만 허용한다.
create policy security_bulletins_staff_select on public.security_bulletins for select to authenticated
  using (public.is_staff_user());
create policy security_bulletins_staff_update on public.security_bulletins for update to authenticated
  using (public.is_staff_user()) with check (public.is_staff_user());
-- 화면에서는 analyst_note 칸만 고치게 한다 (원문에서 뽑은 칸을 사람이 바꾸면 재수집 때 사라지므로)
revoke update on public.security_bulletins from authenticated;
grant update (analyst_note) on public.security_bulletins to authenticated;

create policy security_servers_staff_all on public.security_servers for all to authenticated
  using (public.is_staff_user()) with check (public.is_staff_user());
create policy security_verdicts_staff_all on public.security_verdicts for all to authenticated
  using (public.is_staff_user()) with check (public.is_staff_user());

-- ── 공지 적재 함수 ────────────────────────────────────────────────────────
-- 인자: p — 공지 1건 JSON (src/lib/security-bulletins.ts 의 parseBulletinHtml 결과 모양)
-- 돌려주는 값: (id, 새로 넣었는지)
-- 같은 문서 번호면 덮어쓴다(IBM 이 공지를 개정하면 다시 수집해 반영). analyst_note 는 들어온 값이 없으면 그대로 둔다.
-- 권한: service_role 만 (아래 revoke).
create or replace function public.load_security_bulletin(p jsonb)
returns table (id uuid, inserted boolean)
language plpgsql
set search_path = ''
as $$
declare
  rid uuid;
  was_new boolean;
begin
  if coalesce(p->>'doc_no', '') !~ '^\d{4,10}$' then
    raise exception '문서 번호(doc_no)가 숫자가 아닙니다: %', p->>'doc_no';
  end if;
  if coalesce(btrim(p->>'title'), '') = '' then
    raise exception '제목이 비어 있습니다 (문서 %). 공지 페이지 모양이 바뀌었는지 확인하세요.', p->>'doc_no';
  end if;

  insert into public.security_bulletins as t (vendor, doc_no, url, title, kind, published_on, modified_on, products, summary,
                                              cves, cve_ids, max_cvss, affected, features, apars, remediation, workarounds,
                                              target_fixes, analyst_note, source, raw_text, collected_at)
  values (
    coalesce(p->>'vendor', 'IBM'), p->>'doc_no', p->>'url', p->>'title', coalesce(p->>'kind', 'security'),
    nullif(p->>'published_on', '')::date, nullif(p->>'modified_on', '')::date,
    array(select jsonb_array_elements_text(coalesce(p->'products', '[]'))),
    p->>'summary',
    coalesce(p->'cves', '[]'),
    array(select jsonb_array_elements_text(coalesce(p->'cve_ids', '[]'))),
    nullif(p->>'max_cvss', '')::numeric,
    coalesce(p->'affected', '[]'),
    array(select jsonb_array_elements_text(coalesce(p->'features', '[]'))),
    array(select jsonb_array_elements_text(coalesce(p->'apars', '[]'))),
    p->>'remediation', p->>'workarounds',
    array(select jsonb_array_elements_text(coalesce(p->'target_fixes', '[]'))),
    nullif(p->>'analyst_note', ''),
    coalesce(p->>'source', 'html'), p->>'raw_text', now()
  )
  on conflict (doc_no) do update set
    vendor = excluded.vendor, url = excluded.url, title = excluded.title, kind = excluded.kind,
    published_on = excluded.published_on, modified_on = excluded.modified_on, products = excluded.products,
    summary = excluded.summary, cves = excluded.cves, cve_ids = excluded.cve_ids, max_cvss = excluded.max_cvss,
    affected = excluded.affected, features = excluded.features, apars = excluded.apars,
    remediation = excluded.remediation, workarounds = excluded.workarounds, target_fixes = excluded.target_fixes,
    analyst_note = coalesce(excluded.analyst_note, t.analyst_note),
    source = excluded.source, raw_text = excluded.raw_text, collected_at = now()
  -- xmax = 0 이면 방금 새로 넣은 행 (Postgres 의 행 버전 정보)
  returning t.id, (t.xmax = 0) into rid, was_new;

  return query select rid, was_new;
end;
$$;
revoke execute on function public.load_security_bulletin(jsonb) from public, anon, authenticated;
grant execute on function public.load_security_bulletin(jsonb) to service_role;

-- ── 자동 판정 반영 함수 ───────────────────────────────────────────────────
-- 인자: p_bulletin_ids — 이번에 다시 판정한 공지들, p_rows — 자동 판정 [{bulletin_id, customer_id, server_id, status, reason, how_to_check}],
--       p_customer_id — 이 고객사만 다시 판정한 경우(화면에서 서버를 고칠 때). null 이면 전체
-- 동작 (한 트랜잭션)
--   1. 사람 판정(source=manual)이 있는 자리는 건드리지 않는다.
--   2. 자동 판정 자리는 상태·근거·확인 방법을 새 값으로 바꾼다. 조치 상태(action_status)는 사람이 적은 값이라 남긴다.
--   3. 이번 결과에 없는 예전 자동 판정(서버를 지웠거나 제품을 바꾼 경우)은 지운다. p_customer_id 가 있으면 그 고객사 것만.
-- 돌려주는 값: (새로 넣은 수, 바꾼 수, 지운 수, 사람 판정이라 건너뛴 수)
-- security invoker: 부른 사람의 권한(RLS)으로 돈다 → 관리자·엔지니어(화면에서 서버를 고칠 때)와 service_role(수집 스크립트)만 쓸 수 있다.
create or replace function public.sync_security_verdicts(p_bulletin_ids uuid[], p_rows jsonb, p_customer_id uuid default null)
returns table (inserted integer, updated integer, deleted integer, kept_manual integer)
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r jsonb;
  n_ins integer := 0;
  n_upd integer := 0;
  n_del integer := 0;
  n_keep integer := 0;
  cur public.security_verdicts%rowtype;
begin
  if jsonb_typeof(p_rows) is distinct from 'array' then
    raise exception 'p_rows 는 배열이어야 합니다.';
  end if;

  -- 3. 이번 결과에 없는 예전 자동 판정 지우기
  with incoming as (
    select (x->>'bulletin_id')::uuid b, (x->>'customer_id')::uuid c, nullif(x->>'server_id', '')::uuid s
    from jsonb_array_elements(p_rows) x
  ), gone as (
    delete from public.security_verdicts v
     where v.bulletin_id = any (p_bulletin_ids)
       and v.source = 'auto'
       and (p_customer_id is null or v.customer_id = p_customer_id)
       and not exists (select 1 from incoming i
                        where i.b = v.bulletin_id and i.c = v.customer_id and i.s is not distinct from v.server_id)
    returning 1
  )
  select count(*) into n_del from gone;

  for r in select * from jsonb_array_elements(p_rows) loop
    if (r->>'status') not in ('affected', 'not_affected', 'unknown') then
      raise exception '판정 값이 틀립니다: %', r->>'status';
    end if;
    select * into cur from public.security_verdicts v
     where v.bulletin_id = (r->>'bulletin_id')::uuid and v.customer_id = (r->>'customer_id')::uuid
       and v.server_id is not distinct from nullif(r->>'server_id', '')::uuid;
    if not found then
      insert into public.security_verdicts (bulletin_id, customer_id, server_id, status, reason, how_to_check, action_status, source)
      values ((r->>'bulletin_id')::uuid, (r->>'customer_id')::uuid, nullif(r->>'server_id', '')::uuid,
              r->>'status', r->>'reason', r->>'how_to_check',
              case when r->>'status' = 'affected' then '미조치' end, 'auto');
      n_ins := n_ins + 1;
    elsif cur.source = 'manual' then
      n_keep := n_keep + 1;
    elsif cur.status is distinct from r->>'status' or cur.reason is distinct from r->>'reason'
          or cur.how_to_check is distinct from r->>'how_to_check' then
      update public.security_verdicts
         set status = r->>'status', reason = r->>'reason', how_to_check = r->>'how_to_check',
             -- 새로 "해당"이 되면 조치 상태를 미조치로 채운다. 이미 적힌 조치 상태는 남긴다.
             action_status = coalesce(action_status, case when r->>'status' = 'affected' then '미조치' end)
       where id = cur.id;
      n_upd := n_upd + 1;
    end if;
  end loop;

  return query select n_ins, n_upd, n_del, n_keep;
end;
$$;
revoke execute on function public.sync_security_verdicts(uuid[], jsonb, uuid) from public, anon;
grant execute on function public.sync_security_verdicts(uuid[], jsonb, uuid) to authenticated, service_role;

-- ── 되돌리기 (필요할 때 손으로 실행) ──────────────────────────────────────
--   drop function public.sync_security_verdicts(uuid[], jsonb, uuid);
--   drop function public.load_security_bulletin(jsonb);
--   drop table public.security_verdicts;
--   drop table public.security_servers;
--   drop table public.security_bulletins;
