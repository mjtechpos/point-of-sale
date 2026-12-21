-- ===== 9: multi-tenant (many separate businesses on one Supabase project) =====
-- Run once in Supabase: SQL Editor > New query > paste > Run.   Safe to run on a project that already has data.
--
-- Before this file every signed-in user could read EVERY row (policies were "using (true)").
-- After it, a row is visible only to people who are a member of the business that owns it.
--
-- store_id (already on every table) now means "business id". Nothing is rewritten: the store id your current
-- app already uses (e.g. bar-main-retail) simply becomes the id of your first business.

-- ───────────── Businesses and who belongs to them ─────────────
create table if not exists public.businesses (
  id            text primary key default gen_random_uuid()::text,
  name          text not null,
  business_type text not null default 'other',          -- bar | wholesale | shop | pharmacy | salon | restaurant | other
  plan          text not null default 'free',           -- billing hook: free | starter | pro ...
  settings      jsonb not null default '{}'::jsonb,     -- reserved for server-side settings (feature flags, limits)
  created_by    uuid references auth.users(id) on delete set null,
  created_at    timestamptz not null default now()
);

create table if not exists public.memberships (
  user_id     uuid not null references public.profiles(id) on delete cascade,
  business_id text not null references public.businesses(id) on delete cascade,
  role        text not null check (role in ('owner', 'staff')),
  created_at  timestamptz not null default now(),
  primary key (user_id, business_id)
);
create index if not exists memberships_business on public.memberships (business_id);

-- Helper functions. SECURITY DEFINER so the policies below can ask "which businesses am I in?" without
-- running into the memberships table's own policy (which would loop).
create or replace function public.my_business_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select business_id from public.memberships where user_id = auth.uid()
$$;
create or replace function public.owned_business_ids() returns setof text
language sql stable security definer set search_path = public as $$
  select business_id from public.memberships where user_id = auth.uid() and role = 'owner'
$$;
revoke all on function public.my_business_ids()    from public;
revoke all on function public.owned_business_ids() from public;
grant execute on function public.my_business_ids()    to authenticated;
grant execute on function public.owned_business_ids() to authenticated;

-- ───────────── Move the existing single-business data into the new model ─────────────
-- Every store id already in use becomes a business, and everyone who already has an account becomes a member
-- of it with the role they had. (This is right for a deployment that so far served ONE business.)
do $$
declare t text;
begin
  foreach t in array array['sales','closed_shifts','products','stock_log','expenses','refunds','drawers','open_tabs','settings','stock_moves','credit_payments']
  loop
    if to_regclass('public.' || t) is not null then
      execute format('insert into public.businesses (id, name, business_type) select distinct store_id, store_id, ''bar'' from public.%I where store_id is not null on conflict (id) do nothing', t);
    end if;
  end loop;
end $$;

-- use the business name the owner typed in the app, when there is one
update public.businesses b
   set name = coalesce(nullif(trim(s.data->>'name'), ''), b.name)
  from public.settings s
 where s.store_id = b.id and s.id = 'business';

insert into public.memberships (user_id, business_id, role)
select p.id, b.id, case when p.role = 'owner' then 'owner' else 'staff' end
  from public.profiles p cross join public.businesses b
on conflict do nothing;

-- ───────────── Row Level Security: each business sees only its own rows ─────────────
do $$
declare t text; pol record;
begin
  -- append-only ledgers: read + insert, nothing is edited or deleted
  foreach t in array array['sales','closed_shifts','stock_log','expenses','refunds','drawers','credit_payments','stock_moves']
  loop
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "tenant read"   on public.%I for select to authenticated using (store_id in (select public.my_business_ids()))', t);
    execute format('create policy "tenant insert" on public.%I for insert to authenticated with check (store_id in (select public.my_business_ids()))', t);
  end loop;
  -- records that change over time: full access inside the business
  foreach t in array array['products','open_tabs','settings']
  loop
    for pol in select policyname from pg_policies where schemaname = 'public' and tablename = t loop
      execute format('drop policy if exists %I on public.%I', pol.policyname, t);
    end loop;
    execute format('alter table public.%I enable row level security', t);
    execute format('create policy "tenant all" on public.%I for all to authenticated using (store_id in (select public.my_business_ids())) with check (store_id in (select public.my_business_ids()))', t);
  end loop;
end $$;

-- businesses: members read their own; only owners edit. Creating one goes through create_business() below.
alter table public.businesses enable row level security;
drop policy if exists "members read business"  on public.businesses;
drop policy if exists "owners update business" on public.businesses;
create policy "members read business"  on public.businesses for select to authenticated using (id in (select public.my_business_ids()));
create policy "owners update business" on public.businesses for update to authenticated
  using (id in (select public.owned_business_ids())) with check (id in (select public.owned_business_ids()));

-- memberships: you can see who is in your businesses. Adding / removing people is done by the manage-staff
-- Edge Function (service key, owner checked on the server), never straight from the app.
alter table public.memberships enable row level security;
drop policy if exists "members read memberships" on public.memberships;
create policy "members read memberships" on public.memberships for select to authenticated
  using (business_id in (select public.my_business_ids()));

-- profiles (name + email only now; the ROLE lives on the membership, one per business):
-- you see yourself and the people you share a business with, and you may rename yourself.
drop policy if exists "signed-in users read profiles" on public.profiles;
drop policy if exists "owner edits profiles"          on public.profiles;
drop policy if exists "read own and co-member profiles" on public.profiles;
drop policy if exists "edit own profile"                on public.profiles;
create policy "read own and co-member profiles" on public.profiles for select to authenticated
  using (id = auth.uid() or id in (select user_id from public.memberships where business_id in (select public.my_business_ids())));
create policy "edit own profile" on public.profiles for update to authenticated
  using (id = auth.uid()) with check (id = auth.uid());

-- A new login is just a person. It belongs to no business until it creates one (create_business) or an owner adds it.
-- (Before, the first account ever became the owner of everything.)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, name, role)
  values (new.id, new.email, coalesce(nullif(new.raw_user_meta_data->>'name', ''), split_part(new.email, '@', 1)), 'staff')
  on conflict (id) do nothing;
  return new;
end $$;

-- ───────────── Sign-up: create a business, the caller becomes its owner ─────────────
create or replace function public.create_business(p_name text, p_type text default 'other')
returns text language plpgsql security definer set search_path = public as $$
declare bid text;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the business name.'; end if;
  if (select count(*) from public.businesses where created_by = auth.uid()) >= 5 then
    raise exception 'This account already created 5 businesses.';
  end if;
  insert into public.businesses (name, business_type, created_by)
  values (trim(p_name), coalesce(nullif(trim(p_type), ''), 'other'), auth.uid())
  returning id into bid;
  insert into public.memberships (user_id, business_id, role) values (auth.uid(), bid, 'owner');
  return bid;
end $$;
revoke all on function public.create_business(text, text) from public;
grant execute on function public.create_business(text, text) to authenticated;
