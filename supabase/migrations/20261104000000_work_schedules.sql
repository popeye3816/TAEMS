-- 작업 일정(방문·지원): 정기점검 외에 장애지원·기술지원·설치 등도 일정으로 잡는다.
-- 한 일정은 여러 날(시작일~종료일), 여러 엔지니어가 함께 갈 수 있다.
-- 점검(inspections)은 결과서·대가 청구용 월 기록으로 그대로 두고, 정기점검 일정은 점검과 연결한다.

create table public.work_schedules (
  id             uuid primary key default gen_random_uuid(),
  kind           text not null check (kind in ('inspection', 'incident', 'support', 'install', 'meeting', 'etc')),
  customer_id    uuid references public.customers (id) on delete cascade,
  title          text,
  start_date     date not null,
  end_date       date not null,
  day_part       text not null default 'all' check (day_part in ('all', 'am', 'pm')),  -- 종일 / 오전 / 오후
  method         text not null default '방문' check (method in ('방문', '원격')),
  status         text not null default 'planned' check (status in ('planned', 'confirmed', 'done', 'canceled')),
  inspection_id  uuid references public.inspections (id) on delete cascade,
  issue_id       uuid references public.issues (id) on delete set null,
  note           text,
  created_by     uuid references public.profiles (id) on delete set null,
  updated_by     uuid references public.profiles (id) on delete set null,
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now(),
  check (end_date >= start_date),
  -- 고객사 업무는 고객사가 있어야 한다 (회의·교육·기타는 사내 일정일 수 있음)
  check (customer_id is not null or kind in ('meeting', 'etc'))
);
comment on table public.work_schedules is '작업 일정(방문·지원). 여러 날·여러 엔지니어 가능. 정기점검은 inspections와 연결';
create index work_schedules_dates_idx on public.work_schedules (start_date, end_date);
create index work_schedules_customer_idx on public.work_schedules (customer_id);
create index work_schedules_inspection_idx on public.work_schedules (inspection_id);
create index work_schedules_issue_idx on public.work_schedules (issue_id);
create trigger work_schedules_updated_at before update on public.work_schedules
  for each row execute function public.set_updated_at();

create table public.work_schedule_engineers (
  schedule_id  uuid not null references public.work_schedules (id) on delete cascade,
  staff_id     uuid not null references public.staff (id) on delete restrict,
  primary key (schedule_id, staff_id)
);
create index work_schedule_engineers_staff_idx on public.work_schedule_engineers (staff_id);

-- ── 권한 확인 함수 ─────────────────────────────────────────────────
-- 현재 사용자가 이 일정의 담당 엔지니어인지
create or replace function public.is_schedule_engineer(p_schedule_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
      from public.work_schedule_engineers e
      join public.staff s on s.id = e.staff_id
     where e.schedule_id = p_schedule_id and s.profile_id = auth.uid()
  )
$$;

-- 관리자, 일정을 만든 사람, 담당 엔지니어는 수정할 수 있다
create or replace function public.can_edit_schedule(p_schedule_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.is_admin()
      or exists (select 1 from public.work_schedules w where w.id = p_schedule_id and w.created_by = auth.uid())
      or public.is_schedule_engineer(p_schedule_id)
$$;

-- ── RLS ────────────────────────────────────────────────────────────
alter table public.work_schedules enable row level security;
alter table public.work_schedule_engineers enable row level security;

-- 관리자·엔지니어는 모든 일정을 본다 (영업은 보지 않음)
create policy work_schedules_select on public.work_schedules for select to authenticated
  using (public.is_staff_user());
create policy work_schedules_insert on public.work_schedules for insert to authenticated
  with check (public.is_staff_user() and created_by = auth.uid());
create policy work_schedules_update on public.work_schedules for update to authenticated
  using (public.is_staff_user() and public.can_edit_schedule(id))
  with check (public.is_staff_user());
create policy work_schedules_delete on public.work_schedules for delete to authenticated
  using (public.is_staff_user() and public.can_edit_schedule(id));

create policy work_schedule_engineers_select on public.work_schedule_engineers for select to authenticated
  using (public.is_staff_user());
create policy work_schedule_engineers_write on public.work_schedule_engineers for all to authenticated
  using (public.is_staff_user() and public.can_edit_schedule(schedule_id))
  with check (public.is_staff_user() and public.can_edit_schedule(schedule_id));

-- ── 정기점검 일정 → 점검의 대표 날짜 맞추기 ───────────────────────
-- 대시보드·D-3 알림·결과서 화면은 inspections.scheduled_date를 쓴다. 연결된 일정 중 가장 이른 날로 맞춘다.
create or replace function public.sync_inspection_date()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  target uuid := coalesce(new.inspection_id, old.inspection_id);
begin
  if tg_op = 'UPDATE' and old.inspection_id is distinct from new.inspection_id and old.inspection_id is not null then
    perform public.sync_inspection_date_for(old.inspection_id);
  end if;
  if target is not null then
    perform public.sync_inspection_date_for(target);
  end if;
  return null;
end;
$$;

create or replace function public.sync_inspection_date_for(p_inspection_id uuid)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  first_day date;
begin
  select min(start_date) into first_day
    from public.work_schedules
   where inspection_id = p_inspection_id and status <> 'canceled';
  update public.inspections
     set scheduled_date = first_day,
         status = case
           when status = 'planned' and first_day is not null then 'scheduled'
           when status = 'scheduled' and first_day is null then 'planned'
           else status end
   where id = p_inspection_id
     and (scheduled_date is distinct from first_day
          or (status = 'planned' and first_day is not null)
          or (status = 'scheduled' and first_day is null));
end;
$$;

create trigger work_schedules_sync_inspection
  after insert or update of start_date, status, inspection_id or delete on public.work_schedules
  for each row execute function public.sync_inspection_date();

-- ── 기존 점검 날짜를 일정으로 옮기기 ───────────────────────────────
-- 마이그레이션 때 한 번, 그리고 클라우드 데이터를 다시 가져올 때(deploy/taems.sh import·restore) 부른다.
-- 이미 일정이 있는 점검은 건드리지 않는다.
create or replace function public.backfill_work_schedules()
returns integer
language plpgsql
security definer
set search_path = ''
as $$
declare
  n integer;
begin
  create temporary table _new_schedules as
    select gen_random_uuid() as schedule_id, i.*
      from public.inspections i
     where i.scheduled_date is not null
       and not exists (select 1 from public.work_schedules w where w.inspection_id = i.id);
  select count(*) into n from _new_schedules;

  insert into public.work_schedules (id, kind, customer_id, start_date, end_date, method, status, inspection_id, created_at)
  select schedule_id, 'inspection', customer_id, scheduled_date, scheduled_date, coalesce(method, '방문'),
         case status when 'canceled' then 'canceled' when 'done' then 'done' when 'reported' then 'done'
                     when 'scheduled' then 'confirmed' else 'planned' end,
         id, created_at
    from _new_schedules;

  insert into public.work_schedule_engineers (schedule_id, staff_id)
  select schedule_id, engineer_id from _new_schedules where engineer_id is not null;

  drop table _new_schedules;
  return n;
end;
$$;

revoke all on function public.sync_inspection_date() from public, anon, authenticated;
revoke all on function public.sync_inspection_date_for(uuid) from public, anon, authenticated;
revoke all on function public.backfill_work_schedules() from public, anon, authenticated;

select public.backfill_work_schedules();
