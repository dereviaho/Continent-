-- Owner-authorized endpoint toggles existing grants via the server service role.
-- No authenticated account can directly change grants through PostgREST.
grant update(enabled) on public.hr_document_access to service_role;
notify pgrst, 'reload schema';
