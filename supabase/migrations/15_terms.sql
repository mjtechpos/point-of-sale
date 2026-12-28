-- Keeps proof of who accepted which version of the terms, with the server's time.
create table if not exists public.terms_acceptances (
  user_id uuid not null, email text, version text not null, accepted_at timestamptz not null default now(),
  primary key (user_id, version)
);
alter table public.terms_acceptances enable row level security; -- no policies: only you, in the dashboard

create or replace function public.record_terms() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.raw_user_meta_data ->> 'terms_version' is not null then
    insert into terms_acceptances (user_id, email, version) values (new.id, new.email, new.raw_user_meta_data ->> 'terms_version')
    on conflict do nothing;
  end if;
  return new;
end $$;
drop trigger if exists record_terms_on_signup on auth.users;
create trigger record_terms_on_signup after insert on auth.users for each row execute function public.record_terms();
