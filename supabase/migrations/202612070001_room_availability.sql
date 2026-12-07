begin;

create or replace function public.staydesk_check_property_availability() returns trigger
language plpgsql set search_path = ''
as $$
declare
  previous jsonb := '[]'::jsonb;
begin
  if tg_op = 'UPDATE' then
    previous := old.data->'bookings';
    if previous is not distinct from new.data->'bookings'
      and old.data->'properties' is not distinct from new.data->'properties' then return new; end if;
  end if;

  -- The workspace row serializes writes. Validate the complete proposed
  -- snapshot before using booking IDs to match allocations to the old row.
  if exists (
    select 1
    from jsonb_array_elements(new.data->'bookings') as booking(entry)
    group by booking.entry->>'id'
    having nullif(btrim(booking.entry->>'id'), '') is null or count(*) > 1
  ) then
    raise exception 'Each booking must have a unique ID.' using errcode = '23514';
  end if;

  if exists (
    select 1
    from jsonb_array_elements(new.data->'bookings') as booking(entry)
    where booking.entry->>'status' = 'Confirmed'
      and not exists (
        select 1 from jsonb_array_elements(new.data->'properties') as property(entry)
        where nullif(btrim(property.entry->>'id'), '') is not null
          and property.entry->>'id' = booking.entry->>'property'
      )
  ) then
    raise exception 'Each confirmed booking must reference a property in this workspace.' using errcode = '23514';
  end if;

  if exists (
    with proposed as (
      select entry->>'id' as id, entry->>'property' as property,
        coalesce(entry->>'room', '') as room, entry->>'status' as status,
        (entry->>'start')::date as check_in, (entry->>'end')::date as check_out
      from jsonb_array_elements(new.data->'bookings') as booking(entry)
    )
    select 1
    from proposed candidate
    join proposed confirmed on candidate.id <> confirmed.id
      and candidate.property = confirmed.property
      and (candidate.room = '' or confirmed.room = '' or candidate.room = confirmed.room)
      and candidate.check_in < confirmed.check_out
      and confirmed.check_in < candidate.check_out
    where candidate.status is distinct from 'Cancelled' and confirmed.status = 'Confirmed'
      and not exists (
        select 1 from jsonb_array_elements(previous) as prior(entry)
        where prior.entry->>'id' = candidate.id
          and (prior.entry->>'property', coalesce(prior.entry->>'room', ''),
            prior.entry->>'status', (prior.entry->>'start')::date, (prior.entry->>'end')::date)
          is not distinct from
            (candidate.property, candidate.room, candidate.status, candidate.check_in, candidate.check_out)
      )
  ) then
    raise exception 'The selected space overlaps a confirmed booking for those dates.' using errcode = '23P01';
  end if;
  return new;
end;
$$;
revoke all on function public.staydesk_check_property_availability() from public,anon,authenticated;

-- Also re-create the trigger when this patch is applied directly in SQL Editor.
drop trigger if exists staydesk_check_property_availability on public.staydesk_workspaces;
create trigger staydesk_check_property_availability before insert or update of data on public.staydesk_workspaces
for each row execute function public.staydesk_check_property_availability();

commit;
