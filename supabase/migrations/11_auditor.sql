-- Auditor role: can read the business, cannot change anything. Run once in Supabase > SQL Editor, after 9 and 10.
alter table public.memberships drop constraint if exists memberships_role_check;
alter table public.memberships add constraint memberships_role_check check (role in ('owner', 'staff', 'auditor'));

create or replace function public.audited_business_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select business_id from public.memberships where user_id = auth.uid() and role = 'auditor'
$$;
revoke all on function public.audited_business_ids() from public;
grant execute on function public.audited_business_ids() to authenticated;

-- "restrictive" policies are applied ON TOP of the existing ones, so they only take rights away.
do $$
declare t text;
begin
  foreach t in array array['sales','closed_shifts','products','stock_log','expenses','refunds','drawers','open_tabs','settings','stock_moves','credit_payments']
  loop
    execute format('drop policy if exists "auditor no insert" on public.%I', t);
    execute format('drop policy if exists "auditor no update" on public.%I', t);
    execute format('drop policy if exists "auditor no delete" on public.%I', t);
    execute format('create policy "auditor no insert" on public.%I as restrictive for insert to authenticated with check (store_id not in (select public.audited_business_ids()))', t);
    execute format('create policy "auditor no update" on public.%I as restrictive for update to authenticated using (store_id not in (select public.audited_business_ids()))', t);
    execute format('create policy "auditor no delete" on public.%I as restrictive for delete to authenticated using (store_id not in (select public.audited_business_ids()))', t);
  end loop;
end $$;
