import { normalizeText } from "@/lib/normalize";

/** Триграмна схожість (аналог pg_trgm similarity). */
function trigrams(s: string): Set<string> {
  const out = new Set<string>();
  for (const word of normalizeText(s).split(" ").filter(Boolean)) {
    const w = `  ${word} `;
    for (let i = 0; i < w.length - 2; i++) out.add(w.slice(i, i + 3));
  }
  return out;
}

export function similarity(a: string, b: string): number {
  const A = trigrams(a);
  const B = trigrams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let inter = 0;
  for (const x of A) if (B.has(x)) inter++;
  return inter / (A.size + B.size - inter);
}
