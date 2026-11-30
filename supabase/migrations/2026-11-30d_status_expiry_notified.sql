-- WAQEN · 2026-11-30 (d)
-- Remembers that the owner was already told "your status ended — extend?", so the push is sent once.
-- Safe to run more than once. Adds one optional column; no data is changed.

alter table public.vehicles
  add column if not exists status_expiry_notified boolean default false;
