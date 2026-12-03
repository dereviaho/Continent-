-- Preserve identifiers as text, including leading zeroes.
alter table public.products
  add column profit_code text,
  add constraint products_profit_code_format check (
    profit_code is null or (profit_code = btrim(profit_code) and char_length(profit_code) between 1 and 100)
  );
create unique index products_org_profit_code_uq
  on public.products (organization_id, profit_code)
  where profit_code is not null;

-- A merge may not leave a coded product pointing at another product.
create function public.protect_profit_code_on_merge()
returns trigger language plpgsql set search_path = '' as $$
begin
  if new.merged_into is not null and new.profit_code is not null then
    raise exception 'merge_profit_code_source' using errcode = '22023';
  end if;
  return new;
end $$;
create trigger products_protect_profit_code_on_merge
  before insert or update of merged_into, profit_code on public.products
  for each row execute function public.protect_profit_code_on_merge();
