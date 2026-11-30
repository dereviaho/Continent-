"use client";
import { Pencil, Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { useT } from "@/lib/i18n/client";
import { FormDialog, ToggleButton } from "./simple-form";

export function RestaurantCreate() {
  const { t } = useT();
  return (
    <FormDialog trigger={<Button><Plus /> {t("rest.add")}</Button>} title={t("rest.add")} url="/api/restaurants"
      fields={[{ name: "name", label: t("common.name"), required: true }, { name: "address", label: t("rest.address") }]} />
  );
}

export function RestaurantEdit({ r }: { r: { id: string; name: string; address: string | null; is_archived: boolean } }) {
  const { t } = useT();
  return (
    <div className="flex gap-1">
      <FormDialog trigger={<Button size="sm" variant="ghost"><Pencil /></Button>} title={t("common.edit")} url={`/api/restaurants/${r.id}`} method="PATCH" initial={r}
        fields={[{ name: "name", label: t("common.name"), required: true }, { name: "address", label: t("rest.address") }]} />
      <ToggleButton url={`/api/restaurants/${r.id}`} body={{ is_archived: !r.is_archived }} label={r.is_archived ? t("common.restore") : t("common.archive")} />
    </div>
  );
}
