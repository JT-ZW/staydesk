begin;

create function public.staydesk_check_property_availability() returns trigger
language plpgsql set search_path = ''
as $$
declare
  previous jsonb := '[]'::jsonb;
begin
  if tg_op = 'UPDATE' then
    previous := old.data->'bookings';
    if previous is not distinct from new.data->'bookings' then return new; end if;
  end if;
  if exists (
    select 1
    from jsonb_array_elements(new.data->'bookings') with ordinality as candidate(entry,idx)
    join jsonb_array_elements(new.data->'bookings') with ordinality as confirmed(entry,idx)
      on candidate.idx <> confirmed.idx and candidate.entry->>'property' = confirmed.entry->>'property'
    where candidate.entry->>'status' is distinct from 'Cancelled'
      and confirmed.entry->>'status' = 'Confirmed'
      and (candidate.entry->>'start')::date < (confirmed.entry->>'end')::date
      and (confirmed.entry->>'start')::date < (candidate.entry->>'end')::date
      and not exists (
        select 1 from jsonb_array_elements(previous) as prior(entry)
        where prior.entry->>'id' = candidate.entry->>'id'
          and (prior.entry->>'property',coalesce(prior.entry->>'room',''),prior.entry->>'start',prior.entry->>'end',prior.entry->>'status')
            is not distinct from
              (candidate.entry->>'property',coalesce(candidate.entry->>'room',''),candidate.entry->>'start',candidate.entry->>'end',candidate.entry->>'status')
      )
  ) then
    raise exception 'This property already has a confirmed booking for those dates.' using errcode = '23P01';
  end if;
  return new;
end;
$$;
revoke all on function public.staydesk_check_property_availability() from public,anon,authenticated;
create trigger staydesk_check_property_availability before insert or update of data on public.staydesk_workspaces
for each row execute function public.staydesk_check_property_availability();

commit;
