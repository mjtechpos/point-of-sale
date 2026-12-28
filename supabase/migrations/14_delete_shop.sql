-- Delete a shop: the owner asks, 30 days pass, then the platform admin removes it. Run after 13.
create table if not exists public.platform_deletions (
  id            bigint generated always as identity primary key,
  business_id   text not null,           -- no foreign key: this record outlives the shop
  business_name text not null,
  requested_by  text,
  requested_at  timestamptz not null default now(),
  due_on        date not null default current_date + 30,
  cancelled_at  timestamptz,
  purged_at     timestamptz
);
create unique index if not exists one_open_deletion on public.platform_deletions (business_id) where cancelled_at is null and purged_at is null;
alter table public.platform_deletions enable row level security; -- no policies: functions only

-- your payment records stay after a shop is deleted
alter table public.platform_payments drop constraint if exists platform_payments_business_id_fkey;

create or replace function public.is_owner_of(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from memberships where business_id = b and user_id = auth.uid() and role = 'owner')
$$;

create or replace function public.request_shop_deletion(b text, typed_name text) returns date
language plpgsql security definer set search_path = public as $$
declare n text; d date;
begin
  if not is_owner_of(b) then raise exception 'Only the owner can delete the shop.'; end if;
  -- the password must have been typed in the last 5 minutes
  if not exists (select 1 from jsonb_array_elements(coalesce(auth.jwt() -> 'amr', '[]'::jsonb)) x
                 where x ->> 'method' = 'password' and (x ->> 'timestamp')::bigint > extract(epoch from now()) - 300) then
    raise exception 'Enter your password again.'; end if;
  select name into n from businesses where id = b;
  if lower(trim(typed_name)) is distinct from lower(trim(n)) then raise exception 'The shop name does not match. It is: %', n; end if;
  insert into platform_deletions (business_id, business_name, requested_by) values (b, n, auth.jwt() ->> 'email') returning due_on into d;
  return d;
end $$;

create or replace function public.cancel_shop_deletion(b text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not is_owner_of(b) then raise exception 'Only the owner can cancel this.'; end if;
  update platform_deletions set cancelled_at = now() where business_id = b and cancelled_at is null and purged_at is null;
end $$;

create or replace function public.my_shop_deletion(b text) returns date
language sql stable security definer set search_path = public as $$
  select due_on from platform_deletions where business_id = b and cancelled_at is null and purged_at is null
    and exists (select 1 from memberships where business_id = b and user_id = auth.uid())
$$;

-- a shop waiting to be deleted is closed: no new uploads
create or replace function public.shop_blocked(b text) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from platform_accounts where business_id = b and (suspended or coalesce(paid_until + 7 < current_date, false)))
      or exists (select 1 from platform_deletions where business_id = b and cancelled_at is null and purged_at is null)
$$;

-- Removes everything belonging to one shop, all or nothing. Returns logins that now belong to no shop.
create or replace function public.platform_purge_shop(b text) returns setof uuid
language plpgsql security definer set search_path = public as $$
declare t text; people uuid[];
begin
  if not exists (select 1 from platform_deletions where business_id = b and cancelled_at is null and purged_at is null and due_on <= current_date) then
    raise exception 'No deletion is due for this shop.'; end if;
  select coalesce(array_agg(user_id), '{}') into people from memberships where business_id = b;
  for t in select c.table_name from information_schema.columns c join information_schema.tables x using (table_schema, table_name)
           where c.table_schema = 'public' and c.column_name = 'store_id' and x.table_type = 'BASE TABLE'
  loop
    execute format('delete from public.%I where store_id = $1', t) using b;
  end loop;
  delete from businesses where id = b; -- memberships, shop password and account status go with it
  update platform_deletions set purged_at = now() where business_id = b and cancelled_at is null and purged_at is null;
  return query select u from unnest(people) u
    where not exists (select 1 from memberships m where m.user_id = u)
      and not exists (select 1 from platform_admins a where a.user_id = u);
end $$;

revoke all on function public.is_owner_of(text), public.request_shop_deletion(text, text), public.cancel_shop_deletion(text),
  public.my_shop_deletion(text), public.platform_purge_shop(text) from public, anon, authenticated;
grant execute on function public.request_shop_deletion(text, text), public.cancel_shop_deletion(text), public.my_shop_deletion(text) to authenticated;
grant execute on function public.platform_purge_shop(text) to service_role;
