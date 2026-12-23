"use client";
import { Field, Input, Select } from "@/components/ui/input";
import { useT } from "@/lib/i18n/client";
import { normalizeUnit } from "@/lib/normalize";

const PACKAGE_UNITS = ["л", "мл", "кг", "г"];

export function InvoicePackagingFields({ unit, size, measurement, sizeDoubt, measurementDoubt, onSize, onMeasurement }: {
  unit: string; size: string; measurement: string;
  sizeDoubt?: boolean; measurementDoubt?: boolean;
  onSize: (value: string) => void; onMeasurement: (value: string) => void;
}) {
  const {t}=useT();
  const sizeLabel=t(normalizeUnit(unit)==="шт" ? "inv.pieceCapacity" : "inv.packageCapacity");
  const measurementLabel=t("inv.packageMeasurement");
  return <section className="col-span-12 rounded-lg border border-line p-2" aria-label={t("inv.packagingDetails")}>
    <h4 className="text-xs font-medium">{t("inv.packagingDetails")}</h4>
    <div className="mt-2 grid grid-cols-2 gap-2">
      <Field label={sizeLabel}>
        <Input aria-label={sizeLabel} className="h-9" inputMode="decimal" value={size} placeholder="—" doubt={sizeDoubt} onChange={e=>onSize(e.target.value)} />
      </Field>
      <Field label={measurementLabel}>
        <Select aria-label={measurementLabel} className="h-9" value={measurement} doubt={measurementDoubt} onChange={e=>onMeasurement(e.target.value)}>
          <option value="">—</option>
          {PACKAGE_UNITS.map(u=><option key={u} value={u}>{u}</option>)}
          {measurement&&!PACKAGE_UNITS.includes(measurement)?<option value={measurement}>{measurement}</option>:null}
        </Select>
      </Field>
    </div>
    <p className="mt-1 text-xs text-muted">{t("inv.packageOptionalHelp")}</p>
    {normalizeUnit(unit)==="пл"&&(!size||!PACKAGE_UNITS.includes(measurement))?<p className="mt-1 text-xs text-yellow-800">{t("inv.packageMissing")}</p>:null}
  </section>;
}
