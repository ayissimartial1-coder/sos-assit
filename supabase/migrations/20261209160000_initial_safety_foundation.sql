create extension if not exists pgcrypto with schema extensions;
create extension if not exists postgis with schema extensions;

create type public.app_role as enum ('user', 'responder', 'org_admin', 'platform_admin');
create type public.alert_status as enum (
  'received',
  'acknowledged',
  'assigned',
  'dispatch_confirmed',
  'resolved',
  'cancelled'
);

create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  display_name text not null default '',
  phone text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  country_code char(2) not null default 'CM',
  active boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.organization_memberships (
  organization_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references public.profiles (id) on delete cascade,
  role public.app_role not null check (role in ('responder', 'org_admin')),
  active boolean not null default false,
  created_at timestamptz not null default now(),
  primary key (organization_id, user_id)
);

create table public.emergency_categories (
  id text primary key,
  label text not null,
  priority smallint not null check (priority between 1 and 5),
  active boolean not null default true
);

insert into public.emergency_categories (id, label, priority) values
  ('general', 'General emergency', 1),
  ('medical', 'Medical emergency', 1),
  ('physical_assault', 'Physical assault', 1),
  ('personal_safety', 'Personal safety threat', 1),
  ('stalking', 'Stalking or being followed', 2),
  ('domestic_violence', 'Domestic violence', 1),
  ('sexual_harassment', 'Sexual harassment', 2);

create table public.trusted_contacts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  display_name text not null,
  phone text not null,
  notify_on_sos boolean not null default false,
  created_at timestamptz not null default now()
);

create table public.alerts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete restrict,
  organization_id uuid references public.organizations (id) on delete restrict,
  category_id text not null references public.emergency_categories (id),
  status public.alert_status not null default 'received',
  location extensions.geography(point, 4326),
  location_accuracy_m double precision check (location_accuracy_m is null or location_accuracy_m >= 0),
  location_captured_at timestamptz,
  idempotency_key uuid not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, idempotency_key),
  check ((location is null) = (location_captured_at is null))
);

create index alerts_created_at_idx on public.alerts (created_at desc);
create index alerts_location_idx on public.alerts using gist (location);

