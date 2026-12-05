-- Optional document-level snapshots. Do not alter supplier defaults or initiate payments.
create or replace function public.is_valid_ua_iban(p_value text)
returns boolean
language sql
immutable
strict
set search_path = ''
as $$
  select case when p_value ~ '^UA[0-9]{27}$' then
    substring(p_value from 3 for 2)::integer between 2 and 98
    and mod((substring(p_value from 5) || '3010' || substring(p_value from 3 for 2))::numeric, 97) = 1
    else false end
$$;

alter table public.invoices
  add column recipient_name text,
  add column recipient_edrpou text,
  add column supplier_iban text,
  add column supplier_legal_type text,
  add column recipient_legal_type text,
  add constraint invoices_supplier_legal_type_valid check (supplier_legal_type is null or supplier_legal_type in ('fop', 'tov')),
  add constraint invoices_recipient_legal_type_valid check (recipient_legal_type is null or recipient_legal_type in ('fop', 'tov')),
  add constraint invoices_recipient_name_valid check (recipient_name is null or char_length(btrim(recipient_name)) between 1 and 300),
  add constraint invoices_recipient_edrpou_valid check (recipient_edrpou is null or recipient_edrpou ~ '^([0-9]{8}|[0-9]{10})$'),
  add constraint invoices_supplier_iban_valid check (supplier_iban is null or public.is_valid_ua_iban(supplier_iban));

-- Modify the previously verified function body without replacing its permissions or other logic.
do $migration$
declare
  v_oid regprocedure := 'public.confirm_invoice(uuid,jsonb,integer)'::regprocedure;
  v_definition text;
begin
  if (select md5(prosrc) from pg_proc where oid = v_oid) <> '123ba3ed2842a7d8f3b7e5bf243fd77e' then
    raise exception 'Unexpected confirm_invoice source; review the procedure before applying';
  end if;
  v_definition := pg_get_functiondef(v_oid);
  v_definition := replace(v_definition, '  v_number text :=',
$replace$  v_recipient_name text := nullif(btrim(p_data ->> 'recipient_name'), '');
  v_recipient_edrpou text := nullif(btrim(p_data ->> 'recipient_edrpou'), '');
  v_supplier_iban text := nullif(upper(regexp_replace(translate(p_data ->> 'supplier_iban', U&'\00A0\202F', '  '), '[[:space:]]', '', 'g')), '');
  v_number text :=$replace$);
  v_definition := replace(v_definition, '  -- валідація',
$replace$  -- валідація
  if v_recipient_name is not null and char_length(v_recipient_name) > 300 then
    raise exception 'recipient_name_invalid' using errcode = '22023';
  end if;
  if v_recipient_edrpou is not null and v_recipient_edrpou !~ '^([0-9]{8}|[0-9]{10})$' then
    raise exception 'recipient_edrpou_invalid' using errcode = '22023';
  end if;
  if v_supplier_iban is not null and not public.is_valid_ua_iban(v_supplier_iban) then
    raise exception 'supplier_iban_invalid' using errcode = '22023';
  end if;$replace$);
  v_definition := replace(v_definition, '    supplier_id = v_supplier_id,',
$replace$    supplier_id = v_supplier_id,
    recipient_name = case when p_data ? 'recipient_name' then v_recipient_name else recipient_name end,
    recipient_edrpou = case when p_data ? 'recipient_edrpou' then v_recipient_edrpou else recipient_edrpou end,
    supplier_iban = case when p_data ? 'supplier_iban' then v_supplier_iban else supplier_iban end,
    supplier_legal_type = case when p_data ? 'supplier_legal_type' then p_data ->> 'supplier_legal_type' else supplier_legal_type end,
    recipient_legal_type = case when p_data ? 'recipient_legal_type' then p_data ->> 'recipient_legal_type' else recipient_legal_type end,$replace$);
  if position('v_supplier_iban text' in v_definition) = 0
    or position('recipient_name_invalid' in v_definition) = 0
    or position('supplier_iban = case' in v_definition) = 0 then
    raise exception 'Could not add invoice legal details to confirm_invoice';
  end if;
  execute v_definition;
end $migration$;
