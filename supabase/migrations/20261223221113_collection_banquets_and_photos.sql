-- Add independent banquet prepayments and private photos; existing reports are retained.
create function public.valid_collection_banquets(p jsonb)
returns boolean language plpgsql immutable security invoker set search_path = '' as $$
declare b jsonb; d text; a text;
begin
  if jsonb_typeof(p) is distinct from 'array' then return false; end if;
  if jsonb_array_length(p)>50 then return false; end if;
  for b in select value from jsonb_array_elements(p) loop
    if jsonb_typeof(b) is distinct from 'object' then return false; end if;
    if not (b ?& array['amount','banquetDate','note']) or (b - array['amount','banquetDate','note']) <> '{}'::jsonb
       or jsonb_typeof(b->'amount') is distinct from 'string'
       or jsonb_typeof(b->'banquetDate') is distinct from 'string'
       or jsonb_typeof(b->'note') is distinct from 'string' then return false; end if;
    a:=b->>'amount'; d:=b->>'banquetDate';
    if a !~ '^[0-9]{1,12}([.][0-9]{1,2})?$' then return false; end if;
    if a::numeric<=0 or length(b->>'note')>500 then return false; end if;
    if d<>'' then
      if d !~ '^20[0-9]{2}-[0-9]{2}-[0-9]{2}$' then return false; end if;
      begin
        if to_char(d::date,'YYYY-MM-DD')<>d then return false; end if;
      exception when datetime_field_overflow or invalid_datetime_format then return false; end;
    end if;
  end loop;
  return true;
end;
$$;
revoke all on function public.valid_collection_banquets(jsonb) from public, anon;
grant execute on function public.valid_collection_banquets(jsonb) to authenticated, service_role;
alter table public.cash_collection_reports add column banquet_prepayments jsonb not null default '[]'::jsonb
  check (public.valid_collection_banquets(banquet_prepayments));
grant insert(banquet_prepayments), update(banquet_prepayments) on public.cash_collection_reports to authenticated;

-- Store only images by organization, restaurant and date, and only for a saved report.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values('collection-photos','collection-photos',false,26214400,
  array['image/jpeg','image/png','image/heic','image/heif','image/webp']);
create policy collection_photos_read on storage.objects for select to authenticated using (
  bucket_id='collection-photos'
  and cardinality(storage.foldername(name))=3
  and exists (
    select 1 from public.cash_collection_reports r
    where r.organization_id::text=(storage.foldername(name))[1]
    and r.restaurant_id::text=(storage.foldername(name))[2]
    and r.report_date::text=(storage.foldername(name))[3]
    and r.organization_id=(select public.auth_org_id())
    and (select public.auth_role()) in ('owner','accountant','restaurant_admin')
    and public.can_access_restaurant(r.restaurant_id)
  )
);
create policy collection_photos_insert on storage.objects for insert to authenticated with check (
  bucket_id='collection-photos'
  and cardinality(storage.foldername(name))=3
  and storage.filename(name) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\.(jpg|png|heic|heif|webp)$'
  and exists (
    select 1 from public.cash_collection_reports r
    where r.organization_id::text=(storage.foldername(name))[1]
    and r.restaurant_id::text=(storage.foldername(name))[2]
    and r.report_date::text=(storage.foldername(name))[3]
    and r.organization_id=(select public.auth_org_id())
    and (select public.auth_role()) in ('owner','accountant','restaurant_admin')
    and public.can_access_restaurant(r.restaurant_id)
  )
);
