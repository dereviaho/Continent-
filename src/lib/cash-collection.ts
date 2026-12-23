import { z } from "zod";
import { validInvoiceExportDay } from "./invoice-export-date";

// Order and wording follow the visible rows of the submitted reference sheet.
// The amounts are independent: no guessed formula combines turnover/payment channels.
export const COLLECTION_ROWS = [
  { key: "turnover", label: "виторг (к)" },
  { key: "service", label: "обсл" },
  { key: "turnover_subtotal", label: "", kind: "subtotal", accessibleLabel: "Підсумок виторгу та обслуговування" },
  { key: "minibar", label: "Міні бар" },
  { key: "staff_menu", label: "Штат меню" },
  { key: "things", label: "Речі" },
  { key: "hotel", label: "Готель" },
  { key: "house_rent", label: "Оренда будиночків" },
  { key: "generator_rent", label: "Оренда генератора" },
  { key: "zoo_extra", label: "Додатково ЗОО" },
  { key: "used_oil", label: "Відпрацьована олія" },
  { key: "projector_rent", label: "Оренда проектора" },
  { key: "sauna", label: "Сауна" },
  { key: "broken_dishes", label: "Бій посуду" },
  { key: "cash_tov", label: "Готівка ТОВ" },
  { key: "card_tov", label: "к/к ТОВ" },
  { key: "mono_tov", label: "МОНО ТОВ" },
  { key: "mono_tov_hall2", label: "МОНО ТОВ 2-й зал" },
  { key: "bank_tov", label: "Безнал ТОВ" },
  { key: "cash_fop", label: "Готівка ФОП" },
  { key: "card_fop", label: "к/к ФОП" },
  { key: "mono_fop", label: "МОНО ФОП" },
  { key: "mono_fop_hall2", label: "МОНО ФОП 2-й зал" },
  { key: "bank_fop", label: "Безнал ФОП" },
  { key: "bolt", label: "Болт доставка" },
  { key: "glovo", label: "Глово доставка" },
  { key: "hookah", label: "Кальянник" },
  { key: "music", label: "Музична програма" },
  { key: "blogger", label: "Блогер" },
  { key: "taxi", label: "Таксі" },
  { key: "nanny", label: "Няня" },
  { key: "dj", label: "Діджей" },
  { key: "channel_subtotal", label: "", kind: "subtotal", accessibleLabel: "Підсумок перед «Всього»" },
  { key: "total", label: "Всього", kind: "total" },
  { key: "expenses", label: "Витрати", kind: "total" },
  { key: "collected", label: "Здано", kind: "total" },
  { key: "group_ab", label: "а+в", kind: "heading" },
  { key: "ab_50", label: "50" },
  { key: "ab_balance", label: "залишок" },
  { key: "group_kolyba", label: "Готельний комплекс Колиба", kind: "heading" },
  { key: "kolyba_1", label: "1" },
  { key: "kolyba_balance", label: "залишок" },
  { key: "group_rancho", label: "Ранчо Ель Гаучо", kind: "heading" },
  { key: "rancho_20", label: "20" },
  { key: "rancho_35", label: "35" },
  { key: "rancho_balance", label: "залишок" },
  { key: "allocation_20", label: "20" },
  { key: "allocation_40pct", label: "40%" },
  { key: "allocation_50_01_35", label: "50+01+35" },
  { key: "allocation_balance", label: "залишок" },
  { key: "final_balance", label: "остаток" },
  { key: "final_subtotal", label: "", kind: "subtotal", accessibleLabel: "Підсумок нижнього блоку" },
  { key: "final_total", label: "", kind: "total", accessibleLabel: "Останній підсумок" },
] as const;

export const COLLECTION_KEYS = COLLECTION_ROWS.filter(row => !("kind" in row && row.kind === "heading")).map(row => row.key);
export const COLLECTION_KEY_SET = new Set<string>(COLLECTION_KEYS);
export type CollectionAmounts = Record<string, string>;

const normalizeAmount = (value: string) => value.trim().replace(/\s/g, "").replace(",", ".");
export const amountSchema = z.string().transform(normalizeAmount).refine(v => /^-?\d{1,12}(\.\d{1,2})?$/.test(v));
export const collectionSchema = z.object({
  restaurantId: z.string().uuid(),
  reportDate: z.string().refine(validInvoiceExportDay),
  version: z.number().int().min(1).max(2147483646).nullable(),
  amounts: z.record(z.string(), amountSchema).refine(v => Object.keys(v).every(k => COLLECTION_KEY_SET.has(k))),
  note: z.string().trim().max(1000),
}).strict();
export type CollectionReport = { restaurant_id: string; report_date: string; amounts: CollectionAmounts; note: string; version: number; updated_at: string };
export function collectionCell(row: typeof COLLECTION_ROWS[number]) {
  return "accessibleLabel" in row ? row.accessibleLabel : row.label;
}
