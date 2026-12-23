-- DEVELOPMENT ONLY. Run manually in the SOS-ASSISTANCE-DEV SQL Editor.
-- Never run this script in production. It creates one fake alert and
-- activates only the test user whose email is entered below.
do $$
declare
  v_test_email text := 'ayissimartial1@gmail.com';
  v_organization_id constant uuid := '00000000-0000-4000-8000-000000000042';
  v_alert_key constant uuid := '00000000-0000-4000-8000-000000000043';
  v_user_id uuid;
  v_alert_id uuid;
  v_alert_status public.alert_status;
  v_alert_organization_id uuid;
  v_created boolean := false;
begin
  if v_test_email = 'REPLACE_WITH_THE_EMAIL_YOU_USED_TO_SIGN_IN' then
    raise exception 'Replace v_test_email with your development test account email';
  end if;

  select p.id into v_user_id
  from auth.users u
  join public.profiles p on p.id = u.id
  where lower(u.email) = lower(v_test_email);

  if v_user_id is null then
    raise exception 'No authenticated profile found for the supplied test email';
  end if;

  insert into public.organizations (id, name, country_code, active)
  values (v_organization_id, 'SOS Development Test Organization', 'CM', true)
  on conflict (id) do update
    set name = excluded.name,
        country_code = excluded.country_code,
        active = true;

  insert into public.organization_memberships (organization_id, user_id, role, active)
  values (v_organization_id, v_user_id, 'responder', true)
  on conflict (organization_id, user_id) do update
    set role = excluded.role,
        active = true;

  insert into public.alerts (
    user_id, organization_id, category_id, status, idempotency_key
  )
  values (
    v_user_id, v_organization_id, 'general', 'received', v_alert_key
  )
  on conflict (user_id, idempotency_key) do nothing
  returning id into v_alert_id;

  if v_alert_id is not null then
    v_created := true;
  else
    select a.id, a.status, a.organization_id
    into v_alert_id, v_alert_status, v_alert_organization_id
    from public.alerts a
    where a.user_id = v_user_id and a.idempotency_key = v_alert_key;

    if v_alert_status <> 'received' or v_alert_organization_id <> v_organization_id then
      raise exception 'The existing test alert is no longer an unmodified received alert';
    end if;
  end if;

  if v_created then
    insert into public.alert_events (alert_id, actor_id, event_type, status, details)
    values (
      v_alert_id,
      v_user_id,
      'development_test_created_and_routed',
      'received',
      jsonb_build_object('test_only', true, 'organization_id', v_organization_id)
    );
  end if;
end;
$$;
