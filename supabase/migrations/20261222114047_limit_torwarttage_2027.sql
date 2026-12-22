-- One seat per child and day. No additional copy of the contact or child data.
create table public.torwarttage_2027_slots (
  inquiry_id uuid not null references public.contact_anfragen(id) on delete cascade,
  mode text not null check (mode in ('live', 'test')),
  camp_day text not null check (camp_day in ('basic', 'top')),
  seat smallint not null check (seat between 1 and 10),
  primary key (mode, camp_day, seat),
  unique (inquiry_id, camp_day)
);
alter table public.torwarttage_2027_slots enable row level security;
revoke all on public.torwarttage_2027_slots from public, anon, authenticated, service_role;
create policy torwarttage_server_only on public.torwarttage_2027_slots
  for all to service_role using (true) with check (true);
grant select, insert, delete on public.torwarttage_2027_slots to service_role;

create function public.get_torwarttage_2027_availability(p_mode text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'basic', count(*) filter (where camp_day = 'basic') < 10,
    'top', count(*) filter (where camp_day = 'top') < 10
  ) from public.torwarttage_2027_slots where mode = p_mode;
$$;

create function public.submit_torwarttage_2027(p_contact jsonb, p_days text, p_mode text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  inquiry uuid;
  requested text;
  free_seat smallint;
begin
  if p_mode is null or p_mode not in ('live', 'test')
    or p_days is null or p_days not in ('basic', 'top', 'both')
    or p_contact->>'thema' is distinct from 'torwarttage-2027'
    or p_contact->>'routing_schluessel' is distinct from 'torwarttage-2027' then
    raise exception 'Invalid Torwarttage registration' using errcode = '22023';
  end if;

  -- Serialize the two small groups together so a double booking succeeds or rolls back as a unit.
  perform pg_advisory_xact_lock(hashtext('torwarttage-2027'), hashtext(p_mode));
  insert into public.contact_anfragen (
    thema, routing_schluessel, anfrageart, empfaenger_email, empfaenger_emails,
    vorname, nachname, email, telefon, nachricht, datenschutz_bestaetigt, mail_modus
  )
  select thema, routing_schluessel, 'kontakt', empfaenger_email, empfaenger_emails,
    vorname, nachname, email, telefon, nachricht, datenschutz_bestaetigt, p_mode
  from jsonb_populate_record(null::public.contact_anfragen, p_contact)
  returning id into inquiry;

  foreach requested in array array['basic','top'] loop
    continue when p_days <> 'both' and p_days <> requested;
    select min(n) into free_seat from generate_series(1,10) n
    where not exists (
      select 1 from public.torwarttage_2027_slots
      where mode = p_mode and camp_day = requested and seat = n
    );
    if free_seat is null then
      raise exception 'TORWARTTAGE_FULL:%', requested;
    end if;
    insert into public.torwarttage_2027_slots (inquiry_id, mode, camp_day, seat)
    values (inquiry, p_mode, requested, free_seat);
  end loop;
  return jsonb_build_object('id', inquiry);
end;
$$;

revoke execute on function public.get_torwarttage_2027_availability(text),
  public.submit_torwarttage_2027(jsonb,text,text) from public, anon, authenticated;
grant execute on function public.get_torwarttage_2027_availability(text),
  public.submit_torwarttage_2027(jsonb,text,text) to service_role;
