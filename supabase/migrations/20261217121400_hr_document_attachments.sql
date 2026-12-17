-- Private document images, separate from profile photos and editable drafts.
create table public.hr_document_attachments (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null,
  owner_id uuid not null,
  card_id uuid not null,
  document_key text not null check (document_key in ('safety','employee-consent','nda','employment','data-consent','liability','p2','sanitary','other')),
  title text not null default '' check (char_length(title) <= 140 and (document_key <> 'other' or char_length(btrim(title)) > 0)),
  jpeg bytea not null check (octet_length(jpeg) between 4 and 2097152 and substring(jpeg from 1 for 3) = decode('ffd8ff','hex')),
  created_at timestamptz not null default now(),
  foreign key (organization_id, owner_id, card_id)
    references public.hr_employee_cards(organization_id, owner_id, id) on delete cascade
);
create index hr_document_attachments_card_idx on public.hr_document_attachments(organization_id, card_id, created_at, id);

alter table public.hr_document_attachments enable row level security;
revoke all on public.hr_document_attachments from public, anon, authenticated;
grant select, insert on public.hr_document_attachments to authenticated;

create policy hr_attachment_read on public.hr_document_attachments for select to authenticated
using (
  (owner_id = (select auth.uid()) and organization_id = (select public.auth_org_id()) and (select public.is_owner())
    and exists (select 1 from public.organizations o where o.id = organization_id and not o.is_demo))
  or exists (select 1 from public.hr_document_access g where g.grantee_id = (select auth.uid()) and g.enabled
    and g.organization_id = hr_document_attachments.organization_id and g.owner_id = hr_document_attachments.owner_id)
);
create policy hr_attachment_insert on public.hr_document_attachments for insert to authenticated
with check (
  (owner_id = (select auth.uid()) and organization_id = (select public.auth_org_id()) and (select public.is_owner())
    and exists (select 1 from public.organizations o where o.id = organization_id and not o.is_demo))
  or exists (select 1 from public.hr_document_access g where g.grantee_id = (select auth.uid()) and g.enabled
    and g.organization_id = hr_document_attachments.organization_id and g.owner_id = hr_document_attachments.owner_id)
);
notify pgrst, 'reload schema';
