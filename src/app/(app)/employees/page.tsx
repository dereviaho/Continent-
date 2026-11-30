import { requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/common";
import { EmployeeActions, EmployeeDialog } from "@/components/forms/employee-forms";

export default async function EmployeesPage() {
  const session = await requireCapability("manageEmployees");
  const { t } = await getT();
  const supabase = await createClient();
  const [{ data: users }, { data: restaurants }] = await Promise.all([
    supabase.from("users").select("id, email, full_name, position, is_active, notify_prefs, telegram_chat_id, user_roles(role), restaurant_users(restaurant_id)").order("full_name"),
    supabase.from("restaurants").select("id, name").eq("is_archived", false).order("sort_order"),
  ]);
  const rName = new Map((restaurants ?? []).map((r) => [r.id, r.name]));
  return (
    <div>
      <PageHeader title={t("emp.title")} actions={<EmployeeDialog restaurants={restaurants ?? []} selfId={session.id} />} />
      <Card className="overflow-hidden">
        <Table>
          <thead><tr><Th>{t("emp.fullName")}</Th><Th>{t("emp.role")}</Th><Th>{t("emp.restaurants")}</Th><Th>{t("emp.telegram")}</Th><Th>{t("common.status")}</Th><Th /></tr></thead>
          <tbody>
            {(users ?? []).map((u) => {
              const role = (u.user_roles as { role: string }[])[0]?.role ?? "—";
              const rids = (u.restaurant_users as { restaurant_id: string }[]).map((r) => r.restaurant_id);
              return (
                <Tr key={u.id} className={u.is_active ? "" : "opacity-50"}>
                  <Td><div className="font-medium">{u.full_name}</div><div className="text-xs text-muted">{u.email}{u.position ? ` · ${u.position}` : ""}</div></Td>
                  <Td><Badge tone={role === "owner" ? "dark" : role === "accountant" ? "blue" : "neutral"}>{t(`role.${role}`)}</Badge></Td>
                  <Td className="text-sm">{role === "restaurant_admin" ? rids.map((r) => rName.get(r)).filter(Boolean).join(", ") : t("common.all")}</Td>
                  <Td>{u.telegram_chat_id ? <Badge tone="green">✓</Badge> : <span className="text-muted">—</span>}</Td>
                  <Td>{u.is_active ? <Badge tone="green">{t("emp.active")}</Badge> : <Badge tone="red">{t("emp.inactive")}</Badge>}</Td>
                  <Td>
                    <div className="flex justify-end">
                      <EmployeeDialog restaurants={restaurants ?? []} selfId={session.id}
                        initial={{ id: u.id, email: u.email, full_name: u.full_name, position: u.position, role, restaurant_ids: rids, is_active: u.is_active, notify_prefs: u.notify_prefs as Record<string, boolean>, telegram_chat_id: u.telegram_chat_id }} />
                      <EmployeeActions id={u.id} active={u.is_active} isSelf={u.id === session.id} />
                    </div>
                  </Td>
                </Tr>
              );
            })}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
