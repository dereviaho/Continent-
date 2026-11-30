"use client";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { FormDialog, ToggleButton } from "./simple-form";

function fields(t: (k: string) => string) {
  return [
    { name: "name", label: t("common.name"), required: true },
    { name: "edrpou", label: t("inv.edrpou"), inputMode: "numeric" as const, span: 1 as const },
    { name: "contact_person", label: t("sup.contact"), span: 1 as const },
    { name: "phone", label: t("sup.phone"), inputMode: "tel" as const, span: 1 as const },
    { name: "email", label: t("sup.email"), type: "email" as const, span: 1 as const },
    { name: "address", label: t("sup.address") },
    { name: "iban", label: t("sup.iban"), placeholder: "UA..." },
    { name: "bank_name", label: t("sup.bank") },
    { name: "notes", label: t("sup.notes"), type: "textarea" as const },
  ];
}

export function SupplierCreate() {
  const { t } = useT();
  return <FormDialog trigger={<Button><Plus /> {t("sup.add")}</Button>} title={t("sup.add")} url="/api/suppliers" fields={fields(t)} />;
}

export function SupplierEdit({ s }: { s: Record<string, unknown> & { id: string; is_archived: boolean } }) {
  const { t } = useT();
  return (
    <div className="flex gap-2">
      <FormDialog trigger={<Button variant="outline"><Pencil /> {t("common.edit")}</Button>} title={t("common.edit")} url={`/api/suppliers/${s.id}`} method="PATCH" initial={s} fields={fields(t)} />
      <ToggleButton variant="outline" url={`/api/suppliers/${s.id}`} body={{ is_archived: !s.is_archived }} label={s.is_archived ? t("common.restore") : t("common.archive")} />
    </div>
  );
}
