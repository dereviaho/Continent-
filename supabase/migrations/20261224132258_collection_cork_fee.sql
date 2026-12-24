-- Add cork fee without changing existing amounts or access.
create or replace function public.valid_cash_collection_amounts(p_amounts jsonb)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select case when jsonb_typeof(p_amounts) <> 'object' then false else not exists (
    select 1 from jsonb_each(p_amounts) as j(key,value)
    where not (key = any(array['turnover', 'service', 'turnover_subtotal', 'minibar', 'staff_menu', 'things', 'hotel', 'house_rent', 'generator_rent', 'zoo_extra', 'used_oil', 'projector_rent', 'sauna', 'broken_dishes', 'cork_fee', 'cash_tov', 'card_tov', 'mono_tov', 'mono_tov_hall2', 'bank_tov', 'cash_fop', 'card_fop', 'mono_fop', 'mono_fop_hall2', 'bank_fop', 'bolt', 'glovo', 'hookah', 'music', 'blogger', 'taxi', 'nanny', 'dj', 'channel_subtotal', 'total', 'expenses', 'collected', 'ab_50', 'ab_balance', 'kolyba_1', 'kolyba_balance', 'rancho_20', 'rancho_35', 'rancho_balance', 'allocation_20', 'allocation_40pct', 'allocation_50_01_35', 'allocation_balance', 'final_balance', 'final_subtotal', 'final_total']::text[]))
      or jsonb_typeof(value) <> 'string'
      or (value #>> '{}') !~ '^-?[0-9]{1,12}([.][0-9]{1,2})?$'
  ) end;
$$;
