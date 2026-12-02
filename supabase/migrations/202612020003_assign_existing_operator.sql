begin;

create function public.staydesk_assign_operator(target_workspace uuid, target_email text)
returns text
language plpgsql security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or not exists (
    select 1 from public.staydesk_admins where user_id = auth.uid()
  ) then
    raise exception 'Only platform administrators can assign operators' using errcode = '42501';
  end if;
  if target_email is null or length(btrim(target_email)) > 254
    or btrim(target_email) !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$' then
    raise exception 'Enter a valid operator email' using errcode = '22023';
  end if;
  return public.staydesk_invite_membership(target_workspace,btrim(target_email),true);
end;
$$;
revoke all on function public.staydesk_assign_operator(uuid,text) from public,anon,authenticated;
grant execute on function public.staydesk_assign_operator(uuid,text) to authenticated;

commit;
