-- Paper receipts do not always identify a supplier. Only an existing file-free
-- manual cash invoice may keep the supplier foreign key null.
do $migration$
declare
  v_rpc regprocedure := 'public.confirm_invoice(uuid,jsonb,integer)'::regprocedure;
  v_def text;
begin
  if (select md5(prosrc) from pg_proc where oid = v_rpc) <> '8cfdefcec44dec3f2948010cfddabfca' then
    raise exception 'Unexpected confirm_invoice definition for manual cash receipts';
  end if;
  v_def := pg_get_functiondef(v_rpc);
  v_def := replace(v_def, '  v_supplier_id uuid;', E'  v_supplier_id uuid;\n  v_manual_cash boolean;');
  v_def := replace(v_def, '  -- валідація',
$edit$  v_manual_cash := coalesce((p_data ->> 'cash_purchase')::boolean, false)
    and v_inv.recognition -> 'manual' = 'true'::jsonb
    and not exists (select 1 from public.invoice_files f where f.invoice_id = v_inv.id);
  -- валідація$edit$);
  v_def := replace(v_def, '  if v_supplier_name is null and v_edrpou is null and (p_data #>> ''{supplier,id}'') is null then',
    '  if not coalesce(v_manual_cash,false) and v_supplier_name is null and v_edrpou is null and (p_data #>> ''{supplier,id}'') is null then');
  v_def := replace(v_def, E'  if v_supplier_id is null then\n    if v_supplier_name is null then',
    E'  if v_supplier_id is null and not (coalesce(v_manual_cash,false) and v_supplier_name is null and v_edrpou is null and (p_data #>> ''{supplier,id}'') is null) then\n    if v_supplier_name is null then');
  v_def := replace(v_def, '    if public.normalize_text(v_item ->> ''name_raw'') is not null then',
    '    if v_supplier_id is not null and public.normalize_text(v_item ->> ''name_raw'') is not null then');
  if position('v_manual_cash :=' in v_def) = 0
     or position('if not coalesce(v_manual_cash,false)' in v_def) = 0
     or position('if v_supplier_id is null and not (coalesce(v_manual_cash,false)' in v_def) = 0
     or position('if v_supplier_id is not null and public.normalize_text(v_item' in v_def) = 0 then
    raise exception 'Could not narrowly enable unidentified suppliers for manual cash invoices';
  end if;
  execute v_def;
end
$migration$;
