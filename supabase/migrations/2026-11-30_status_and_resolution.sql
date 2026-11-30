-- WAQEN · 2026-11-30
-- Run this ONCE in Supabase → SQL Editor, BEFORE merging the "quick-wins-v1" branch.
-- Safe to run: it only ADDS optional columns. No existing data is changed or deleted.

-- 1) Car status / temporary parking (shown to whoever scans the sticker)
alter table public.vehicles
  add column if not exists status_note  text,
  add column if not exists status_until timestamptz;

alter table public.vehicles
  drop constraint if exists vehicles_status_note_len;
alter table public.vehicles
  add constraint vehicles_status_note_len check (status_note is null or char_length(status_note) <= 60);

-- 2) Visitor confirms the outcome + 3-level rating (first real measure of the North Star)
alter table public.scan_logs
  add column if not exists visitor_resolved    boolean,
  add column if not exists visitor_resolved_at timestamptz,
  add column if not exists visitor_rating      smallint;

alter table public.scan_logs
  drop constraint if exists scan_logs_visitor_rating_range;
alter table public.scan_logs
  add constraint scan_logs_visitor_rating_range check (visitor_rating is null or visitor_rating between 1 and 3);

-- Notes on security (no policy changes needed):
-- - vehicles: owners already update their own row (same policy as is_active), visitors already read it.
-- - scan_logs: visitors never write directly; the new Netlify function resolve-case.js
--   writes with the service key, and only for the session token the visitor holds.
