-- The trusted server-side Profit worker needs read-only catalogue lookup.
-- No grant to anon or authenticated, and no write access.
grant select on public.profit_catalogue to service_role;
