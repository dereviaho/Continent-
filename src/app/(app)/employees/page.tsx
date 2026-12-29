import { loadMarketEmployeeDirectory } from "@/lib/market-employee-directory.server";
import { MarketEmployeeDialog } from "@/components/forms/market-employee-dialog";
import { requireCapability } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { loadCollectionEmployeeDirectory } from "@/lib/collection-employee-directory.server";
import { loadHrEmployeeDirectory } from "@/lib/hr-employee-directory.server";
import { Card } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { PageHeader } from "@/components/common";
import { HrEmployeeActions } from "@/components/forms/hr-employee-actions";
import { EmployeeActions, EmployeeDialog } from "@/components/forms/employee-forms";

const directoryText = {
  uk: { collectionRole: "Тільки інкасація", collectionError: "Не вдалося завантажити список доступів до інкасації.", role: "Тільки документація", pending: "Очікує активації", unavailable: "Не вдалося перевірити",
    readError: "Не вдалося завантажити список доступів до документації. Оновіть сторінку." },
  ru: { collectionRole: "Только инкассация", collectionError: "Не удалось загрузить список доступов к инкассации.", role: "Только документация", pending: "Ожидает активации", unavailable: "Не удалось проверить",
    readError: "Не удалось загрузить список доступов к документации. Обнови страницу." },
  en: { collectionRole: "Collection only", collectionError: "Could not load collection access.", role: "Documentation only", pending: "Activation pending", unavailable: "Unable to verify",
    readError: "Could not load Documentation access. Refresh to try again." },
} as const;

export default async function EmployeesPage() {
  const session = await requireCapability("manageEmployees");
  const { t } = await getT();
  const supabase = await createClient();
  const labels = directoryText[session.locale] ?? directoryText.uk;
  const [{ data: users }, { data: restaurants }, hrEmployees, collectionEmployees,marketEmployees] = await Promise.all([
    supabase.from("users").select("id, email, full_name, position, is_active, notify_prefs, telegram_chat_id, user_roles(role), restaurant_users(restaurant_id)").order("full_name"),
    supabase.from("restaurants").select("id, name").eq("is_archived", false).order("sort_order"),
    loadHrEmployeeDirectory(session),
    loadCollectionEmployeeDirectory(session),
    loadMarketEmployeeDirectory(session),
  ]);
  const rName = new Map((restaurants ?? []).map((r) => [r.id, r.name]));
  return (
    <div>
      <PageHeader title={t("emp.title")} actions={<><EmployeeDialog restaurants={restaurants ?? []} selfId={session.id}/>{!session.isDemoOrg&&<MarketEmployeeDialog/>}</>} />
      {hrEmployees === null && <p role="status" className="mb-3 text-sm text-muted">{labels.readError}</p>}
      {marketEmployees===null&&<p role="status">Не вдалося завантажити закупівельників.</p>}
      {collectionEmployees === null && <p role="status" className="mb-3 text-sm text-muted">{labels.collectionError}</p>}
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
            {(hrEmployees ?? []).map((u) => (
              <Tr key={`hr:${u.id}`} className={u.status === "disabled" ? "opacity-50" : ""}>
                <Td><div className="font-medium">{u.name}</div>{u.email && <div className="text-xs text-muted">{u.email}</div>}</Td>
                <Td><Badge tone="blue">{labels.role}</Badge></Td>
                <Td className="text-muted">—</Td>
                <Td className="text-muted">—</Td>
                <Td>
                  {u.status === "active" ? <Badge tone="green">{t("emp.active")}</Badge>
                    : u.status === "disabled" ? <Badge tone="red">{t("emp.inactive")}</Badge>
                    : <Badge tone="neutral">{labels[u.status]}</Badge>}
                </Td>
                <Td><HrEmployeeActions id={u.id} name={u.name} enabled={u.enabled} canReset={u.status === "active"} locale={session.locale} /></Td>
              </Tr>
            ))}
            {(collectionEmployees ?? []).map((u) => (
              <Tr key={`collection:${u.id}`} className={u.status === "disabled" ? "opacity-50" : ""}>
                <Td><div className="font-medium">{u.name}</div>{u.email && <div className="text-xs text-muted">{u.email}</div>}</Td>
                <Td><Badge tone="blue">{labels.collectionRole}</Badge></Td>
                <Td className="text-sm">{t("common.all")}</Td>
                <Td className="text-muted">—</Td>
                <Td>{u.status === "active" ? <Badge tone="green">{t("emp.active")}</Badge>
                  : u.status === "disabled" ? <Badge tone="red">{t("emp.inactive")}</Badge>
                  : <Badge tone="neutral">{labels[u.status]}</Badge>}</Td>
                <Td><HrEmployeeActions id={u.id} name={u.name} enabled={u.enabled} canReset={u.status === "active" || u.status === "pending"} locale={session.locale} scope="collection" /></Td>
              </Tr>
            ))}
            {(marketEmployees??[]).map(u=><Tr key={"market:"+u.id}><Td><div className="font-medium">{u.name}</div><div className="text-xs text-muted">{u.email}</div></Td><Td><Badge tone="blue">{session.locale==="ru"?"Закупщик Л":session.locale==="en"?"Market buyer":"Закупівельник Л"}</Badge></Td><Td>{t("common.all")}</Td><Td>—</Td><Td><Badge tone={u.enabled?"green":"red"}>{t(u.enabled?"emp.active":"emp.inactive")}</Badge></Td><Td><HrEmployeeActions id={u.id} name={u.name} enabled={u.enabled} canReset={u.enabled} locale={session.locale} scope="market"/></Td></Tr>)}
          </tbody>
        </Table>
      </Card>
    </div>
  );
}
