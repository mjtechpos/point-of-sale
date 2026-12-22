-- Blocks uploads from suspended shops, or shops unpaid for more than 7 days. Run after 11 and 12.
-- A shop with no record in platform_accounts (every existing shop) is NOT blocked. Reading is never blocked.
create or replace function public.shop_blocked(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_accounts where business_id = b and (suspended or coalesce(paid_until + 7 < current_date, false)))
$$;
revoke all on function public.shop_blocked(text) from public, anon;
grant execute on function public.shop_blocked(text) to authenticated;

-- What the POS asks, to warn the shop. Members only.
create or replace function public.my_business_status(b text) returns table (paid_until date, suspended boolean)
language sql stable security definer set search_path = public as $$
  select a.paid_until, a.suspended from platform_accounts a
  where a.business_id = b and exists (select 1 from memberships m where m.business_id = b and m.user_id = auth.uid())
$$;
revoke all on function public.my_business_status(text) from public, anon;
grant execute on function public.my_business_status(text) to authenticated;

do $$
declare t text;
begin
  foreach t in array array['sales','closed_shifts','products','stock_log','expenses','refunds','drawers','open_tabs','settings','stock_moves','credit_payments']
  loop
    execute format('drop policy if exists "unpaid no insert" on public.%I', t);
    execute format('drop policy if exists "unpaid no update" on public.%I', t);
    execute format('drop policy if exists "unpaid no delete" on public.%I', t);
    execute format('create policy "unpaid no insert" on public.%I as restrictive for insert to authenticated with check (not public.shop_blocked(store_id))', t);
    execute format('create policy "unpaid no update" on public.%I as restrictive for update to authenticated using (not public.shop_blocked(store_id))', t);
    execute format('create policy "unpaid no delete" on public.%I as restrictive for delete to authenticated using (not public.shop_blocked(store_id))', t);
  end loop;
end $$;
