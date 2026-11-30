import Link from "next/link";
import { requireSession } from "@/lib/auth";
import { can } from "@/lib/permissions";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { aiStatus } from "@/lib/ai";
import { env, isTelegramConfigured } from "@/lib/env";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Table, Td, Th, Tr } from "@/components/ui/table";
import { Badge } from "@/components/ui/badge";
import { PageHeader, Pagination } from "@/components/common";
import { OrgSettingsForm, ProfileForm, TelegramConnect } from "@/components/forms/settings-forms";
import { formatDateTime } from "@/lib/utils";

const AUDIT_PAGE = 50;

function summarize(oldD: Record<string, unknown> | null, newD: Record<string, unknown> | null): string {
  if (!oldD && newD) return Object.entries(newD).filter(([k, v]) => !["id", "organization_id", "created_at", "updated_at"].includes(k) && v !== null && typeof v !== "object").slice(0, 4).map(([k, v]) => `${k}=${v}`).join(", ");
  if (oldD && newD) return Object.keys(newD).filter((k) => !["updated_at", "version"].includes(k) && JSON.stringify(oldD[k]) !== JSON.stringify(newD[k])).slice(0, 6)
    .map((k) => `${k}: ${typeof oldD[k] === "object" ? "…" : oldD[k] ?? "∅"} → ${typeof newD[k] === "object" ? "…" : newD[k] ?? "∅"}`).join("; ");
  return "";
}

export default async function SettingsPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const session = await requireSession();
  const sp = await searchParams;
  const { t, locale } = await getT();
  const supabase = await createClient();
  const isOwner = can(session.role, "manageSettings");
  const auditPage = Math.max(1, Number(sp.page) || 1);
  const [{ data: me }, { data: settings }, audit, { data: people }] = await Promise.all([
    supabase.from("users").select("full_name, notify_prefs, telegram_chat_id").eq("id", session.id).single(),
    supabase.from("settings").select("key, value"),
    isOwner ? supabase.from("audit_logs").select("id, action, entity, entity_id, user_id, old_data, new_data, created_at", { count: "exact" }).order("created_at", { ascending: false }).range((auditPage - 1) * AUDIT_PAGE, auditPage * AUDIT_PAGE - 1) : Promise.resolve({ data: [], count: 0 }),
    isOwner ? supabase.from("users").select("id, full_name") : Promise.resolve({ data: [] }),
  ]);
  const get = (k: string, d: number) => Number(settings?.find((s) => s.key === k)?.value ?? d);
  const ai = aiStatus();
  const userName = new Map((people ?? []).map((p: { id: string; full_name: string }) => [p.id, p.full_name]));

  return (
    <div>
      <PageHeader title={t("set.title")} />
      <div className="grid gap-4 xl:grid-cols-3">
        <Card><CardHeader><CardTitle>{t("set.profile")}</CardTitle></CardHeader><CardContent>
          <ProfileForm fullName={me?.full_name ?? ""} prefs={(me?.notify_prefs ?? {}) as Record<string, boolean>} showAlerts={can(session.role, "viewFinance")} />
        </CardContent></Card>
        <Card><CardHeader><CardTitle>{t("set.telegram")}</CardTitle></CardHeader><CardContent>
          <TelegramConnect configured={isTelegramConfigured()} connected={Boolean(me?.telegram_chat_id)} isOwner={isOwner} />
        </CardContent></Card>
        <Card><CardHeader><CardTitle>{t("set.ai")}</CardTitle>{ai.configured ? <Badge tone="green">{t("common.configured")}</Badge> : <Badge tone="red">{t("common.notConfigured")}</Badge>}</CardHeader><CardContent className="space-y-2 text-sm">
          <div className="flex justify-between"><span className="text-muted">{t("set.aiProvider")}</span><span>{ai.provider}</span></div>
          <div className="flex justify-between"><span className="text-muted">{t("set.aiModel")}</span><span>{ai.model}</span></div>
          {!ai.configured ? <p className="rounded-lg bg-doubt p-3 text-yellow-900">{ai.demoFallback ? t("set.aiDemo") : t("set.aiNotConfigured")}</p> : null}
        </CardContent></Card>
        {isOwner ? (
          <>
            <Card><CardHeader><CardTitle>{t("set.organization")}</CardTitle></CardHeader><CardContent>
              <OrgSettingsForm orgName={session.organizationName} minPct={get("price_alert_min_pct", 0)} tolerance={get("math_tolerance", 0.05)} />
            </CardContent></Card>
            <Card><CardHeader><CardTitle>{t("nav.settings")}</CardTitle></CardHeader><CardContent className="space-y-2 text-sm">
              <Link className="block rounded-lg bg-canvas px-3 py-2 hover:bg-line" href="/restaurants">{t("set.restaurants")}</Link>
              <Link className="block rounded-lg bg-canvas px-3 py-2 hover:bg-line" href="/products?tab=categories">{t("set.categories")}</Link>
              <Link className="block rounded-lg bg-canvas px-3 py-2 hover:bg-line" href="/employees">{t("nav.employees")}</Link>
            </CardContent></Card>
            <Card><CardHeader><CardTitle>{t("set.backup")}</CardTitle></CardHeader><CardContent><p className="text-sm text-muted">{t("set.backupHint")}</p>
              {env.demoMode ? <p className="mt-3 text-xs text-yellow-800">{t("common.demoBanner")}</p> : null}</CardContent></Card>
          </>
        ) : null}
      </div>
      {isOwner ? (
        <Card className="mt-6 overflow-hidden">
          <CardHeader><CardTitle>{t("set.audit")}</CardTitle><span className="text-sm text-muted">{audit.count ?? 0}</span></CardHeader>
          <CardContent className="px-0">
            <Table>
              <thead><tr><Th>{t("audit.time")}</Th><Th>{t("audit.user")}</Th><Th>{t("audit.action")}</Th><Th>{t("audit.entity")}</Th><Th>{t("audit.changes")}</Th></tr></thead>
              <tbody>
                {(audit.data ?? []).map((a) => (
                  <Tr key={a.id}>
                    <Td className="whitespace-nowrap text-xs">{formatDateTime(a.created_at, locale)}</Td>
                    <Td className="whitespace-nowrap text-xs">{a.user_id ? userName.get(a.user_id) ?? a.user_id.slice(0, 8) : "system"}</Td>
                    <Td><Badge tone={a.action === "delete" ? "red" : a.action === "insert" ? "green" : "neutral"}>{a.action}</Badge></Td>
                    <Td className="text-xs">{a.entity}{a.entity === "invoices" && a.entity_id ? <> · <Link className="underline" href={`/invoices/${a.entity_id}`}>{String(a.entity_id).slice(0, 8)}</Link></> : null}</Td>
                    <Td className="max-w-[480px] truncate text-xs text-muted" title={summarize(a.old_data as never, a.new_data as never)}>{summarize(a.old_data as never, a.new_data as never)}</Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination base="/settings" sp={sp} page={auditPage} total={audit.count ?? 0} pageSize={AUDIT_PAGE} t={t} />
          </CardContent>
        </Card>
      ) : null}
    </div>
  );
}
