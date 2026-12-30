-- Accounting cash log is separate from restaurant rows and Profit.
create function public.accounting_collection_level(p_org uuid)
returns integer language sql stable security invoker set search_path='' as $$
 select case
 when p_org=(select public.auth_org_id()) and (select public.auth_role())='owner' then 2
 when p_org=(select public.auth_org_id()) and (select public.auth_role())='accountant' then coalesce(
   (select case when g.can_edit then 2 else 1 end from public.cash_collection_access g where g.organization_id=p_org and g.grantee_id=(select auth.uid()) and g.enabled),0)
 when (select auth.jwt()->'app_metadata'->>'cc_scope')='collection_only' then coalesce(
   (select case when g.can_edit then 2 else 1 end from public.cash_collection_access g where g.organization_id=p_org and g.grantee_id=(select auth.uid()) and g.enabled),0)
 when (select public.auth_role())='restaurant_admin' then 0
 else coalesce((select case when g.can_edit then 2 else 1 end from public.hr_document_access h join public.cash_collection_access g on g.organization_id=h.organization_id and g.grantee_id=h.grantee_id where h.organization_id=p_org and h.grantee_id=(select auth.uid()) and h.enabled and g.enabled),0)
 end;
$$;
revoke all on function public.accounting_collection_level(uuid) from public,anon;
grant execute on function public.accounting_collection_level(uuid) to authenticated,service_role;
create function public.valid_accounting_collection_values(p jsonb, comments boolean)
returns boolean language sql immutable security invoker set search_path='' as $$
 select case when jsonb_typeof(p) is distinct from 'object' then false else not exists(
   select 1 from jsonb_each(p) j(key,value) where key !~ '^accounting_entry_([1-9]|10)$' or jsonb_typeof(value) is distinct from 'string'
     or case when comments then length(value #>> '{}')>500 else (value #>> '{}') !~ '^-?[0-9]{1,12}([.][0-9]{1,2})?$' end
 ) end;
$$;
revoke all on function public.valid_accounting_collection_values(jsonb,boolean) from public,anon;
grant execute on function public.valid_accounting_collection_values(jsonb,boolean) to authenticated,service_role;
create table public.accounting_collection_reports (
 organization_id uuid not null references public.organizations(id) on delete cascade,
 report_date date not null check(report_date between '2000-01-01' and '2099-12-31'),
 amounts jsonb not null default '{}'::jsonb check(public.valid_accounting_collection_values(amounts,false)),
 comments jsonb not null default '{}'::jsonb check(public.valid_accounting_collection_values(comments,true)),
 version integer not null default 1 check(version>0),
 updated_by uuid not null default auth.uid() references auth.users(id),
 updated_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 primary key(organization_id,report_date)
);
alter table public.accounting_collection_reports enable row level security;
revoke all on public.accounting_collection_reports from public,anon,authenticated;
grant select on public.accounting_collection_reports to authenticated;
grant insert(organization_id,report_date,amounts,comments),update(amounts,comments) on public.accounting_collection_reports to authenticated;
create policy accounting_collection_read on public.accounting_collection_reports for select to authenticated using (public.accounting_collection_level(organization_id)>=1);
create policy accounting_collection_insert on public.accounting_collection_reports for insert to authenticated with check (public.accounting_collection_level(organization_id)=2 and updated_by=(select auth.uid()));
create policy accounting_collection_update on public.accounting_collection_reports for update to authenticated using(public.accounting_collection_level(organization_id)=2) with check(public.accounting_collection_level(organization_id)=2 and updated_by=(select auth.uid()));
create trigger accounting_collection_revision before update on public.accounting_collection_reports for each row execute function public.cash_collection_revision();
-- Preserve the owner's existing edit-alert preference for the independent log.
create function collection_private.notify_accounting_collection_edit()
returns trigger language plpgsql security definer set search_path='' as $$
declare changed text; actor_name text;
begin
 if new.updated_by is distinct from (select auth.uid()) or (select auth.uid()) is null then return new; end if;
 if new.organization_id is distinct from old.organization_id or new.report_date is distinct from old.report_date then return new; end if;
 if new.amounts is not distinct from old.amounts and new.comments is not distinct from old.comments then return new; end if;
 select coalesce(nullif(btrim(u.full_name),''),h.display_name,a.raw_app_meta_data->>'cc_display_name',a.email,'Користувач') into actor_name
 from auth.users a left join public.users u on u.id=a.id and u.organization_id=new.organization_id left join public.hr_document_access h on h.grantee_id=a.id and h.organization_id=new.organization_id where a.id=new.updated_by;
 select string_agg('Внесення '||split_part(k,'_',3)||': '||concat_ws(', ',
   case when old.amounts->>k is distinct from new.amounts->>k then 'сума '||coalesce(old.amounts->>k,'—')||' → '||coalesce(new.amounts->>k,'—') end,
   case when old.comments->>k is distinct from new.comments->>k then 'коментар '||coalesce(old.comments->>k,'—')||' → '||coalesce(new.comments->>k,'—') end),'; ' order by split_part(k,'_',3)::int)
 into changed from (select jsonb_object_keys(old.amounts||new.amounts||old.comments||new.comments) k) keys
 where old.amounts->>k is distinct from new.amounts->>k or old.comments->>k is distinct from new.comments->>k;
 if changed is null then return new; end if;
 insert into public.notifications(organization_id,user_id,type,title,body,data,event_key,telegram_status)
 select new.organization_id,recipient.user_id,'system','Інкасацію бухгалтерії відредаговано',
 'Бухгалтерія · '||to_char(new.report_date,'DD.MM.YYYY')||' · '||coalesce(actor_name,'Користувач')||E'\nЗміни: '||changed,
 jsonb_build_object('report_date',new.report_date,'version',new.version,'kind','collection_edit','url','/collection?day='||new.report_date||'&restaurant=accounting'),
 'accounting-collection-edit:'||new.report_date||':'||new.version,'skipped'
 from collection_private.edit_alert_recipients recipient join public.users u on u.id=recipient.user_id and u.organization_id=recipient.organization_id and u.is_active
 where recipient.organization_id=new.organization_id and exists(select 1 from public.user_roles ur where ur.user_id=u.id and ur.role='owner')
 on conflict(user_id,event_key) do nothing;
 return new;
end;
$$;
revoke all on function collection_private.notify_accounting_collection_edit() from public,anon,authenticated;
create trigger accounting_collection_edit_alert after update on public.accounting_collection_reports for each row execute function collection_private.notify_accounting_collection_edit();
