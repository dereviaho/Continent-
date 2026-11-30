-- CONTINENT CONTROL — захищене сховище оригіналів накладних
-- Бакет приватний: доступ лише через короткоживучі підписані посилання.
-- Шлях файлу: {organization_id}/{restaurant_id}/{invoice_id}/{file}

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'invoices', 'invoices', false, 26214400,
  array[
    'image/jpeg', 'image/png', 'image/heic', 'image/heif', 'image/webp',
    'application/pdf',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-excel'
  ]
)
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

create policy invoices_storage_select on storage.objects for select to authenticated
  using (
    bucket_id = 'invoices'
    and (storage.foldername(name))[1] = public.auth_org_id()::text
    and public.can_access_restaurant(((storage.foldername(name))[2])::uuid)
  );

create policy invoices_storage_insert on storage.objects for insert to authenticated
  with check (
    bucket_id = 'invoices'
    and (storage.foldername(name))[1] = public.auth_org_id()::text
    and public.can_access_restaurant(((storage.foldername(name))[2])::uuid)
  );
-- оновлення/видалення файлів — лише сервером (service_role) після перевірок
