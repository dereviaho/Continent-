import Link from "next/link";
import { ChevronRight } from "lucide-react";
import type { SessionUser } from "@/lib/auth";
import { createClient } from "@/lib/supabase/server";
import { getT } from "@/lib/i18n/server";
import { StatusBadge, EmptyState } from "@/components/common";
import { UploadChooser } from "@/components/invoices/upload-chooser";
import { formatMoney } from "@/lib/money";
import { formatDate } from "@/lib/utils";

/** Мінімалістичний головний екран співробітника ресторану. */
export async function StaffHome({ session }: { session: SessionUser }) {
  const { t, locale } = await getT();
  const supabase = await createClient();
  const { data: invoices } = await supabase
    .from("invoices")
    .select("id, invoice_number, invoice_date, status, total_amount, created_at, supplier_name_raw, suppliers(name), restaurants(name)")
    .order("created_at", { ascending: false })
    .limit(15);
  const toReview = (invoices ?? []).filter((i) => ["pending_review", "needs_fix", "recognition_error"].includes(i.status)).length;
  return (
    <div className="mx-auto max-w-xl">
      <p className="text-sm text-muted">{t("staff.hello")},</p>
      <h1 className="mb-6 text-2xl font-semibold tracking-tight">{session.fullName}</h1>
      <UploadChooser />
      {toReview > 0 ? (
        <Link href="/invoices?status=pending_review" className="mt-4 flex items-center justify-between rounded-xl bg-doubt px-4 py-3 text-sm text-yellow-900">
          <span>{t("staff.toReview")}: <b>{toReview}</b></span>
          <ChevronRight className="size-4" />
        </Link>
      ) : null}
      <h2 className="mb-3 mt-8 text-base font-semibold">{t("staff.recent")}</h2>
      <div className="overflow-hidden rounded-[var(--radius-card)] border border-line bg-white">
        {!invoices?.length ? <EmptyState text={t("inv.empty")} /> : (
          <ul className="divide-y divide-line">
            {invoices.map((i) => (
              <li key={i.id}>
                <Link href={`/invoices/${i.id}`} className="flex items-center gap-3 px-4 py-3 hover:bg-canvas/60">
                  <div className="min-w-0 flex-1">
                    <div className="truncate text-sm font-medium">{(i.suppliers as unknown as { name: string } | null)?.name ?? i.supplier_name_raw ?? t("common.unknown")}</div>
                    <div className="truncate text-xs text-muted">
                      {i.invoice_number ? `№ ${i.invoice_number} · ` : ""}{formatDate(i.invoice_date ?? i.created_at, locale)} · {(i.restaurants as unknown as { name: string } | null)?.name}
                    </div>
                  </div>
                  <div className="flex flex-col items-end gap-1">
                    <StatusBadge status={i.status} t={t} />
                    {i.total_amount ? <span className="text-xs tabular text-muted">{formatMoney(i.total_amount, locale)}</span> : null}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        )}
      </div>
    </div>
  );
}
