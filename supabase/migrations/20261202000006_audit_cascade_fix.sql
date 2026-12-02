-- CONTINENT CONTROL — виправлення: каскадне видалення організації падало на тригері журналу
-- (запис audit_logs посилався на організацію, яку саме видаляють). Дані не змінюються.

create or replace function public.audit_trigger()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_org uuid;
  v_id text;
  v_old jsonb;
  v_new jsonb;
begin
  if tg_op = 'DELETE' then
    v_old := to_jsonb(old);
  elsif tg_op = 'INSERT' then
    v_new := to_jsonb(new);
  else
    v_old := to_jsonb(old);
    v_new := to_jsonb(new);
    -- не логувати оновлення без змін (крім службових полів)
    if (v_old - 'updated_at' - 'version') = (v_new - 'updated_at' - 'version') then
      return new;
    end if;
  end if;
  v_org := coalesce((coalesce(v_new, v_old) ->> 'organization_id')::uuid,
                    case when tg_table_name = 'organizations' then (coalesce(v_new, v_old) ->> 'id')::uuid end,
                    (select r.organization_id from public.restaurants r
                       where r.id = (coalesce(v_new, v_old) ->> 'restaurant_id')::uuid));
  -- організацію видаляють (каскадне видалення) — журналювати нікуди, пропускаємо
  if v_org is not null and not exists (select 1 from public.organizations where id = v_org) then
    return coalesce(new, old);
  end if;
  v_id := coalesce(v_new, v_old) ->> 'id';
  if v_id is null then
    v_id := coalesce(coalesce(v_new, v_old) ->> 'user_id', '') || ':' ||
            coalesce(coalesce(v_new, v_old) ->> 'restaurant_id', coalesce(v_new, v_old) ->> 'key', '');
  end if;
  -- не зберігати сирі відповіді AI у журналі (розмір)
  v_old := v_old - 'recognition';
  v_new := v_new - 'recognition';
  insert into public.audit_logs (organization_id, user_id, action, entity, entity_id, old_data, new_data)
  values (v_org, auth.uid(), lower(tg_op), tg_table_name, v_id, v_old, v_new);
  return coalesce(new, old);
end $$;
