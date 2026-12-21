-- Up to two shops per account, each with its own shop password. Run once, after 9_multitenant.sql.
create extension if not exists pgcrypto with schema extensions;

create table if not exists public.shop_passwords (
  business_id text primary key references public.businesses(id) on delete cascade,
  hash text not null
);
alter table public.shop_passwords enable row level security; -- no policies: only the functions below touch it

-- 'ok' | 'wrong' | 'unset'
create or replace function public.check_shop_password(p_business text, p_password text)
returns text language plpgsql security definer set search_path = public, extensions as $$
declare h text;
begin
  if not exists (select 1 from public.memberships where user_id = auth.uid() and business_id = p_business and role = 'owner') then
    raise exception 'Only the owner can open this shop this way.'; end if;
  select hash into h from public.shop_passwords where business_id = p_business;
  if h is null then return 'unset'; end if;
  return case when crypt(p_password, h) = h then 'ok' else 'wrong' end;
end $$;

-- First time: just set it. Changing or resetting it needs the sign-in password.
create or replace function public.set_shop_password(p_business text, p_password text, p_account_password text default '')
returns void language plpgsql security definer set search_path = public, extensions as $$
declare login_hash text;
begin
  if not exists (select 1 from public.memberships where user_id = auth.uid() and business_id = p_business and role = 'owner') then
    raise exception 'Only the owner can set this password.'; end if;
  if length(coalesce(p_password, '')) < 6 then raise exception 'Use at least 6 characters.'; end if;
  select encrypted_password into login_hash from auth.users where id = auth.uid();
  if crypt(p_password, login_hash) = login_hash then raise exception 'Use a password different from your sign-in password.'; end if;
  if exists (select 1 from public.shop_passwords where business_id = p_business)
     and crypt(coalesce(p_account_password, ''), login_hash) <> login_hash then
    raise exception 'Your sign-in password is wrong.'; end if;
  if exists (select 1 from public.shop_passwords s join public.memberships m on m.business_id = s.business_id
             where m.user_id = auth.uid() and m.role = 'owner' and s.business_id <> p_business and crypt(p_password, s.hash) = s.hash) then
    raise exception 'Your other shop already uses that password.'; end if;
  insert into public.shop_passwords values (p_business, crypt(p_password, gen_salt('bf')))
  on conflict (business_id) do update set hash = excluded.hash;
end $$;
revoke all on function public.check_shop_password(text, text) from public;
revoke all on function public.set_shop_password(text, text, text) from public;
grant execute on function public.check_shop_password(text, text) to authenticated;
grant execute on function public.set_shop_password(text, text, text) to authenticated;

create or replace function public.create_business(p_name text, p_type text default 'other')
returns text language plpgsql security definer set search_path = public as $$
declare bid text;
begin
  if auth.uid() is null then raise exception 'Not signed in.'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Enter the business name.'; end if;
  if (select count(*) from public.memberships where user_id = auth.uid() and role = 'owner') >= 2 then
    raise exception 'One account can have up to 2 shops.'; end if;
  insert into public.businesses (name, business_type, created_by)
  values (trim(p_name), coalesce(nullif(trim(p_type), ''), 'other'), auth.uid())
  returning id into bid;
  insert into public.memberships (user_id, business_id, role) values (auth.uid(), bid, 'owner');
  return bid;
end $$;
