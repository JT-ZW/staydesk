begin;

create function public.staydesk_invite_membership(target_workspace uuid, target_email text, apply_membership boolean)
returns text
language plpgsql security definer
set search_path = ''
as $$
declare
  operator_id uuid;
begin
  perform 1 from public.staydesk_workspaces where id = target_workspace and enabled for share;
  if not found then return 'unavailable'; end if;

  select id into operator_id from auth.users
  where lower(email) = lower(target_email) and is_sso_user is false;
  if operator_id is null then return 'missing'; end if;
  perform pg_advisory_xact_lock(hashtextextended(operator_id::text,0));
  if exists (select from public.staydesk_admins where user_id = operator_id) then return 'administrator'; end if;
  if exists (select from public.staydesk_members where user_id = operator_id and workspace_id <> target_workspace) then
    return 'other_workspace';
  end if;
  if exists (select from public.staydesk_members where user_id = operator_id and workspace_id = target_workspace) then
    return 'already_assigned';
  end if;

  if apply_membership then
    insert into public.staydesk_members (workspace_id,user_id) values (target_workspace,operator_id)
    on conflict do nothing;
    return 'assigned';
  end if;
  return 'existing';
end;
$$;
revoke all on function public.staydesk_invite_membership(uuid,text,boolean) from public,anon,authenticated;
grant execute on function public.staydesk_invite_membership(uuid,text,boolean) to service_role;

grant select on public.staydesk_admins to service_role;
commit;
