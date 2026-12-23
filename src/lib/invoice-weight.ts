/** quantity is the actual net weight for kg items; gross is optional and informational. */
export function validGrossWeight(gross: string | null | undefined, net: string, unit: string): boolean {
  if (gross == null || !gross.trim()) return true;
  const decimal = (value: string) => value.trim().replace(/\s/g, "").replace(",", ".");
  const g = decimal(gross), n = decimal(net);
  const weight = /^\d{1,11}(\.\d{1,3})?$/;
  return unit === "кг" && weight.test(g) && weight.test(n) && Number(n) > 0 && Number(g) >= Number(n);
}
