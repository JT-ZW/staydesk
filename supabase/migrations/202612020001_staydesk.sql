begin;
create table public.staydesk_admins (
  user_id uuid primary key references auth.users(id) on delete cascade
);
create table public.staydesk_workspaces (
  id uuid primary key,
  enabled boolean not null default true,
  created_at timestamptz not null default now(),
  revision bigint not null default 0,
  data jsonb not null,
  activity jsonb not null default '[]'
);
create table public.staydesk_members (
  workspace_id uuid references public.staydesk_workspaces(id) on delete cascade,
  user_id uuid references auth.users(id) on delete cascade,
  primary key (workspace_id,user_id)
);
alter table public.staydesk_admins enable row level security;
alter table public.staydesk_workspaces enable row level security;
alter table public.staydesk_members enable row level security;
revoke all on public.staydesk_admins,public.staydesk_members,public.staydesk_workspaces from public,anon,authenticated;
grant select on public.staydesk_admins,public.staydesk_members,public.staydesk_workspaces to authenticated;
grant insert (id,data,activity) on public.staydesk_workspaces to authenticated;
grant update (data,enabled,activity) on public.staydesk_workspaces to authenticated;
create policy own_admin on public.staydesk_admins for select to authenticated using (user_id = (select auth.uid()));
create policy own_membership on public.staydesk_members for select to authenticated using (user_id = (select auth.uid()));
create policy read_workspace on public.staydesk_workspaces for select to authenticated using (
  exists (select from public.staydesk_admins)
  or (enabled and id in (select workspace_id from public.staydesk_members))
);
create policy add_workspace on public.staydesk_workspaces for insert to authenticated with check (
  exists (select from public.staydesk_admins)
);
create policy edit_workspace on public.staydesk_workspaces for update to authenticated
  using (exists (select from public.staydesk_admins) or (enabled and id in (select workspace_id from public.staydesk_members)))
  with check (exists (select from public.staydesk_admins) or (enabled and id in (select workspace_id from public.staydesk_members)));

create function public.staydesk_validate_workspace() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if (new.enabled is distinct from old.enabled or new.activity is distinct from old.activity)
      and not exists (select from public.staydesk_admins) then
      raise exception 'Only a platform administrator can manage workspace status or activity';
    end if;
    new.revision := old.revision + 1;
    if new.data is not distinct from old.data then return new; end if;
  end if;
  if jsonb_typeof(new.data->'settings') is distinct from 'object'
    or jsonb_typeof(new.data->'properties') is distinct from 'array'
    or jsonb_typeof(new.data->'guests') is distinct from 'array'
    or jsonb_typeof(new.data->'bookings') is distinct from 'array'
    or jsonb_typeof(new.data->'documents') is distinct from 'array' then
    raise exception 'Invalid workspace data';
  end if;
  if exists (
    select 1 from jsonb_array_elements(new.data->'bookings') as b(entry)
    where b.entry->>'start' is null or b.entry->>'end' is null
      or (b.entry->>'start')::date >= (b.entry->>'end')::date
  ) then raise exception 'Check-out must follow check-in'; end if;
  if exists (
    select 1
    from jsonb_array_elements(new.data->'bookings') with ordinality as a(entry,position)
    join jsonb_array_elements(new.data->'bookings') with ordinality as b(entry,position)
      on a.position < b.position and a.entry->>'property' = b.entry->>'property'
    where a.entry->>'status' = 'Confirmed' and b.entry->>'status' = 'Confirmed'
      and (coalesce(a.entry->>'room','') = '' or coalesce(b.entry->>'room','') = '' or a.entry->>'room' = b.entry->>'room')
      and (a.entry->>'start')::date < (b.entry->>'end')::date
      and (b.entry->>'start')::date < (a.entry->>'end')::date
  ) then raise exception 'Confirmed stays overlap for this accommodation'; end if;
  return new;
end;
$$;
revoke all on function public.staydesk_validate_workspace() from public,anon,authenticated;
create trigger staydesk_validate_workspace before insert or update on public.staydesk_workspaces
for each row execute function public.staydesk_validate_workspace();
commit;
