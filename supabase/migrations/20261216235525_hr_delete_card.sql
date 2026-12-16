-- Card removal is explicit in the owner editor. Only associated HR records cascade.
alter table public.hr_document_drafts
  drop constraint hr_document_drafts_organization_id_owner_id_card_id_fkey,
  add constraint hr_document_drafts_organization_id_owner_id_card_id_fkey
    foreign key (organization_id, owner_id, card_id)
    references public.hr_employee_cards(organization_id, owner_id, id) on delete cascade;
alter table public.hr_employee_photos
  drop constraint hr_employee_photos_organization_id_owner_id_card_id_fkey,
  add constraint hr_employee_photos_organization_id_owner_id_card_id_fkey
    foreign key (organization_id, owner_id, card_id)
    references public.hr_employee_cards(organization_id, owner_id, id) on delete cascade;

create policy hr_owner_delete_card on public.hr_employee_cards for delete to authenticated
using (
  owner_id = (select auth.uid()) and organization_id = (select public.auth_org_id())
  and (select public.is_owner())
  and exists (select 1 from public.organizations o where o.id = organization_id and not o.is_demo)
);
grant delete on public.hr_employee_cards to authenticated;
notify pgrst, 'reload schema';
