begin;

create table public.staydesk_calendar_connections (
  user_id uuid primary key references auth.users on delete cascade,
  workspace_id uuid not null references public.staydesk_workspaces on delete cascade,
  calendar_id text not null,
  encrypted_token text not null,
  timezone text not null,
  reminder_minutes integer not null check (reminder_minutes between 0 and 40320),
  events jsonb not null default '{}',
  synced_revision bigint,
  synced_at timestamptz,
  next_sync timestamptz not null default now(),
  lease_id uuid,
  lease_until timestamptz,
  status text not null default 'pending' check (status in ('pending','synced','reconnect','access_removed'))
);

create table public.staydesk_calendar_oauth (
  state text primary key,
  user_id uuid not null unique references auth.users on delete cascade,
  workspace_id uuid not null references public.staydesk_workspaces on delete cascade,
  verifier text not null,
  timezone text not null,
  reminder_minutes integer not null check (reminder_minutes between 0 and 40320),
  expires_at timestamptz not null default now()+interval '10 minutes'
);

alter table public.staydesk_calendar_connections enable row level security;
alter table public.staydesk_calendar_oauth enable row level security;
revoke all on public.staydesk_calendar_connections,public.staydesk_calendar_oauth from public,anon,authenticated;
grant select,insert,update,delete on public.staydesk_calendar_connections,public.staydesk_calendar_oauth to service_role;
grant select (id,enabled,revision,data) on public.staydesk_workspaces to service_role;
grant select (user_id) on public.staydesk_admins to service_role;
grant select (workspace_id,user_id) on public.staydesk_members to service_role;

create function public.staydesk_claim_calendar_sync() returns setof public.staydesk_calendar_connections
language sql set search_path = '' as $$
  with next_connection as (
    select user_id from public.staydesk_calendar_connections
    where status in ('pending','synced') and next_sync <= now()
      and (lease_until is null or lease_until < now())
    order by next_sync,user_id for update skip locked limit 1
  )
  update public.staydesk_calendar_connections c
  set lease_id = gen_random_uuid(), lease_until = now()+interval '3 minutes'
  from next_connection n where n.user_id = c.user_id
  returning c.*;
$$;
revoke all on function public.staydesk_claim_calendar_sync() from public,anon,authenticated;
grant execute on function public.staydesk_claim_calendar_sync() to service_role;

commit;
