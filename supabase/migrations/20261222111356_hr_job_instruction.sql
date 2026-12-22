-- Extend the form and photo allowlists without changing existing data or access policies.
alter table public.hr_document_drafts
  drop constraint hr_document_drafts_form_key_check,
  add constraint hr_document_drafts_form_key_check check
    (form_key in ('safety','employee-consent','nda','employment','data-consent','liability','p2','hiring-order','dismissal-order','hiring-application','dismissal-application','job-instruction'));

alter table public.hr_document_attachments
  drop constraint hr_document_attachments_document_key_check,
  add constraint hr_document_attachments_document_key_check check
    (document_key in ('safety','employee-consent','nda','employment','data-consent','liability','p2','hiring-order','dismissal-order','hiring-application','dismissal-application','job-instruction','sanitary','other'));

-- Internal source text is provisioned separately, never committed to the public repository.
create table public.hr_job_templates (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  role_key text not null check (role_key in ('cook','dishwasher','waiter','housekeeper','hostess','engineer','director','bartender','hotel-admin','restaurant-admin','cashier','chef')),
  title text not null check (length(title) between 1 and 200),
  paragraphs jsonb not null check (jsonb_typeof(paragraphs) = 'array' and jsonb_array_length(paragraphs) > 0),
  primary key (organization_id, role_key)
);
alter table public.hr_job_templates enable row level security;
revoke all on public.hr_job_templates from public, anon, authenticated;
grant select on public.hr_job_templates to service_role;
