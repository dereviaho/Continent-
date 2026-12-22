// PostgREST can serialize the NUMERIC columns as JSON numbers.
// Controlled editor fields and submit-time .trim() require text, including 0.
type NumericField = string | number | null | undefined;

export function editorNumericFields<K extends string>(fields: Record<K, NumericField>): Record<K, string> {
  return Object.fromEntries(Object.entries(fields).map(([key, value]) => [key, String(value ?? "")])) as Record<K, string>;
}
