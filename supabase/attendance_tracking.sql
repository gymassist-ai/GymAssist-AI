create extension if not exists pgcrypto;

create table if not exists public.gymassist_attendance_settings (
  gym_owner_id text primary key,
  low_attendance_threshold numeric not null default 60,
  attendance_window_days integer not null default 30,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.gymassist_attendance_settings add column if not exists gym_owner_id text;
alter table public.gymassist_attendance_settings add column if not exists low_attendance_threshold numeric not null default 60;
alter table public.gymassist_attendance_settings add column if not exists attendance_window_days integer not null default 30;
alter table public.gymassist_attendance_settings add column if not exists created_at timestamptz not null default now();
alter table public.gymassist_attendance_settings add column if not exists updated_at timestamptz not null default now();

create table if not exists public.gymassist_attendance_sessions (
  id uuid primary key default gen_random_uuid(),
  gym_owner_id text not null,
  attendance_date date not null,
  created_by text not null,
  notes text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.gymassist_attendance_sessions add column if not exists gym_owner_id text;
alter table public.gymassist_attendance_sessions add column if not exists attendance_date date;
alter table public.gymassist_attendance_sessions add column if not exists created_by text;
alter table public.gymassist_attendance_sessions add column if not exists notes text;
alter table public.gymassist_attendance_sessions add column if not exists created_at timestamptz not null default now();
alter table public.gymassist_attendance_sessions add column if not exists updated_at timestamptz not null default now();

create unique index if not exists idx_gymassist_attendance_sessions_owner_date
  on public.gymassist_attendance_sessions (gym_owner_id, attendance_date);

create table if not exists public.gymassist_attendance_records (
  id uuid primary key default gen_random_uuid(),
  session_id uuid references public.gymassist_attendance_sessions(id) on delete cascade,
  gym_owner_id text not null,
  member_record_id text not null,
  member_id text,
  member_name text not null,
  phone text,
  attendance_date date not null,
  status text not null default 'present',
  notes text,
  marked_by text not null,
  marked_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.gymassist_attendance_records add column if not exists session_id uuid;
alter table public.gymassist_attendance_records add column if not exists gym_owner_id text;
alter table public.gymassist_attendance_records add column if not exists member_record_id text;
alter table public.gymassist_attendance_records add column if not exists member_id text;
alter table public.gymassist_attendance_records add column if not exists member_name text;
alter table public.gymassist_attendance_records add column if not exists phone text;
alter table public.gymassist_attendance_records add column if not exists attendance_date date;
alter table public.gymassist_attendance_records add column if not exists status text not null default 'present';
alter table public.gymassist_attendance_records add column if not exists notes text;
alter table public.gymassist_attendance_records add column if not exists marked_by text;
alter table public.gymassist_attendance_records add column if not exists marked_at timestamptz not null default now();
alter table public.gymassist_attendance_records add column if not exists created_at timestamptz not null default now();
alter table public.gymassist_attendance_records add column if not exists updated_at timestamptz not null default now();

create unique index if not exists idx_gymassist_attendance_records_owner_member_date
  on public.gymassist_attendance_records (gym_owner_id, member_record_id, attendance_date);

create index if not exists idx_gymassist_attendance_records_owner_date
  on public.gymassist_attendance_records (gym_owner_id, attendance_date desc);

create index if not exists idx_gymassist_attendance_records_owner_member
  on public.gymassist_attendance_records (gym_owner_id, member_record_id, attendance_date desc);

create index if not exists idx_gymassist_attendance_records_session
  on public.gymassist_attendance_records (session_id);

create table if not exists public.gymassist_attendance_reminders (
  id uuid primary key default gen_random_uuid(),
  gym_owner_id text not null,
  member_record_id text not null,
  member_id text,
  member_name text not null,
  phone text,
  attendance_percentage numeric not null default 0,
  period_start date not null,
  period_end date not null,
  threshold_percentage numeric not null default 60,
  channel text not null default 'whatsapp',
  message text not null,
  status text not null default 'prepared',
  created_at timestamptz not null default now(),
  sent_at timestamptz
);

alter table public.gymassist_attendance_reminders add column if not exists gym_owner_id text;
alter table public.gymassist_attendance_reminders add column if not exists member_record_id text;
alter table public.gymassist_attendance_reminders add column if not exists member_id text;
alter table public.gymassist_attendance_reminders add column if not exists member_name text;
alter table public.gymassist_attendance_reminders add column if not exists phone text;
alter table public.gymassist_attendance_reminders add column if not exists attendance_percentage numeric not null default 0;
alter table public.gymassist_attendance_reminders add column if not exists period_start date;
alter table public.gymassist_attendance_reminders add column if not exists period_end date;
alter table public.gymassist_attendance_reminders add column if not exists threshold_percentage numeric not null default 60;
alter table public.gymassist_attendance_reminders add column if not exists channel text not null default 'whatsapp';
alter table public.gymassist_attendance_reminders add column if not exists message text;
alter table public.gymassist_attendance_reminders add column if not exists status text not null default 'prepared';
alter table public.gymassist_attendance_reminders add column if not exists created_at timestamptz not null default now();
alter table public.gymassist_attendance_reminders add column if not exists sent_at timestamptz;

create index if not exists idx_gymassist_attendance_reminders_owner_date
  on public.gymassist_attendance_reminders (gym_owner_id, created_at desc);

create index if not exists idx_gymassist_attendance_reminders_owner_member
  on public.gymassist_attendance_reminders (gym_owner_id, member_record_id, created_at desc);

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'gymassist_attendance_settings_threshold_check'
  ) then
    alter table public.gymassist_attendance_settings
      add constraint gymassist_attendance_settings_threshold_check
      check (low_attendance_threshold >= 1 and low_attendance_threshold <= 100);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'gymassist_attendance_settings_window_check'
  ) then
    alter table public.gymassist_attendance_settings
      add constraint gymassist_attendance_settings_window_check
      check (attendance_window_days >= 1 and attendance_window_days <= 365);
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'gymassist_attendance_records_status_check'
  ) then
    alter table public.gymassist_attendance_records
      add constraint gymassist_attendance_records_status_check
      check (status in ('present', 'absent', 'late', 'excused'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'gymassist_attendance_reminders_channel_check'
  ) then
    alter table public.gymassist_attendance_reminders
      add constraint gymassist_attendance_reminders_channel_check
      check (channel in ('whatsapp'));
  end if;

  if not exists (
    select 1 from pg_constraint
    where conname = 'gymassist_attendance_reminders_status_check'
  ) then
    alter table public.gymassist_attendance_reminders
      add constraint gymassist_attendance_reminders_status_check
      check (status in ('prepared', 'sent', 'failed', 'skipped'));
  end if;
end;
$$;

create or replace function public.gymassist_touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_gymassist_attendance_settings_updated_at on public.gymassist_attendance_settings;
create trigger trg_gymassist_attendance_settings_updated_at
  before update on public.gymassist_attendance_settings
  for each row execute function public.gymassist_touch_updated_at();

drop trigger if exists trg_gymassist_attendance_sessions_updated_at on public.gymassist_attendance_sessions;
create trigger trg_gymassist_attendance_sessions_updated_at
  before update on public.gymassist_attendance_sessions
  for each row execute function public.gymassist_touch_updated_at();

drop trigger if exists trg_gymassist_attendance_records_updated_at on public.gymassist_attendance_records;
create trigger trg_gymassist_attendance_records_updated_at
  before update on public.gymassist_attendance_records
  for each row execute function public.gymassist_touch_updated_at();

alter table public.gymassist_attendance_settings enable row level security;
alter table public.gymassist_attendance_sessions enable row level security;
alter table public.gymassist_attendance_records enable row level security;
alter table public.gymassist_attendance_reminders enable row level security;

revoke all on table
  public.gymassist_attendance_settings,
  public.gymassist_attendance_sessions,
  public.gymassist_attendance_records,
  public.gymassist_attendance_reminders
from anon, authenticated;

grant all on table
  public.gymassist_attendance_settings,
  public.gymassist_attendance_sessions,
  public.gymassist_attendance_records,
  public.gymassist_attendance_reminders
to service_role;

notify pgrst, 'reload schema';
