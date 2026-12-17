-- Invoice classification only: this does not change balances or record payments.
alter table public.invoices add column cash_purchase boolean not null default false;

do $migration$
declare
  v_rpc regprocedure := 'public.confirm_invoice(uuid,jsonb,integer)'::regprocedure;
  v_def text;
  v_anchor text := '    supplier_id = v_supplier_id,';
begin
  select pg_get_functiondef(v_rpc) into v_def;
  if (length(v_def) - length(replace(v_def,v_anchor,''))) <> length(v_anchor)
    or position('cash_purchase' in v_def) > 0 then
    raise exception 'Unexpected confirm_invoice definition for cash purchase classification';
  end if;
  v_def := replace(v_def, v_anchor,
    v_anchor || E'\n    cash_purchase = coalesce((p_data ->> ''cash_purchase'')::boolean, cash_purchase),');
  execute v_def;
end $migration$;
