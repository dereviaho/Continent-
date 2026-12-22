-- Extend the form and photo allowlists without changing existing data or access policies.
alter table public.hr_document_drafts
  drop constraint hr_document_drafts_form_key_check,
  add constraint hr_document_drafts_form_key_check check
    (form_key in ('safety','employee-consent','nda','employment','data-consent','liability','p2','hiring-order','dismissal-order','hiring-application','dismissal-application'));

alter table public.hr_document_attachments
  drop constraint hr_document_attachments_document_key_check,
  add constraint hr_document_attachments_document_key_check check
    (document_key in ('safety','employee-consent','nda','employment','data-consent','liability','p2','hiring-order','dismissal-order','hiring-application','dismissal-application','sanitary','other'));
