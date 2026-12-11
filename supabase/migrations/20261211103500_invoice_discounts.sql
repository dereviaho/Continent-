-- Nullable snapshots: existing documents, totals and prices are not backfilled.
alter table public.invoices
  add column discount_amount numeric(16,4) check (discount_amount >= 0 and discount_amount <= 999999999999.9999),
  add column discount_percent numeric(7,4) check (discount_percent between 0 and 100);
alter table public.invoice_items
  add column discount_amount numeric(16,4) check (discount_amount >= 0 and discount_amount <= 999999999999.9999),
  add column discount_percent numeric(7,4) check (discount_percent between 0 and 100);

-- Keep invoice header and lines in the existing permissions-checked transaction.
do $migration$
declare
  v_oid regprocedure := 'public.confirm_invoice(uuid,jsonb,integer)'::regprocedure;
  v_definition text;
begin
  if (select md5(prosrc) from pg_proc where oid = v_oid) <> '490a7949a88234071ea758cbc2d17018' then
    raise exception 'Unexpected confirm_invoice source; review before applying';
  end if;
  v_definition := pg_get_functiondef(v_oid);
  v_definition := replace(v_definition, '  -- знімок попередньої версії',
$edit$  -- A pre-release tab must not silently erase discounts on a full edit.
  if v_inv.status = 'confirmed' and (
    ((v_inv.discount_amount is not null or v_inv.discount_percent is not null)
      and not (p_data ? 'discount_amount' and p_data ? 'discount_percent'))
    or (exists (select 1 from public.invoice_items where invoice_id = v_inv.id
                 and (discount_amount is not null or discount_percent is not null))
        and exists (select 1 from jsonb_array_elements(p_data -> 'items') j
                     where not (j ? 'discount_amount' and j ? 'discount_percent')))
  ) then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  -- знімок попередньої версії$edit$);
  v_definition := replace(v_definition,
    '    insert into public.invoice_items (profit_code, profit_code_set, organization_id,',
    '    insert into public.invoice_items (discount_amount, discount_percent, profit_code, profit_code_set, organization_id,');
  v_definition := replace(v_definition,
    '    values (v_line_profit_code, v_line_profit_code_set, v_org, v_inv.id, v_line,',
$edit$    values (nullif(v_item ->> 'discount_amount', '')::numeric, nullif(v_item ->> 'discount_percent', '')::numeric,
            v_line_profit_code, v_line_profit_code_set, v_org, v_inv.id, v_line,$edit$);
  v_definition := replace(v_definition, '    subtotal = nullif',
$edit$    discount_amount = nullif(p_data ->> 'discount_amount', '')::numeric,
    discount_percent = nullif(p_data ->> 'discount_percent', '')::numeric,
    subtotal = nullif$edit$);
  if position('A pre-release tab' in v_definition) = 0
    or position('insert into public.invoice_items (discount_amount, discount_percent,' in v_definition) = 0
    or position('values (nullif(v_item ->> ''discount_amount''' in v_definition) = 0
    or position('    discount_amount = nullif' in v_definition) = 0 then
    raise exception 'Could not extend confirm_invoice for discounts';
  end if;
  execute v_definition;
end $migration$;
