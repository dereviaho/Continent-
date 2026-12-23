-- Keep the existing quantity column as the net weight (or count/volume).
-- No historical documents are changed. Profit reads quantity, never gross_weight.
alter table public.invoice_items add column gross_weight numeric(14,3);
alter table public.invoice_items add constraint invoice_items_gross_weight_check
  check (gross_weight is null or (unit = 'кг' and gross_weight >= quantity and quantity > 0));

do $migration$
declare
  v_oid regprocedure := 'public.confirm_invoice(uuid,jsonb,integer)'::regprocedure;
  v_definition text;
begin
  if (select md5(prosrc) from pg_proc where oid = v_oid) <> 'e880057dd9c296ac26c060475696afd9' then
    raise exception 'Unexpected confirm_invoice source; review migration before applying';
  end if;
  v_definition := pg_get_functiondef(v_oid);
  v_definition := replace(v_definition, '  -- знімок попередньої версії',
$edit$  -- Gross weight entry is limited to the already authorized owner/accountant.
  if v_role not in ('owner', 'accountant') and exists (
    select 1 from jsonb_array_elements(p_data -> 'items') j
    where nullif(j ->> 'gross_weight', '') is not null
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  -- Old tabs must not silently discard saved gross weights during a full edit.
  if v_inv.status = 'confirmed' and
    exists (select 1 from public.invoice_items where invoice_id = v_inv.id and gross_weight is not null)
    and exists (select 1 from jsonb_array_elements(p_data -> 'items') j where not (j ? 'gross_weight')) then
    raise exception 'version_conflict' using errcode = '40001';
  end if;
  -- знімок попередньої версії$edit$);
  v_definition := replace(v_definition,
    'insert into public.invoice_items (discount_amount, discount_percent,',
    'insert into public.invoice_items (gross_weight, discount_amount, discount_percent,');
  v_definition := replace(v_definition,
    'values (nullif(v_item ->> ''discount_amount'', '''')::numeric,',
    'values (nullif(v_item ->> ''gross_weight'', '''')::numeric, nullif(v_item ->> ''discount_amount'', '''')::numeric,');
  if position('Old tabs must not silently discard saved gross weights' in v_definition) = 0
    or position('insert into public.invoice_items (gross_weight, discount_amount,' in v_definition) = 0
    or position('values (nullif(v_item ->> ''gross_weight''' in v_definition) = 0 then
    raise exception 'Cannot extend confirm_invoice for gross weight';
  end if;
  execute v_definition;
end $migration$;
