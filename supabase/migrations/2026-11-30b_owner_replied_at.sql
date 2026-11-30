-- WAQEN · 2026-11-30 (b)
-- Records WHEN the owner first replied, so the admin page can measure reply time.
-- Safe to run more than once. Adds one optional column and one trigger; no data is changed.

alter table public.scan_logs
  add column if not exists owner_replied_at timestamptz;

create or replace function public.set_owner_replied_at()
returns trigger
language plpgsql
as $$
begin
  if new.owner_replied_at is null
     and coalesce(btrim(new.owner_response), '') <> ''
     and coalesce(btrim(old.owner_response), '') = '' then
    new.owner_replied_at := now();
  end if;
  return new;
end;
$$;

drop trigger if exists trg_set_owner_replied_at on public.scan_logs;
create trigger trg_set_owner_replied_at
  before update on public.scan_logs
  for each row execute function public.set_owner_replied_at();

-- Note: messages replied BEFORE this file runs have no reply time, so reply-time
-- metrics start counting from the moment this file is run.
