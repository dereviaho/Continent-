-- Optional supplier article number, independent of Profit catalogue code and accounting totals.
-- Existing invoice lines retain NULL; no invoice revisions, imports or amounts are changed.
alter table public.invoice_items add column article_number text;
alter table public.invoice_items add constraint invoice_items_article_number_check
  check (article_number is null or (
    char_length(article_number) between 1 and 100
    and article_number = btrim(article_number)
    and article_number !~ '[[:cntrl:]]'
  ));

do $migration$
declare
  v_oid regprocedure := 'public.confirm_invoice(uuid,jsonb,integer)'::regprocedure;
  v_definition text;
begin
  if (select md5(prosrc) from pg_proc where oid = v_oid) <> 'a224627694b3b7ac3174d40adc8a111b' then
    raise exception 'Unexpected confirm_invoice source; review migration before applying';
  end if;
  v_definition := pg_get_functiondef(v_oid);
  v_definition := replace(v_definition, '  -- знімок попередньої версії',
$edit$  -- Old clients must not silently discard already-saved article numbers.
  if v_inv.status = 'confirmed'
    and exists (select 1 from public.invoice_items where invoice_id = v_inv.id and article_number is not null)
    and exists (select 1 from jsonb_array_elements(p_data -> 'items') j where not (j ? 'article_number')) then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  if exists (select 1 from jsonb_array_elements(p_data -> 'items') j
    where j ? 'article_number' and jsonb_typeof(j -> 'article_number') not in ('null','string')) then
    raise exception 'invalid_article_number' using errcode = '22023';
  end if;
  -- знімок попередньої версії$edit$);
  v_definition := replace(v_definition,
    'insert into public.invoice_items (gross_weight, discount_amount,',
    'insert into public.invoice_items (article_number, gross_weight, discount_amount,');
  v_definition := replace(v_definition,
    'values (nullif(v_item ->> ''gross_weight'', '''')::numeric,',
    'values (nullif(btrim(v_item ->> ''article_number''), ''''), nullif(v_item ->> ''gross_weight'', '''')::numeric,');
  if position('Old clients must not silently discard already-saved article numbers' in v_definition) = 0
    or position('insert into public.invoice_items (article_number, gross_weight,' in v_definition) = 0
    or position('values (nullif(btrim(v_item ->> ''article_number''' in v_definition) = 0 then
    raise exception 'Cannot extend confirm_invoice for article number';
  end if;
  execute v_definition;
end $migration$;
