begin;

create table public.staydesk_session_activity (
  session_id uuid primary key references auth.sessions(id) on delete cascade,
  last_activity timestamptz not null,
  ended boolean not null default false
);
alter table public.staydesk_session_activity enable row level security;
revoke all on public.staydesk_session_activity from public,anon,authenticated;

create function public.staydesk_session_expiry() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select a.last_activity + interval '15 minutes'
  from public.staydesk_session_activity a
  join auth.sessions s on s.id = a.session_id
  where s.id = (auth.jwt()->>'session_id')::uuid and s.user_id = auth.uid()
    and not a.ended and a.last_activity > statement_timestamp() - interval '15 minutes'
$$;

create function public.staydesk_touch_session() returns timestamptz
language sql security definer set search_path = '' as $$
  insert into public.staydesk_session_activity as activity(session_id,last_activity)
  select s.id,statement_timestamp() from auth.sessions s
  where s.id = (auth.jwt()->>'session_id')::uuid and s.user_id = auth.uid()
    and (s.created_at > statement_timestamp() - interval '15 minutes'
      or exists (select 1 from public.staydesk_session_activity a where a.session_id = s.id))
  on conflict (session_id) do update set last_activity = greatest(activity.last_activity,excluded.last_activity)
    where not activity.ended and activity.last_activity > excluded.last_activity - interval '15 minutes'
  returning last_activity + interval '15 minutes'
$$;

create function public.staydesk_end_session() returns void
language sql security definer set search_path = '' as $$
  update public.staydesk_session_activity set ended = true
  where session_id = (auth.jwt()->>'session_id')::uuid
    and exists (select 1 from auth.sessions s where s.id = session_id and s.user_id = auth.uid())
$$;

revoke all on function public.staydesk_session_expiry(), public.staydesk_touch_session(), public.staydesk_end_session()
  from public,anon,authenticated;
grant execute on function public.staydesk_session_expiry(), public.staydesk_touch_session(), public.staydesk_end_session()
  to authenticated;

create policy active_session on public.staydesk_workspaces as restrictive to authenticated
  using ((select public.staydesk_session_expiry()) is not null);
create policy active_session on public.staydesk_admins as restrictive to authenticated
  using ((select public.staydesk_session_expiry()) is not null);
create policy active_session on public.staydesk_members as restrictive to authenticated
  using ((select public.staydesk_session_expiry()) is not null);
create policy active_session on public.staydesk_audit as restrictive to authenticated
  using ((select public.staydesk_session_expiry()) is not null);

create or replace function public.staydesk_assign_operator(target_workspace uuid,target_email text)
returns text language plpgsql security definer set search_path = '' as $$
begin
  if public.staydesk_session_expiry() is null or not exists (
    select 1 from public.staydesk_admins where user_id = auth.uid()
  ) then
    raise exception 'Only platform administrators with active sessions can assign operators' using errcode = '42501';
  end if;
  if target_email is null or length(btrim(target_email)) > 254
    or btrim(target_email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid operator email' using errcode = '22023';
  end if;
  return public.staydesk_invite_membership(target_workspace,btrim(target_email),true);
end;
$$;

commit;
