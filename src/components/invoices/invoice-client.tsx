"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { Loader2, Pencil, RefreshCw, Trash2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogTrigger, DialogClose } from "@/components/ui/dialog";
import { useT } from "@/lib/i18n/client";
import { useToast } from "@/components/toast";
import { api, errorText } from "@/lib/client-api";
import { InvoiceEditor, type EditorInitial } from "./invoice-editor";
import type { ProfitEntry } from "@/lib/profit-match";

/** Опитування статусу, поки ІІ розпізнає документ. */
export function RecognitionPoller({ invoiceId }: { invoiceId: string }) {
  const router = useRouter();
  useEffect(() => {
    const id = setInterval(async () => {
      const res = await fetch(`/api/invoices/${invoiceId}/status`, { cache: "no-store" }).then((r) => r.json()).catch(() => null);
      if (res && res.status !== "recognizing" && res.status !== "uploaded") {
        clearInterval(id);
        router.refresh();
      }
    }, 2500);
    return () => clearInterval(id);
  }, [invoiceId, router]);
  return null;
}

export function RetryButton({ invoiceId }: { invoiceId: string }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Button variant="outline" disabled={busy} onClick={async () => {
      setBusy(true);
      try {
        await api(`/api/invoices/${invoiceId}/recognize`, { body: {} });
        router.refresh();
      } catch (e) {
        toast(errorText(t, e), "error");
      } finally {
        setBusy(false);
      }
    }}>
      {busy ? <Loader2 className="animate-spin" /> : <RefreshCw />} {t("inv.retry")}
    </Button>
  );
}

export function DeleteInvoiceButton({ invoiceId }: { invoiceId: string }) {
  const { t } = useT();
  const toast = useToast();
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <Dialog>
      <DialogTrigger asChild>
        <Button variant="ghost" className="text-up hover:bg-up-soft"><Trash2 /> {t("common.delete")}</Button>
      </DialogTrigger>
      <DialogContent title={t("common.confirmAction")} description={t("inv.deleteConfirm")}>
        <div className="flex justify-end gap-2">
          <DialogClose asChild><Button variant="ghost">{t("common.cancel")}</Button></DialogClose>
          <Button variant="danger" disabled={busy} onClick={async () => {
            setBusy(true);
            try {
              await api(`/api/invoices/${invoiceId}`, { method: "DELETE" });
              router.push("/invoices");
              router.refresh();
            } catch (e) {
              toast(errorText(t, e), "error");
              setBusy(false);
            }
          }}>{t("common.delete")}</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

/** Підтверджена накладна: перегляд або редагування (керівник/бухгалтер). */
export function ConfirmedEditToggle(props: {
  invoiceId: string; version: number; initial: EditorInitial; tolerance: number;
  categories: { id: string; code: string | null; name: string }[]; suppliers: { id: string; name: string; edrpou: string | null }[];
  canEdit: boolean; profitCatalogue: readonly ProfitEntry[]; children: React.ReactNode;
}) {
  const { t } = useT();
  const [editing, setEditing] = useState(false);
  if (editing && props.canEdit) {
    return <InvoiceEditor invoiceId={props.invoiceId} version={props.version} initial={props.initial} mode="edit" canEditWeights categories={props.categories}
      suppliers={props.suppliers} profitCatalogue={props.profitCatalogue} canMarkFix={false} tolerance={props.tolerance} onCancel={() => setEditing(false)} />;
  }
  return (
    <div>
      {props.canEdit ? (
        <div className="mb-3 flex justify-end">
          <Button variant="outline" size="sm" onClick={() => setEditing(true)}><Pencil /> {t("common.edit")}</Button>
        </div>
      ) : null}
      {props.children}
    </div>
  );
}
