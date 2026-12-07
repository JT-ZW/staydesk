begin;

create view public.staydesk_bookings with (security_invoker = true) as
select w.id as workspace_id, entry->>'id' as id, entry->>'guest' as guest_id,
       entry->>'property' as property_id, entry->>'room' as room,
       entry->>'start' as check_in, entry->>'end' as check_out, entry->>'status' as status,
       entry->'total' as total, entry->>'currency' as currency, entry->>'updatedAt' as updated_at
from public.staydesk_workspaces w
cross join lateral jsonb_array_elements(w.data->'bookings') as booking(entry);

create view public.staydesk_guests with (security_invoker = true) as
select w.id as workspace_id, entry->>'id' as id, entry->>'name' as name,
       entry->>'email' as email, entry->>'phone' as phone
from public.staydesk_workspaces w
cross join lateral jsonb_array_elements(w.data->'guests') as guest(entry);

create view public.staydesk_properties with (security_invoker = true) as
select w.id as workspace_id, entry->>'id' as id, entry->>'name' as name,
       entry->>'mode' as mode, entry->'rooms' as rooms
from public.staydesk_workspaces w
cross join lateral jsonb_array_elements(w.data->'properties') as property(entry);

revoke all on public.staydesk_bookings, public.staydesk_guests, public.staydesk_properties from public, anon, authenticated;
grant select on public.staydesk_bookings, public.staydesk_guests, public.staydesk_properties to authenticated;

create function public.staydesk_stamp_booking_updates() returns trigger
language plpgsql set search_path = '' as $$
declare
  stamped jsonb;
begin
  if old.data->'bookings' is not distinct from new.data->'bookings' then return new; end if;

  select coalesce(jsonb_agg(
    case
      when prior.entry is null then current.entry - 'updatedAt'
      when (prior.entry - 'updatedAt' - 'payments') is distinct from (current.entry - 'updatedAt' - 'payments')
        then jsonb_set(current.entry, '{updatedAt}', to_jsonb(statement_timestamp()))
      when prior.entry ? 'updatedAt' then jsonb_set(current.entry, '{updatedAt}', prior.entry->'updatedAt')
      else current.entry - 'updatedAt'
    end order by current.position
  ), '[]'::jsonb) into stamped
  from jsonb_array_elements(new.data->'bookings') with ordinality as current(entry, position)
  left join lateral (
    select entry from jsonb_array_elements(old.data->'bookings') as booking(entry)
    where entry->>'id' = current.entry->>'id'
    limit 1
  ) prior on true;

  new.data := jsonb_set(new.data, '{bookings}', stamped);
  return new;
end;
$$;
revoke all on function public.staydesk_stamp_booking_updates() from public, anon, authenticated;
create trigger staydesk_stamp_booking_updates before update of data on public.staydesk_workspaces
for each row execute function public.staydesk_stamp_booking_updates();

commit;
