-- Personal reminders for explicitly selected collection/HR users, not the general notifications inbox.
create table collection_private.banquet_alert_recipients (
  organization_id uuid not null references public.organizations(id) on delete cascade,
  recipient_id uuid not null references auth.users(id) on delete cascade,
  primary key(organization_id,recipient_id)
);
alter table collection_private.banquet_alert_recipients enable row level security;
revoke all on collection_private.banquet_alert_recipients from public,anon,authenticated;

create table public.collection_banquet_reminders (
  id uuid primary key default gen_random_uuid(),
  organization_id uuid not null references public.organizations(id),
  recipient_id uuid not null references auth.users(id) on delete cascade,
  restaurant_id uuid not null,
  report_date date not null,
  banquet_date date not null,
  line_number integer not null check(line_number>0),
  amount numeric(15,2) not null check(amount>0),
  note text not null default '',
  created_at timestamptz not null default now(),
  read_at timestamptz,
  cancelled_at timestamptz,
  foreign key(organization_id,restaurant_id) references public.restaurants(organization_id,id),
  unique(recipient_id,organization_id,restaurant_id,report_date,banquet_date,line_number)
);
alter table public.collection_banquet_reminders enable row level security;
revoke all on public.collection_banquet_reminders from public,anon,authenticated;
grant select,update(read_at) on public.collection_banquet_reminders to authenticated;
grant select on public.collection_banquet_reminders to service_role;
create policy banquet_reminder_read on public.collection_banquet_reminders for select to authenticated
using (recipient_id=(select auth.uid()) and cancelled_at is null and exists(
 select 1 from public.hr_document_access h join public.cash_collection_access c on c.organization_id=h.organization_id and c.grantee_id=h.grantee_id
 where h.grantee_id=(select auth.uid()) and h.organization_id=collection_banquet_reminders.organization_id and h.enabled and c.enabled
));
create policy banquet_reminder_mark_read on public.collection_banquet_reminders for update to authenticated
using (recipient_id=(select auth.uid()) and cancelled_at is null and exists(
 select 1 from public.hr_document_access h join public.cash_collection_access c on c.organization_id=h.organization_id and c.grantee_id=h.grantee_id
 where h.grantee_id=(select auth.uid()) and h.organization_id=collection_banquet_reminders.organization_id and h.enabled and c.enabled
))
with check (recipient_id=(select auth.uid()) and cancelled_at is null and exists(
 select 1 from public.hr_document_access h join public.cash_collection_access c on c.organization_id=h.organization_id and c.grantee_id=h.grantee_id
 where h.grantee_id=(select auth.uid()) and h.organization_id=collection_banquet_reminders.organization_id and h.enabled and c.enabled
));
create index collection_banquet_recipient_unread on public.collection_banquet_reminders(recipient_id,banquet_date) where read_at is null and cancelled_at is null;

-- Daily refresh and same-day report-save trigger share an idempotent, private function.
create function collection_private.refresh_banquet_reminders(p_day date,p_org uuid default null,p_restaurant uuid default null,p_report_date date default null)
returns table(created_or_changed bigint,cancelled bigint)
language sql security definer set search_path='' as $$
 with source as materialized (
  select r.organization_id,r.restaurant_id,r.report_date,p_day banquet_date,b.ordinality::integer line_number,
    case when (b.entry->>'amount') ~ '^[0-9]{1,13}([.][0-9]{1,2})?$' then (b.entry->>'amount')::numeric else null end amount,
    coalesce(b.entry->>'note','') note,recipient.recipient_id
  from public.cash_collection_reports r
  join collection_private.banquet_alert_recipients recipient on recipient.organization_id=r.organization_id
  join public.hr_document_access h on h.grantee_id=recipient.recipient_id and h.organization_id=r.organization_id and h.enabled
  join public.cash_collection_access c on c.grantee_id=recipient.recipient_id and c.organization_id=r.organization_id and c.enabled
  join public.restaurants rest on rest.id=r.restaurant_id and rest.organization_id=r.organization_id and not rest.is_archived
  cross join lateral jsonb_array_elements(r.banquet_prepayments) with ordinality b(entry,ordinality)
  where b.entry->>'banquetDate'=p_day::text
    and (p_org is null or r.organization_id=p_org)
    and (p_restaurant is null or r.restaurant_id=p_restaurant)
    and (p_report_date is null or r.report_date=p_report_date)
 ), due as (select * from source where amount>0), removed as (
  update public.collection_banquet_reminders n set cancelled_at=clock_timestamp()
  where n.banquet_date=p_day and n.cancelled_at is null and (p_org is null or n.organization_id=p_org)
   and (p_restaurant is null or n.restaurant_id=p_restaurant) and (p_report_date is null or n.report_date=p_report_date)
   and not exists(select 1 from due d where (d.recipient_id,d.organization_id,d.restaurant_id,d.report_date,d.banquet_date,d.line_number)=(n.recipient_id,n.organization_id,n.restaurant_id,n.report_date,n.banquet_date,n.line_number))
  returning n.id
 ), changes as (
  insert into public.collection_banquet_reminders(organization_id,recipient_id,restaurant_id,report_date,banquet_date,line_number,amount,note)
  select organization_id,recipient_id,restaurant_id,report_date,banquet_date,line_number,amount,note from due
  on conflict(recipient_id,organization_id,restaurant_id,report_date,banquet_date,line_number)
  do update set amount=excluded.amount,note=excluded.note,read_at=null,cancelled_at=null
  where collection_banquet_reminders.amount is distinct from excluded.amount or collection_banquet_reminders.note is distinct from excluded.note or collection_banquet_reminders.cancelled_at is not null
  returning id
 )
 select (select count(*) from changes),(select count(*) from removed)
$$;
revoke all on function collection_private.refresh_banquet_reminders(date,uuid,uuid,date) from public,anon,authenticated;
create function collection_private.notify_banquet_today()
returns trigger language plpgsql security definer set search_path='' as $$
begin
 if TG_OP='UPDATE' and new.banquet_prepayments is not distinct from old.banquet_prepayments then return new; end if;
 perform collection_private.refresh_banquet_reminders((now() at time zone 'Europe/Kyiv')::date,new.organization_id,new.restaurant_id,new.report_date);
 return new;
end;
$$;
revoke all on function collection_private.notify_banquet_today() from public,anon,authenticated;
create trigger cash_collection_banquet_today after insert or update on public.cash_collection_reports
for each row execute function collection_private.notify_banquet_today();
