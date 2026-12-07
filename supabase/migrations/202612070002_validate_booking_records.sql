begin;

create function public.staydesk_validate_booking_records() returns trigger
language plpgsql set search_path = '' as $$
declare
  previous jsonb := '[]'::jsonb;
begin
  if tg_op = 'UPDATE' then
    previous := old.data->'bookings';
    if previous is not distinct from new.data->'bookings'
      and old.data->'properties' is not distinct from new.data->'properties' then return new; end if;
  end if;

  if exists (
    select 1 from jsonb_array_elements(new.data->'bookings') b(entry)
    where b.entry->>'status' in ('Confirmed', 'Tentative', 'Enquiry')
      and not exists (
        select 1 from jsonb_array_elements(new.data->'properties') p(entry)
        where p.entry->>'id' = b.entry->>'property'
          and case when coalesce(b.entry->>'room', '') = ''
            then p.entry->>'mode' in ('Both', 'Whole unit')
            else p.entry->>'mode' in ('Both', 'Rooms')
              and exists (
                select 1 from jsonb_array_elements_text(p.entry->'rooms') r(name)
                where r.name = b.entry->>'room'
              )
          end
      )
  ) then
    raise exception 'Choose a bookable space at a property in this workspace.' using errcode = '23514';
  end if;

  -- Revalidate financial changes, while allowing unrelated edits to legacy stays.
  if exists (
    select 1
    from jsonb_array_elements(new.data->'bookings') b(entry)
    left join lateral (
      select entry from jsonb_array_elements(previous) old_booking(entry)
      where entry->>'id' = b.entry->>'id' limit 1
    ) prior on true
    cross join lateral (
      select coalesce(sum((entry->>'amount')::numeric),0) as net
      from jsonb_array_elements(coalesce(b.entry->'payments','[]'::jsonb)) payment(entry)
    ) payments
    where (b.entry->'total', b.entry->'payments') is distinct from (prior.entry->'total', prior.entry->'payments')
      and (jsonb_typeof(b.entry->'total') is distinct from 'number'
        or (b.entry->>'total')::numeric < 0 or payments.net > (b.entry->>'total')::numeric)
  ) then
    raise exception 'The booking total must be non-negative and cover payments already recorded.' using errcode = '23514';
  end if;

  return new;
end;
$$;
revoke all on function public.staydesk_validate_booking_records() from public, anon, authenticated;
create trigger staydesk_validate_booking_records before insert or update of data on public.staydesk_workspaces
for each row execute function public.staydesk_validate_booking_records();

commit;
