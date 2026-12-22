-- One submission through the existing contact form delivers to both club contacts.
-- Keep the addresses server-side and leave the regular training route unchanged.
insert into public.contact_empfaenger (schluessel, bezeichnung, email, weitere_emails)
select 'torwarttage-2027', 'Anmeldung Nordstern Torwarttage 2027 · Stefan Gastaudo und Jugendleitung',
       keeper.email, array[youth.email]
from public.contact_empfaenger keeper
cross join public.contact_empfaenger youth
where keeper.schluessel = 'goalkeeping' and keeper.aktiv
  and youth.schluessel = 'youth-leadership' and youth.aktiv
  and lower(keeper.email) <> lower(youth.email)
on conflict (schluessel) do nothing;
