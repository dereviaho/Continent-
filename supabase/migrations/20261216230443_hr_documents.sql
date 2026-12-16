-- Owner-only HR work area. No existing employees, roles, or invoices are changed.
create table public.hr_employee_cards (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  owner_id uuid not null default auth.uid() references public.users(id),
  name text not null check (char_length(trim(name)) between 2 and 200),
  position text not null default '' check (char_length(position) <= 150),
  department text not null default '' check (char_length(department) <= 150),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (organization_id, owner_id, id)
);
create index hr_employee_cards_list_idx on public.hr_employee_cards(organization_id, owner_id, name, id);

create table public.hr_document_drafts (
  organization_id uuid not null,
  owner_id uuid not null default auth.uid(),
  card_id uuid not null,
  form_key text not null check (form_key in ('safety','employee-consent','nda','employment','data-consent','liability','p2')),
  fields jsonb not null check (jsonb_typeof(fields) = 'object' and octet_length(fields::text) <= 160000),
  revision integer not null default 1 check (revision > 0),
  updated_at timestamptz not null default now(),
  primary key (organization_id, card_id, form_key),
  foreign key (organization_id, owner_id, card_id) references public.hr_employee_cards(organization_id, owner_id, id)
);

create table public.hr_employee_photos (
  organization_id uuid not null,
  owner_id uuid not null default auth.uid(),
  card_id uuid not null,
  jpeg bytea not null check (octet_length(jpeg) between 4 and 524288 and substring(jpeg from 1 for 3) = decode('ffd8ff', 'hex')),
  updated_at timestamptz not null default now(),
  primary key (organization_id, card_id),
  foreign key (organization_id, owner_id, card_id) references public.hr_employee_cards(organization_id, owner_id, id)
);

alter table public.hr_employee_cards enable row level security;
alter table public.hr_document_drafts enable row level security;
alter table public.hr_employee_photos enable row level security;
revoke all on public.hr_employee_cards, public.hr_document_drafts, public.hr_employee_photos from public, anon, authenticated;
grant select, insert, update on public.hr_employee_cards, public.hr_document_drafts, public.hr_employee_photos to authenticated;
grant delete on public.hr_employee_photos to authenticated;

-- Policies always require both a current owner role and the original owner account.
do $migration$
declare
  relation text;
  access_rule text := '(owner_id = (select auth.uid()) and organization_id = (select public.auth_org_id()) and (select public.is_owner()) and exists (select 1 from public.organizations o where o.id = organization_id and not o.is_demo))';
begin
  foreach relation in array array['hr_employee_cards','hr_document_drafts','hr_employee_photos'] loop
    execute format('create policy hr_owner_select on public.%I for select to authenticated using (%s)', relation, access_rule);
    execute format('create policy hr_owner_insert on public.%I for insert to authenticated with check (%s)', relation, access_rule);
    execute format('create policy hr_owner_update on public.%I for update to authenticated using (%s) with check (%s)', relation, access_rule, access_rule);
    execute format('create trigger hr_touch_updated_at before update on public.%I for each row execute function public.touch_updated_at()', relation);
  end loop;
  execute format('create policy hr_owner_delete_photo on public.hr_employee_photos for delete to authenticated using (%s)', access_rule);
end
$migration$;

notify pgrst, 'reload schema';
