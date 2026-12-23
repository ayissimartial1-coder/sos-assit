-- DEVELOPMENT ONLY. Run manually in the development project's SQL Editor.
-- This does not belong in migrations and must not be used in production.
-- Replace all three NULL values below with UUIDs before running.
-- If the responder and alert owner use the same test account, use the same
-- profile UUID for both variables.
do $$
declare
  v_organization_id constant uuid := '00000000-0000-4000-8000-000000000042';
  v_responder_user_id uuid := null;
  v_alert_owner_user_id uuid := null;
  v_alert_id uuid := null;
  v_rows_updated integer;
begin
  if v_responder_user_id is null or v_alert_owner_user_id is null or v_alert_id is null then
    raise exception 'Set the responder UUID, alert owner UUID, and test alert UUID before running';
  end if;

  if not exists (
    select 1 from public.profiles p where p.id = v_responder_user_id
  ) then
    raise exception 'Responder UUID does not belong to an existing profile';
  end if;

  if not exists (
    select 1
    from public.alerts a
    where a.id = v_alert_id
      and a.user_id = v_alert_owner_user_id
      and a.status = 'received'
      and a.organization_id is null
  ) then
    raise exception 'Alert must be an unassigned received alert owned by the specified test user';
  end if;

  insert into public.organizations (id, name, country_code, active)
  values (v_organization_id, 'SOS Development Test Organization', 'CM', true)
  on conflict (id) do update
    set name = excluded.name,
        country_code = excluded.country_code,
        active = true;

  insert into public.organization_memberships (organization_id, user_id, role, active)
  values (v_organization_id, v_responder_user_id, 'org_admin', true)
  on conflict (organization_id, user_id) do update
    set role = excluded.role,
        active = true;

  update public.alerts
  set organization_id = v_organization_id,
      updated_at = now()
  where id = v_alert_id
    and user_id = v_alert_owner_user_id
    and status = 'received'
    and organization_id is null;

  get diagnostics v_rows_updated = row_count;
  if v_rows_updated <> 1 then
    raise exception 'Expected to route exactly one test alert; routed %', v_rows_updated;
  end if;

  insert into public.alert_events (alert_id, actor_id, event_type, status, details)
  values (
    v_alert_id,
    v_responder_user_id,
    'development_test_routed',
    'received',
    jsonb_build_object('organization_id', v_organization_id)
  );
end;
$$;
