-- A purchase unit is an explicit choice, distinct from ordered quantities and recorded actual units.
create table public.market_purchase_unit_choices (
  organization_id uuid not null,
  restaurant_id uuid not null,
  order_date date not null,
  catalog_id uuid not null,
  row_number integer not null check(row_number>0),
  unit text not null check(length(unit) between 1 and 40),
  updated_by uuid not null references auth.users(id),
  updated_at timestamptz not null default now(),
  primary key(organization_id,restaurant_id,order_date,catalog_id,row_number),
  foreign key(organization_id,restaurant_id,catalog_id) references public.procurement_catalogs(organization_id,restaurant_id,id)
);
alter table public.market_purchase_unit_choices enable row level security;
revoke all on public.market_purchase_unit_choices from public,anon,authenticated;
grant select,insert,update on public.market_purchase_unit_choices to service_role;
