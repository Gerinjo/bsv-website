-- Only immediately bookable seats count. A cancellation is held for the queue.
-- Keep the booleans consumed by submit_torwarttage_2027 and older clients.
create or replace function public.get_torwarttage_2027_availability(p_mode text)
returns jsonb language sql stable security invoker set search_path = '' as $$
  with free as (
    select
      case when exists (
        select 1 from public.torwarttage_2027_waitlist where mode = p_mode and camp_day = 'basic'
      ) then 0 else 10 - count(*) filter (where camp_day = 'basic') end as basic,
      case when exists (
        select 1 from public.torwarttage_2027_waitlist where mode = p_mode and camp_day = 'top'
      ) then 0 else 10 - count(*) filter (where camp_day = 'top') end as top
    from public.torwarttage_2027_slots where mode = p_mode
  )
  select jsonb_build_object(
    'basic', basic > 0, 'top', top > 0,
    'remaining', jsonb_build_object('basic', basic, 'top', top)
  ) from free;
$$;

revoke execute on function public.get_torwarttage_2027_availability(text) from public, anon, authenticated;
grant execute on function public.get_torwarttage_2027_availability(text) to service_role;
