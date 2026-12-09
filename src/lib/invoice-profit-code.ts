import Decimal from "decimal.js";
import { normalizeText, normalizeUnit } from "./normalize";

export interface InvoiceProfitAlias {
  normalized_name: string;
  unit: string;
  pack_key: string;
  profit_code: string;
}

export function profitAliasKey(name: string, unit: string, size: string | number | null, sizeUnit: string | null) {
  let pack = "";
  if (size !== null && String(size).trim()) {
    try {
      const value = new Decimal(String(size).trim().replace(",", "."));
      if (!value.isFinite() || value.isNegative() || value.isZero()) return null;
      const u = sizeUnit ? normalizeUnit(sizeUnit) : "";
      pack = u === "мл" ? value.div(1000).toFixed() + ":л"
        : u === "г" ? value.div(1000).toFixed() + ":кг" : value.toFixed() + ":" + u;
    } catch { return null; }
  }
  const normalized = normalizeText(name);
  return normalized ? JSON.stringify([normalized, normalizeUnit(unit), pack]) : null;
}

export function invoiceLineProfitCode(line: { profit_code?: string | null; profit_code_set?: boolean; products?: { profit_code?: string | null } | null }) {
  return line.profit_code_set ? line.profit_code ?? null : line.profit_code ?? line.products?.profit_code ?? null;
}
