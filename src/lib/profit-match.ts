import { normalizeText } from "./normalize";
import { similarity } from "./similarity";

export type ProfitEntry = { code: string; name: string };
export function profitName(value: string) {
  return normalizeText(value.normalize("NFC").replace(/\s*,?\s*\((?:кг|г|л|лтр|мл|шт\.?|пл\.?|порц\.?)\)\s*$/iu, ""));
}
const digits = (v: string) => v.match(/\d+/g)?.join(" ") ?? "";

export function matchProfit(name: string, catalogue: readonly ProfitEntry[]) {
  const key = profitName(name);
  if (key.length < 3) return { auto: null, choices: [] as ProfitEntry[] };
  const exact = catalogue.filter((x) => profitName(x.name) === key);
  if (exact.length) return { auto: exact.length === 1 ? exact[0] : null, choices: exact.slice(0, 8) };
  const choices = catalogue
    .map((x) => ({ x, key: profitName(x.name) }))
    .filter((x) => digits(key) === digits(x.key))
    .map(({ x, key: candidate }) => ({ x, score: similarity(key, candidate) }))
    .filter(({ score }) => score >= 0.40)
    .sort((a, b) => b.score - a.score || a.x.code.localeCompare(b.x.code))
    .slice(0, 5).map(({ x }) => x);
  return { auto: null, choices };
}
