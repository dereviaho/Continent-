-- An accountant approval is distinct from restaurant invoice confirmation.
-- No existing invoices are backfilled and no document is ever reinserted after a successful sync.
create table public.profit_sync_config (
  organization_id uuid primary key references public.organizations(id) on delete cascade,
  reviewer_user_id uuid not null references public.users(id)
);
alter table public.profit_sync_config enable row level security;
revoke all on public.profit_sync_config from anon, authenticated;
grant select, insert, update, delete on public.profit_sync_config to service_role;

create table public.profit_sync_jobs (
  invoice_id uuid primary key,
  organization_id uuid not null references public.organizations(id) on delete cascade,
  restaurant_id uuid not null,
  source_version integer not null,
  approved_by uuid not null,
  approved_at timestamptz not null default now(),
  status text not null default 'queued' check (status in ('queued','processing','review','sent','existing')),
  attempts integer not null default 0,
  write_started boolean not null default false,
  destination_voucher_id text,
  destination_store integer,
  reason text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.profit_sync_jobs enable row level security;
revoke all on public.profit_sync_jobs from anon, authenticated;
grant select on public.profit_sync_jobs to authenticated;
grant select, insert, update, delete on public.profit_sync_jobs to service_role;
create policy profit_sync_jobs_read on public.profit_sync_jobs for select to authenticated
  using (organization_id = public.auth_org_id() and public.can_access_restaurant(restaurant_id)
         and public.auth_role() in ('owner','accountant','restaurant_admin'));
create index profit_sync_jobs_pending on public.profit_sync_jobs (status, updated_at) where status in ('queued','processing');

create function public.enqueue_profit_sync() returns trigger
language plpgsql security definer set search_path = ''
as $$
declare v_previous_status text;
begin
  if new.status <> 'confirmed' or (old.status = 'confirmed' and old.version = new.version) then return new; end if;
  select status into v_previous_status from public.profit_sync_jobs where invoice_id=new.id for update;
  -- Source edits invalidate the accountant approval, including code-only corrections.
  update public.profit_sync_jobs set status='review',updated_at=now(),
    reason='Накладну змінено після погодження: повторно звірити перед експортом.'
    where invoice_id=new.id and source_version<>new.version
      and status in ('queued','processing','sent','existing','review');
  -- Only the configured accountant can approve by the standard confirmation RPC.
  if auth.uid() is not null and new.confirmed_by=auth.uid()
     and (old.status <> 'confirmed' or old.confirmed_at is distinct from new.confirmed_at)
     and exists (select 1 from public.profit_sync_config c where c.organization_id=new.organization_id and c.reviewer_user_id=auth.uid())
     and public.auth_role()='accountant' and coalesce(v_previous_status,'') <> 'processing' then
    insert into public.profit_sync_jobs(invoice_id,organization_id,restaurant_id,source_version,approved_by)
    values(new.id,new.organization_id,new.restaurant_id,new.version,auth.uid())
    on conflict (invoice_id) do update set
      source_version=excluded.source_version,approved_by=excluded.approved_by,approved_at=now(),status='queued',reason=null,updated_at=now()
      where profit_sync_jobs.destination_voucher_id is null and not profit_sync_jobs.write_started and profit_sync_jobs.status not in ('processing','sent','existing');
  end if;
  return new;
end;
$$;
revoke all on function public.enqueue_profit_sync() from public, anon, authenticated;
create trigger profit_sync_invoice_confirmed after update of status,version on public.invoices
for each row execute function public.enqueue_profit_sync();

-- Final review of an already confirmed restaurant invoice. Locks its source version.
create function public.approve_profit_sync(p_invoice_id uuid,p_expected_version integer) returns jsonb
language plpgsql security definer set search_path = ''
as $$
declare v_inv public.invoices%rowtype; v_job public.profit_sync_jobs%rowtype;
begin
  if auth.uid() is null or public.auth_role() is distinct from 'accountant'::public.app_role then raise exception 'forbidden' using errcode='42501'; end if;
  select * into v_inv from public.invoices where id=p_invoice_id and organization_id=public.auth_org_id() and public.can_access_restaurant(restaurant_id) for update;
  if not found then raise exception 'invoice_not_found' using errcode='P0002'; end if;
  if not exists (select 1 from public.profit_sync_config c where c.organization_id=v_inv.organization_id and c.reviewer_user_id=auth.uid()) then raise exception 'forbidden' using errcode='42501'; end if;
  if v_inv.status<>'confirmed' then raise exception 'invalid_status' using errcode='22023'; end if;
  if v_inv.version<>p_expected_version then raise exception 'version_conflict' using errcode='40001'; end if;
  select * into v_job from public.profit_sync_jobs where invoice_id=p_invoice_id for update;
  if found and (v_job.destination_voucher_id is not null or v_job.write_started or v_job.status in ('processing','sent','existing')) then return jsonb_build_object('status',v_job.status,'reason',v_job.reason); end if;
  insert into public.profit_sync_jobs(invoice_id,organization_id,restaurant_id,source_version,approved_by)
    values(v_inv.id,v_inv.organization_id,v_inv.restaurant_id,v_inv.version,auth.uid())
    on conflict (invoice_id) do update set source_version=excluded.source_version,approved_by=excluded.approved_by,approved_at=now(),status='queued',reason=null,updated_at=now()
    where profit_sync_jobs.destination_voucher_id is null and not profit_sync_jobs.write_started and profit_sync_jobs.status not in ('processing','sent','existing');
  return jsonb_build_object('status','queued');
end;
$$;
revoke all on function public.approve_profit_sync(uuid,integer) from public, anon;
grant execute on function public.approve_profit_sync(uuid,integer) to authenticated;
