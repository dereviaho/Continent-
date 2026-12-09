import { normalizeText } from "./normalize";
import { similarity } from "./similarity";

export type ProfitEntry = { code: string; name: string };
export function profitName(value: string) {
  return normalizeText(value.normalize("NFC").replace(/\s*,?\s*\((?:кг|г|л|лтр|мл|шт\.?|пл\.?|порц\.?)\)\s*$/iu, ""));
}
const digits = (v: string) => v.match(/\d+/g)?.join(" ") ?? "";
// Compare word order independently without dropping variant terms.
const wordSetKey = (v: string) => v.split(" ").sort().join(" ");
// Keep identifiers, strengths and pack sizes literal; normalize decimal punctuation only.
const numbers = (v: string) => v.match(/\d+(?:[.,]\d+)?/g)?.map((n) => n.replace(",", ".")).join(" ") ?? "";

function oneLetterApart(a: string, b: string): boolean {
  if (Math.min(a.length, b.length) < 6 || /\d/.test(a + b) || Math.abs(a.length - b.length) > 1) return false;
  if (a.length > b.length) [a, b] = [b, a];
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  if (a.length !== b.length) return a.slice(i) === b.slice(i + 1);
  return a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2));
}

function nearFullName(a: string, b: string) {
  const left = a.split(" ");
  const right = b.split(" ");
  if (left.length < 2 || left.length !== right.length) return false;
  let changed = 0;
  for (let i = 0; i < left.length; i++) {
    if (left[i] === right[i]) continue;
    if (++changed > 1 || !oneLetterApart(left[i], right[i])) return false;
  }
  return changed === 1;
}

const equivalents: Record<string, string> = {
  "шия свинна": "свинина ошийок",
  "свиная шея": "свинина ошийок",
  "куриная печень": "курка печінка",
  "печінка куряча": "курка печінка",
};
const searchSynonyms: Record<string, string> = {
  маслины: "оливки", оливи: "оливки", печень: "печінка", свиная: "свинина",
};

export function createProfitMatcher(catalogue: readonly ProfitEntry[]) {
  const index = catalogue.map((x) => ({ x, key: profitName(x.name), numbers: numbers(x.name), words: wordSetKey(profitName(x.name)) }));
  return (name: string, allowTypo = true) => {
    const key = profitName(name);
    if (key.length < 3) return { auto: null, choices: [] as ProfitEntry[] };
    const numeric = numbers(name);
    const exact = index.filter((c) => c.key === key && c.numbers === numeric);
    if (exact.length) return { auto: exact.length === 1 ? exact[0].x : null, choices: exact.slice(0, 8).map((c) => c.x) };

    const synonym = equivalents[key];
    const equivalentMatches = synonym ? index.filter((c) => c.key === synonym && c.numbers === numeric) : [];
    if (equivalentMatches.length) return { auto: equivalentMatches.length === 1 ? equivalentMatches[0].x : null,
      choices: equivalentMatches.slice(0, 8).map((c) => c.x) };

    const compatible = index.filter((c) => c.numbers === numeric && digits(c.key) === digits(key));
    const words = wordSetKey(key);
    const reordered = compatible.filter((c) => c.words === words);
    if (reordered.length) return { auto: reordered.length === 1 ? reordered[0].x : null, choices: reordered.slice(0, 8).map((c) => c.x) };

    const ranked = compatible
      .map((c) => ({ ...c, score: similarity(key, c.key), typo: allowTypo && !numeric && nearFullName(key, c.key) }))
      .filter((c) => c.score >= 0.40 || c.typo)
      .sort((a, b) => b.score - a.score || a.x.code.localeCompare(b.x.code));
    const top = ranked[0];
    // A partial name is never sufficient, and competing full-name variants need review.
    const auto = top?.typo && ranked.filter((c) => c.typo).length === 1 &&
      (!ranked[1] || top.score - ranked[1].score >= 0.12) ? top.x : null;
    const rankedChoices = ranked.slice(0, 5).map((c) => c.x);
    // A generic one-word label such as "оливки" offers variants, never an automatic code.
    const word = searchSynonyms[key] ?? key;
    const singleWordChoices = !numeric && !key.includes(" ") ? index
      .filter((c) => c.key.split(" ").includes(word)).map((c) => c.x) : [];
    return { auto, choices: [...new Map([...rankedChoices, ...singleWordChoices].map((x) => [x.code, x])).values()].slice(0, 8) };
  };
}

export function matchProfit(name: string, catalogue: readonly ProfitEntry[]) {
  return createProfitMatcher(catalogue)(name);
}


export function searchProfit(query: string, catalogue: readonly ProfitEntry[], limit = 10) {
  const q = profitName(query);
  if (q.length < 2) return [];
  const matches = q.split(" ").map((word) => searchSynonyms[word] ?? word);
  return catalogue.filter((x) => x.code.includes(q) || matches.every((word) => profitName(x.name).includes(word))).slice(0, limit);
}
