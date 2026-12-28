-- A tiny request the scheduled job can make. Exposes nothing but the time.
create or replace function public.ping() returns timestamptz language sql volatile as $$ select now() $$;
grant execute on function public.ping() to anon;
