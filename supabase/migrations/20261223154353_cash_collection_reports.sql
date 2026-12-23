-- Daily independent cash reports. No inference or changes to invoices/Profit.
create function public.valid_cash_collection_amounts(p_amounts jsonb)
returns boolean language sql immutable security invoker set search_path = '' as $$
  select case when jsonb_typeof(p_amounts) <> 'object' then false else not exists (
    select 1 from jsonb_each(p_amounts) as j(key,value)
    where not (key = any(array['turnover', 'service', 'turnover_subtotal', 'minibar', 'staff_menu', 'things', 'hotel', 'house_rent', 'generator_rent', 'zoo_extra', 'used_oil', 'projector_rent', 'sauna', 'broken_dishes', 'cash_tov', 'card_tov', 'mono_tov', 'mono_tov_hall2', 'bank_tov', 'cash_fop', 'card_fop', 'mono_fop', 'mono_fop_hall2', 'bank_fop', 'bolt', 'glovo', 'hookah', 'music', 'blogger', 'taxi', 'nanny', 'dj', 'channel_subtotal', 'total', 'expenses', 'collected', 'ab_50', 'ab_balance', 'kolyba_1', 'kolyba_balance', 'rancho_20', 'rancho_35', 'rancho_balance', 'allocation_20', 'allocation_40pct', 'allocation_50_01_35', 'allocation_balance', 'final_balance', 'final_subtotal', 'final_total']::text[]))
      or jsonb_typeof(value) <> 'string'
      or (value #>> '{}') !~ '^-?[0-9]{1,12}([.][0-9]{1,2})?$'
  ) end;
$$;
revoke all on function public.valid_cash_collection_amounts(jsonb) from public, anon;
grant execute on function public.valid_cash_collection_amounts(jsonb) to authenticated, service_role;

create table public.cash_collection_reports (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  restaurant_id uuid not null references public.restaurants(id),
  report_date date not null check (report_date between '2000-01-01' and '2099-12-31'),
  amounts jsonb not null default '{}'::jsonb check (public.valid_cash_collection_amounts(amounts)),
  note text not null default '' check (length(note) <= 1000),
  version integer not null default 1 check (version > 0),
  updated_by uuid not null default auth.uid() references public.users(id),
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  primary key (organization_id,restaurant_id,report_date)
);
create index cash_collection_org_date_idx on public.cash_collection_reports(organization_id,report_date);
alter table public.cash_collection_reports enable row level security;
revoke all on public.cash_collection_reports from public, anon, authenticated;
grant select on public.cash_collection_reports to authenticated;
grant insert(organization_id,restaurant_id,report_date,amounts,note) on public.cash_collection_reports to authenticated;
grant update(amounts,note) on public.cash_collection_reports to authenticated;

create policy collection_read on public.cash_collection_reports for select to authenticated using (
  organization_id=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','accountant','restaurant_admin')
  and public.can_access_restaurant(restaurant_id)
);
create policy collection_insert on public.cash_collection_reports for insert to authenticated with check (
  organization_id=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','accountant','restaurant_admin')
  and public.can_access_restaurant(restaurant_id) and updated_by=(select auth.uid())
);
create policy collection_update on public.cash_collection_reports for update to authenticated using (
  organization_id=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','accountant','restaurant_admin')
  and public.can_access_restaurant(restaurant_id)
) with check (
  organization_id=(select public.auth_org_id()) and (select public.auth_role()) in ('owner','accountant','restaurant_admin')
  and public.can_access_restaurant(restaurant_id) and updated_by=(select auth.uid())
);
create function public.cash_collection_revision()
returns trigger language plpgsql security invoker set search_path = '' as $$
begin
  new.version := old.version + 1;
  new.updated_by := auth.uid();
  new.updated_at := now();
  return new;
end;
$$;
revoke all on function public.cash_collection_revision() from public, anon, authenticated;
create trigger cash_collection_update before update on public.cash_collection_reports
  for each row execute function public.cash_collection_revision();
