-- Excluded household-only receipts are not failed imports. Existing records are not changed.
alter table public.profit_sync_jobs drop constraint profit_sync_jobs_status_check;
alter table public.profit_sync_jobs add constraint profit_sync_jobs_status_check check(status in ('queued','processing','review','sent','existing','excluded'));

create or replace function public.enqueue_profit_sync() returns trigger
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
      and status in ('queued','processing','sent','existing','review','excluded');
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
