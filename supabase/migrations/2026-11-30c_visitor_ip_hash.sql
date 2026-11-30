-- WAQEN · 2026-11-30 (c)
-- Stronger message limit: a salted one-way hash of the visitor's network (never the IP itself).
-- Safe to run more than once. Adds one optional column and an index; no data is changed.

alter table public.scan_logs
  add column if not exists visitor_ip_hash text;

create index if not exists scan_logs_ip_hash_created_idx
  on public.scan_logs (visitor_ip_hash, created_at);
