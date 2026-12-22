-- Keep only a reference to the original registration. Each day has its own queue.
create table public.torwarttage_2027_waitlist (
  inquiry_id uuid not null references public.contact_anfragen(id) on delete cascade,
  mode text not null check (mode in ('live', 'test')),
  camp_day text not null check (camp_day in ('basic', 'top')),
  queue_order bigint generated always as identity,
  primary key (inquiry_id, camp_day)
);
create unique index torwarttage_2027_queue
  on public.torwarttage_2027_waitlist (mode, camp_day, queue_order);
alter table public.torwarttage_2027_waitlist enable row level security;
revoke all on public.torwarttage_2027_waitlist from public, anon, authenticated, service_role;
revoke all on sequence public.torwarttage_2027_waitlist_queue_order_seq from public, anon, authenticated;
create policy torwarttage_waitlist_server_only on public.torwarttage_2027_waitlist
  for all to service_role using (true) with check (true);
grant select, insert, delete on public.torwarttage_2027_waitlist to service_role;

-- A cancellation leaves the seat for the club to offer to the first child in line.
create or replace function public.get_torwarttage_2027_availability(p_mode text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  select jsonb_build_object(
    'basic', count(*) filter (where camp_day = 'basic') < 10 and not exists (
      select 1 from public.torwarttage_2027_waitlist where mode = p_mode and camp_day = 'basic'
    ),
    'top', count(*) filter (where camp_day = 'top') < 10 and not exists (
      select 1 from public.torwarttage_2027_waitlist where mode = p_mode and camp_day = 'top'
    )
  ) from public.torwarttage_2027_slots where mode = p_mode;
$$;

create or replace function public.submit_torwarttage_2027(p_contact jsonb, p_days text, p_mode text)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  inquiry uuid;
  requested text;
  free_seat smallint;
  available jsonb;
  allocations jsonb := '{}'::jsonb;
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

  available := public.get_torwarttage_2027_availability(p_mode);
  foreach requested in array array['basic','top'] loop
    continue when p_days <> 'both' and p_days <> requested;
    if (available->>requested)::boolean then
      select min(n) into free_seat from generate_series(1,10) n
      where not exists (
        select 1 from public.torwarttage_2027_slots
        where mode = p_mode and camp_day = requested and seat = n
      );
      insert into public.torwarttage_2027_slots (inquiry_id, mode, camp_day, seat)
      values (inquiry, p_mode, requested, free_seat);
      allocations := allocations || jsonb_build_object(requested, 'reserved');
    else
      insert into public.torwarttage_2027_waitlist (inquiry_id, mode, camp_day)
      values (inquiry, p_mode, requested);
      allocations := allocations || jsonb_build_object(requested, 'waiting');
    end if;
  end loop;
  return jsonb_build_object('id', inquiry, 'allocations', allocations);
end;
$$;

revoke execute on function public.get_torwarttage_2027_availability(text),
  public.submit_torwarttage_2027(jsonb,text,text) from public, anon, authenticated;
grant execute on function public.get_torwarttage_2027_availability(text),
  public.submit_torwarttage_2027(jsonb,text,text) to service_role;
