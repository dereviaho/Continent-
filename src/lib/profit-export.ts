import Decimal from "decimal.js";

export function confirmedReceiptMonth(month: string) {
  if (!/^(20\d{2})-(0[1-9]|1[0-2])$/.test(month)) return null;
  const [year, n] = month.split("-").map(Number);
  const until = new Date(Date.UTC(year, n, 1)).toISOString().slice(0, 10);
  return { from: month + "-01", until };
}

export function previousKyivMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Kyiv", year: "numeric", month: "2-digit" }).formatToParts(now);
  const year = Number(parts.find((p) => p.type === "year")?.value);
  const month = Number(parts.find((p) => p.type === "month")?.value);
  return new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
}

export interface ProfitReceiptLine {
  code: string | null;
  productId: string | null;
  name: string;
  unit: string;
  quantity: number | string;
  packageSize: number | string | null;
  packageUnit: string | null;
}

const unitKey = (unit: string) => unit.trim().toLowerCase().replace(/\.$/, "");
const units = [
  ["л", 1, ["л", "лтр", "l", "ltr", "литр", "литры", "літр", "літри", "liter", "litre"]],
  ["л", 1000, ["мл", "ml", "мілілітр", "миллилитр"]],
  ["кг", 1, ["кг", "kg", "кіло", "кило", "кілограм", "килограмм"]],
  ["кг", 1000, ["г", "гр", "g", "грам", "грамм"]],
] as const;
const measurement = (unit: string) => units.find(([, , aliases]) => (aliases as readonly string[]).includes(unitKey(unit)));
const packages = new Set(["шт", "штука", "шт.", "piece", "pc", "pcs", "од", "пл", "бут", "бутылка", "бутылки", "пляш", "пляшка", "пляшки", "bottle", "bottles",
  "уп", "упак", "упаковка", "пач", "пачка", "пак", "пакет", "pack", "package", "кор", "короб", "коробка", "ящ", "ящик", "box", "банка", "бан", "can", "кег", "keg"]);

export function normalizeProfitReceipt(line: ProfitReceiptLine) {
  const direct = measurement(line.unit);
  if (direct) {
    return { normalizedQuantity: new Decimal(line.quantity).div(direct[1]).toString(), normalizedUnit: direct[0], warning: null } as const;
  }
  if (!packages.has(unitKey(line.unit))) {
    return { normalizedQuantity: null, normalizedUnit: null, warning: "unknownUnit" } as const;
  }
  const packaged = line.packageUnit ? measurement(line.packageUnit) : undefined;
  let size: Decimal | null = null;
  try { if (line.packageSize != null) size = new Decimal(line.packageSize); } catch { /* invalid size */ }
  if (!packaged || !size || !size.isFinite() || !size.gt(0)) {
    return { normalizedQuantity: null, normalizedUnit: null, warning: "unknownPackage" } as const;
  }
  return {
    normalizedQuantity: new Decimal(line.quantity).times(size).div(packaged[1]).toString(),
    normalizedUnit: packaged[0], warning: null,
  } as const;
}

/** Converted units can be summed across package sizes; unconverted packages cannot. */
export function aggregateProfitReceipts(lines: readonly ProfitReceiptLine[]) {
  type Group = Omit<ProfitReceiptLine, "quantity"> & { total: Decimal; warning: ReturnType<typeof normalizeProfitReceipt>["warning"] };
  const groups = new Map<string, Group>();
  for (const line of lines) {
    const normalized = normalizeProfitReceipt(line);
    const identity = line.code ? ["code", line.code] : ["unmapped", line.productId ?? line.name];
    const unit = normalized.normalizedUnit ?? line.unit;
    let packageSize: string | null = null;
    if (!normalized.normalizedUnit && line.packageSize != null) {
      try { packageSize = new Decimal(line.packageSize).toString(); } catch { packageSize = String(line.packageSize); }
    }
    const packageUnit = normalized.normalizedUnit ? null : line.packageUnit;
    const key = JSON.stringify([...identity, unit, packageSize, packageUnit, normalized.warning]);
    const quantity = normalized.normalizedQuantity ?? line.quantity;
    const current = groups.get(key);
    if (current) current.total = current.total.plus(quantity);
    else groups.set(key, { ...line, unit, packageSize, packageUnit, warning: normalized.warning, total: new Decimal(quantity) });
  }
  return [...groups.values()]
    .map(({ total, ...line }) => ({ ...line, quantity: total.toString() }))
    .sort((a, b) => Number(!a.code) - Number(!b.code) || a.name.localeCompare(b.name, "uk") || Number(!!a.warning) - Number(!!b.warning) || a.unit.localeCompare(b.unit));
}