create table public.alert_events (
  id bigint generated always as identity primary key,
  alert_id uuid not null references public.alerts (id) on delete restrict,
  actor_id uuid references public.profiles (id) on delete set null,
  event_type text not null,
  status public.alert_status,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index alert_events_alert_created_idx on public.alert_events (alert_id, created_at);

create or replace function public.is_active_responder_for(target_alert uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.alerts a
    join public.organizations o on o.active
    join public.organization_memberships m
      on m.organization_id = a.organization_id
     and m.organization_id = o.id
     and m.user_id = (select auth.uid())
     and m.active
     and m.role in ('responder', 'org_admin')
    where a.id = target_alert
  );
$$;

create or replace function public.request_sos(
  p_category_id text,
  p_idempotency_key uuid,
  p_latitude double precision default null,
  p_longitude double precision default null,
  p_accuracy_m double precision default null,
  p_location_captured_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_alert_id uuid;
begin
  if v_user_id is null then
    raise exception 'Authentication required' using errcode = '28000';
  end if;

  if p_idempotency_key is null then
    raise exception 'Idempotency key is required' using errcode = '22023';
  end if;

  if (p_latitude is null) <> (p_longitude is null)
     or (p_latitude is null) <> (p_location_captured_at is null) then
    raise exception 'Location coordinates and capture time must be provided together' using errcode = '22023';
  end if;

  if p_latitude is not null and (p_latitude not between -90 and 90 or p_longitude not between -180 and 180) then
    raise exception 'Invalid coordinates' using errcode = '22023';
  end if;

  if p_accuracy_m is not null and p_accuracy_m < 0 then
    raise exception 'Invalid location accuracy' using errcode = '22023';
  end if;

  if not exists (
    select 1 from public.emergency_categories c
    where c.id = p_category_id and c.active
  ) then
    raise exception 'Unknown or inactive emergency category' using errcode = '22023';
  end if;

  insert into public.alerts (
    user_id, category_id, idempotency_key, location, location_accuracy_m, location_captured_at
  )
  values (
    v_user_id,
    p_category_id,
    p_idempotency_key,
    case when p_latitude is null then null
      else extensions.st_setsrid(extensions.st_makepoint(p_longitude, p_latitude), 4326)::extensions.geography
    end,
    p_accuracy_m,
    p_location_captured_at
  )
  on conflict (user_id, idempotency_key) do nothing
  returning id into v_alert_id;

  if v_alert_id is null then
    select a.id into v_alert_id
    from public.alerts a
    where a.user_id = v_user_id and a.idempotency_key = p_idempotency_key;
    return v_alert_id;
  end if;

  insert into public.alert_events (alert_id, actor_id, event_type, status)
  values (v_alert_id, v_user_id, 'created', 'received');

  return v_alert_id;
end;
$$;

create or replace function public.update_alert_status(
  p_alert_id uuid,
  p_status public.alert_status
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_user_id uuid := auth.uid();
  v_current_status public.alert_status;
begin
  if v_user_id is null or not public.is_active_responder_for(p_alert_id) then
    raise exception 'Not authorized to update this alert' using errcode = '42501';
  end if;

  if p_status not in ('acknowledged', 'assigned', 'dispatch_confirmed', 'resolved') then
    raise exception 'Unsupported responder status' using errcode = '22023';
  end if;

  select a.status into v_current_status
  from public.alerts a
  where a.id = p_alert_id
  for update;

  if v_current_status is null or v_current_status in ('resolved', 'cancelled') then
    raise exception 'Alert is not active' using errcode = '22023';
  end if;

  if not (
    (v_current_status = 'received' and p_status = 'acknowledged')
    or (v_current_status = 'acknowledged' and p_status = 'assigned')
    or (v_current_status = 'assigned' and p_status = 'dispatch_confirmed')
    or (v_current_status = 'dispatch_confirmed' and p_status = 'resolved')
  ) then
    raise exception 'Invalid alert status transition' using errcode = '22023';
  end if;

  update public.alerts set status = p_status, updated_at = now()
  where id = p_alert_id;

  insert into public.alert_events (alert_id, actor_id, event_type, status)
  values (p_alert_id, v_user_id, 'status_changed', p_status);
end;
$$;

alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_memberships enable row level security;
alter table public.emergency_categories enable row level security;
alter table public.trusted_contacts enable row level security;
alter table public.alerts enable row level security;
alter table public.alert_events enable row level security;

create policy "Profiles readable by owner" on public.profiles
  for select to authenticated using (id = (select auth.uid()));
create policy "Profiles insertable by owner" on public.profiles
  for insert to authenticated with check (id = (select auth.uid()));
create policy "Profiles updateable by owner" on public.profiles
  for update to authenticated using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "Categories readable by authenticated users" on public.emergency_categories
  for select to authenticated using (active);

create policy "Organizations visible to active members" on public.organizations
  for select to authenticated using (
    exists (
      select 1 from public.organization_memberships m
      where m.organization_id = id and m.user_id = (select auth.uid()) and m.active
    )
  );
create policy "Memberships visible to self" on public.organization_memberships
  for select to authenticated using (user_id = (select auth.uid()) and active);

create policy "Contacts managed by owner" on public.trusted_contacts
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy "Alerts visible to owner or active responder" on public.alerts
  for select to authenticated
  using (user_id = (select auth.uid()) or public.is_active_responder_for(id));

create policy "Alert events visible to owner or active responder" on public.alert_events
  for select to authenticated
  using (
    exists (
      select 1 from public.alerts a
      where a.id = alert_id
        and (a.user_id = (select auth.uid()) or public.is_active_responder_for(a.id))
    )
  );

revoke all on function public.request_sos(text, uuid, double precision, double precision, double precision, timestamptz) from public;
grant execute on function public.request_sos(text, uuid, double precision, double precision, double precision, timestamptz) to authenticated;
revoke all on function public.update_alert_status(uuid, public.alert_status) from public;
grant execute on function public.update_alert_status(uuid, public.alert_status) to authenticated;
revoke all on function public.is_active_responder_for(uuid) from public;
grant execute on function public.is_active_responder_for(uuid) to authenticated;
revoke all on function public.handle_new_user() from public;

grant select, insert, update on public.profiles to authenticated;
grant select on public.organizations, public.organization_memberships, public.emergency_categories to authenticated;
grant select, insert, update, delete on public.trusted_contacts to authenticated;
grant select on public.alerts, public.alert_events to authenticated;
