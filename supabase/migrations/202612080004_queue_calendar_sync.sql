begin;

create function public.staydesk_queue_calendar_sync() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  update public.staydesk_calendar_connections
    set status = 'pending', next_sync = statement_timestamp()
    where workspace_id = new.id and status in ('pending','synced');
  return new;
end;
$$;
revoke all on function public.staydesk_queue_calendar_sync() from public,anon,authenticated;

create trigger staydesk_queue_calendar_sync after update of data on public.staydesk_workspaces
for each row when (old.data is distinct from new.data)
execute function public.staydesk_queue_calendar_sync();

update public.staydesk_calendar_connections
set reminder_minutes = 1440, synced_revision = null,
    status = case when status = 'synced' then 'pending' else status end,
    next_sync = statement_timestamp();
alter table public.staydesk_calendar_connections alter column reminder_minutes set default 1440;

commit;
