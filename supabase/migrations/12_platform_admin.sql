-- Admin panel tables. RLS is on with NO policies: only the platform-admin function (service role) can reach them.
create table if not exists public.platform_admins (user_id uuid primary key references auth.users(id) on delete cascade);
create table if not exists public.platform_accounts (
  business_id text primary key references public.businesses(id) on delete cascade,
  paid_until  date,
  suspended   boolean not null default false
);
create table if not exists public.platform_payments (
  id          bigint generated always as identity primary key,
  business_id text not null references public.businesses(id) on delete cascade,
  amount      numeric(12,2) not null check (amount > 0),
  months      int not null check (months between 1 and 36),
  reference   text,
  paid_at     timestamptz not null default now()
);
create table if not exists public.platform_log (
  id bigint generated always as identity primary key, admin_id uuid, action text, business_id text, at timestamptz not null default now()
);
alter table public.platform_admins   enable row level security;
alter table public.platform_accounts enable row level security;
alter table public.platform_payments enable row level security;
alter table public.platform_log      enable row level security;

-- Record a payment and move "paid until" forward in one step.
create or replace function public.platform_add_payment(b text, amt numeric, m int, ref text) returns void
language plpgsql security definer set search_path = public as $$
begin
  insert into platform_payments (business_id, amount, months, reference) values (b, amt, m, ref);
  insert into platform_accounts as a (business_id, paid_until) values (b, (current_date + make_interval(months => m))::date)
  on conflict (business_id) do update
    set paid_until = (greatest(coalesce(a.paid_until, current_date), current_date) + make_interval(months => m))::date;
end $$;
revoke all on function public.platform_add_payment(text, numeric, int, text) from public, anon, authenticated;
grant execute on function public.platform_add_payment(text, numeric, int, text) to service_role;
