import Link from "next/link";
import { ArrowRight, ChevronRight } from "lucide-react";
import { PageHeader } from "@/components/common";
import { Badge } from "@/components/ui/badge";
import { requireCapability } from "@/lib/auth";
import { getT } from "@/lib/i18n/server";
import { createClient } from "@/lib/supabase/server";
import { formatDate } from "@/lib/utils";

const PAGE_SIZE = 40;

export default async function TransferHistoryPage({ searchParams }: { searchParams: Promise<{ page?: string }> }) {
  const session = await requireCapability("viewAllRestaurants");
  const [{ t, locale }, db, params] = await Promise.all([getT(), createClient(), searchParams]);
  const parsed = Number(params.page);
  const page = /^\d+$/.test(params.page ?? "") && Number.isSafeInteger(parsed) && parsed >= 1 && parsed <= 50_000_000 ? parsed : 1;
  const start = (page - 1) * PAGE_SIZE;

  const [history, directory] = await Promise.all([
    db.from("stock_transfers")
      .select("id,source_restaurant_id,destination_restaurant_id,transfer_date,transfer_number,received_at")
      .eq("organization_id", session.organizationId)
      .order("transfer_date", { ascending: false }).order("created_at", { ascending: false }).order("id")
      .range(start, start + PAGE_SIZE),
    db.from("restaurants").select("id,name").eq("organization_id", session.organizationId),
  ]);
  const rows = history.data ?? [];
  const names = new Map((directory.data ?? []).map((r) => [r.id, r.name]));
  const pageHref = (n: number) => n === 1 ? "/transfers" : `/transfers?page=${n}`;
  const hasError = history.error || directory.error;
  const linkStyle = "rounded-lg border border-line bg-white px-4 py-2 text-sm font-medium hover:border-graphite/30";

  return (
    <div>
      <PageHeader title={t("transfer.history")} />
      {hasError ? (
        <p role="alert" className="text-sm text-up">{t("transfer.historyError")}</p>
      ) : (
        <>
          {rows.length === 0 ? <p className="text-sm text-muted">{t(page === 1 ? "transfer.historyEmpty" : "common.noData")}</p> : (
            <ul className="space-y-3">
              {rows.slice(0, PAGE_SIZE).map((row) => (
                <li key={row.id}>
                  <Link href={{ pathname: "/invoices/upload", query: { transfer: row.id, month: row.transfer_date.slice(0, 7) } }}
                    prefetch={false} className="flex items-center gap-3 rounded-[var(--radius-card)] border border-line bg-white p-4 transition hover:border-graphite/30">
                    <div className="min-w-0 flex-1 space-y-2">
                      <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-sm font-semibold">
                        <span className="break-words">{names.get(row.source_restaurant_id) ?? t("transfer.unknown")}</span>
                        <ArrowRight aria-hidden className="size-4 shrink-0 text-muted" />
                        <span className="break-words">{names.get(row.destination_restaurant_id) ?? t("transfer.unknown")}</span>
                      </div>
                      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted">
                        <time dateTime={row.transfer_date}>{formatDate(row.transfer_date, locale)}</time>
                        <span className="break-all">№ {row.transfer_number}</span>
                        <Badge tone={row.received_at ? "green" : "yellow"}>{t(row.received_at ? "transfer.received" : "transfer.unacknowledged")}</Badge>
                      </div>
                    </div>
                    <ChevronRight aria-hidden className="size-4 shrink-0 text-muted" />
                  </Link>
                </li>
              ))}
            </ul>
          )}
          {(page > 1 || rows.length > PAGE_SIZE) && (
            <nav aria-label={t("transfer.history")} className="mt-4 flex justify-between gap-3">
              {page > 1 ? <Link className={linkStyle} href={pageHref(page - 1)}>{t("common.back")}</Link> : <span />}
              {rows.length > PAGE_SIZE && <Link className={linkStyle} href={pageHref(page + 1)}>{t("common.next")}</Link>}
            </nav>
          )}
        </>
      )}
    </div>
  );
}
