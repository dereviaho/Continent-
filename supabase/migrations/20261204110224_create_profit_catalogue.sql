create table public.profit_catalogue (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 code text not null check (code=btrim(code) and char_length(code) between 1 and 100),
 name text not null check (name=btrim(name) and char_length(name) between 1 and 300),
 primary key (organization_id,code)
);
alter table public.profit_catalogue enable row level security;
revoke all on public.profit_catalogue from public, anon, authenticated;
grant select on public.profit_catalogue to authenticated;
create policy profit_catalogue_read on public.profit_catalogue for select to authenticated
 using (organization_id = (select public.auth_org_id()));
