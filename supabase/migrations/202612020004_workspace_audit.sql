begin;

create table public.staydesk_audit (
  id bigint generated always as identity primary key,
  workspace_id uuid not null references public.staydesk_workspaces(id) on delete cascade,
  occurred_at timestamptz not null default now(),
  actor_id uuid,
  actor_email text,
  action text not null,
  subject_id text
);
create index staydesk_audit_workspace_latest on public.staydesk_audit(workspace_id,id desc);
alter table public.staydesk_audit enable row level security;
revoke all on public.staydesk_audit from public,anon,authenticated;
grant select on public.staydesk_audit to authenticated;
create policy audit_workspace_access on public.staydesk_audit for select to authenticated using (
  exists (select 1 from public.staydesk_admins a where a.user_id = (select auth.uid()))
  or exists (
    select 1 from public.staydesk_members m
    join public.staydesk_workspaces w on w.id = m.workspace_id and w.enabled
    where m.workspace_id = staydesk_audit.workspace_id and m.user_id = (select auth.uid())
  )
);

create function public.staydesk_audit_workspace_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  actor uuid := auth.uid();
  email text;
  category record;
  prior jsonb;
  current_value jsonb;
begin
  select u.email into email from auth.users u where u.id = actor;
  if tg_op = 'INSERT' then
    insert into public.staydesk_audit(workspace_id,actor_id,actor_email,action)
      values(new.id,actor,email,'Workspace created');
    return new;
  end if;
  if new.enabled is distinct from old.enabled then
    insert into public.staydesk_audit(workspace_id,actor_id,actor_email,action)
      values(new.id,actor,email,case when new.enabled then 'Workspace restored' else 'Workspace suspended' end);
  end if;
  if new.data is not distinct from old.data then return new; end if;
  if old.data->'settings' is distinct from new.data->'settings' then
    insert into public.staydesk_audit(workspace_id,actor_id,actor_email,action)
      values(new.id,actor,email,'Settings updated');
  end if;

  for category in select * from (values ('properties','Property','id'),('guests','Guest','id'),
    ('bookings','Booking','id'),('documents','Document','number')) as entries(bucket,label,key_name)
  loop
    prior := old.data->category.bucket;
    current_value := new.data->category.bucket;
    if prior is not distinct from current_value then continue; end if;
    insert into public.staydesk_audit(workspace_id,actor_id,actor_email,action,subject_id)
    select new.id,actor,email,category.label || case when previous.entry is null then
      case when category.bucket = 'documents' then ' issued' else ' created' end
      when present.entry is null then ' removed' else ' updated' end,
      coalesce(present.entry->>category.key_name,previous.entry->>category.key_name)
    from jsonb_array_elements(prior) previous(entry)
    full join jsonb_array_elements(current_value) present(entry)
      on previous.entry->>category.key_name = present.entry->>category.key_name
    where (case when category.bucket = 'bookings' then previous.entry - 'payments' else previous.entry end)
      is distinct from (case when category.bucket = 'bookings' then present.entry - 'payments' else present.entry end);
  end loop;

  if old.data->'bookings' is distinct from new.data->'bookings' then
    if exists (
      select 1 from jsonb_array_elements(new.data->'bookings') booking(entry)
      cross join lateral jsonb_array_elements(coalesce(booking.entry->'payments','[]'::jsonb)) payment(entry)
      group by booking.entry->>'id'
      having sum((payment.entry->>'amount')::numeric) < 0
    ) then raise exception 'Refunds cannot exceed payments received'; end if;

    insert into public.staydesk_audit(workspace_id,actor_id,actor_email,action,subject_id)
    select new.id,actor,email,case when (payment.entry->>'amount')::numeric < 0 then 'Refund recorded' else 'Payment recorded' end, booking.entry->>'id'
    from jsonb_array_elements(new.data->'bookings') booking(entry)
    cross join lateral jsonb_array_elements(coalesce(booking.entry->'payments','[]'::jsonb)) payment(entry)
    where not exists (
      select 1 from jsonb_array_elements(old.data->'bookings') prior_booking(entry)
      cross join lateral jsonb_array_elements(coalesce(prior_booking.entry->'payments','[]'::jsonb)) prior_payment(entry)
      where prior_booking.entry->>'id' = booking.entry->>'id' and prior_payment.entry = payment.entry
    );
  end if;
  return new;
end;
$$;
revoke all on function public.staydesk_audit_workspace_change() from public,anon,authenticated;
create trigger staydesk_audit_workspace_change after insert or update on public.staydesk_workspaces
for each row execute function public.staydesk_audit_workspace_change();

create function public.staydesk_audit_membership_change() returns trigger
language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.staydesk_audit(workspace_id,actor_id,actor_email,action,subject_id)
    values(new.workspace_id,auth.uid(),(select email from auth.users where id = auth.uid()),
      'Operator assigned',new.user_id::text);
  return new;
end;
$$;
revoke all on function public.staydesk_audit_membership_change() from public,anon,authenticated;
create trigger staydesk_audit_membership_change after insert on public.staydesk_members
for each row execute function public.staydesk_audit_membership_change();

commit;
