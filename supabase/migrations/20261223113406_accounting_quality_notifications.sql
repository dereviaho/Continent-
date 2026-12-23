-- Targeted accounting quality alerts. No delivery outside Continent Control.
create table public.accounting_quality_config (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  reviewer_user_id uuid not null references public.users(id)
);
alter table public.accounting_quality_config enable row level security;
revoke all on public.accounting_quality_config from anon, authenticated;
grant select,insert,update,delete on public.accounting_quality_config to service_role;

create function public.notify_accounting_quality(p_org uuid,p_title text,p_body text,p_url text,p_event text,p_invoice uuid default null) returns void
language plpgsql security definer set search_path=''
as $$
begin
  insert into public.notifications(organization_id,user_id,type,title,body,data,event_key,telegram_status)
  select c.organization_id,c.reviewer_user_id,'system',p_title,p_body,
    jsonb_strip_nulls(jsonb_build_object('kind','accounting_quality','url',p_url,'invoice_id',p_invoice)),p_event,'skipped'
  from public.accounting_quality_config c
  join public.users u on u.id=c.reviewer_user_id and u.organization_id=c.organization_id and u.is_active
  join public.user_roles ur on ur.user_id=u.id and ur.organization_id=c.organization_id and ur.role='accountant'
  where c.organization_id=p_org
  on conflict(user_id,event_key) do nothing;
end;
$$;
revoke all on function public.notify_accounting_quality(uuid,text,text,text,text,uuid) from public, anon, authenticated;
create function public.accounting_supplier_created() returns trigger language plpgsql security definer set search_path=''
as $$
begin
  perform public.notify_accounting_quality(new.organization_id,'Новий постачальник',
    'Додано постачальника: '||coalesce(new.name,'—')||'. Перевірте назву, реквізити та юридичну особу.',
    '/suppliers/'||new.id::text,'quality:supplier:'||new.id::text,null);
  return new;
end;
$$;
revoke all on function public.accounting_supplier_created() from public,anon,authenticated;
create trigger accounting_supplier_created after insert on public.suppliers for each row execute function public.accounting_supplier_created();

create function public.accounting_invoice_revision() returns trigger language plpgsql security definer set search_path=''
as $$
declare v_number text; v_restaurant text;
begin
  select i.invoice_number,r.name into v_number,v_restaurant
    from public.invoices i left join public.restaurants r on r.id=i.restaurant_id
    where i.id=new.invoice_id and i.organization_id=new.organization_id;
  perform public.notify_accounting_quality(new.organization_id,'Змінено накладну (звірка)',
    coalesce(v_restaurant,'—')||' · №'||coalesce(v_number,'—')||'. Версія '||new.revision::text
    ||'. Причина: '||coalesce(nullif(btrim(new.reason),''),'не зазначена')||'. Перевірте виправлення за оригіналом.',
    '/invoices/'||new.invoice_id::text,'quality:revision:'||new.id::text,new.invoice_id);
  return new;
end;
$$;
revoke all on function public.accounting_invoice_revision() from public,anon,authenticated;
create trigger accounting_invoice_revision after insert on public.invoice_revisions for each row execute function public.accounting_invoice_revision();

create function public.accounting_invoice_rework() returns trigger language plpgsql security definer set search_path=''
as $$
declare v_restaurant text; v_title text; v_comment text;
begin
  v_comment:=coalesce(nullif(btrim(new.review_comment),''),'Причина не зазначена.');
  if new.status='needs_fix' and (
     (old.status is distinct from new.status and old.status<>'recognizing') or
     (new.review_comment is distinct from old.review_comment and nullif(btrim(new.review_comment),'') is not null)
  ) then
    select name into v_restaurant from public.restaurants where id=new.restaurant_id;
    v_title:=case when lower(v_comment) ~ '(штамп|печатк|печат[ьи]|stamp)' then 'Невірний штамп / печатка' else 'Накладна потребує переробки' end;
    perform public.notify_accounting_quality(new.organization_id,v_title,
      coalesce(v_restaurant,'—')||' · №'||coalesce(new.invoice_number,'—')||E'\n'||v_comment,
      '/invoices/'||new.id::text,'quality:rework:'||new.id::text||':'||txid_current()::text,new.id);
  end if;
  return new;
end;
$$;
revoke all on function public.accounting_invoice_rework() from public,anon,authenticated;
create trigger accounting_invoice_rework after update of status,review_comment on public.invoices for each row execute function public.accounting_invoice_rework();
