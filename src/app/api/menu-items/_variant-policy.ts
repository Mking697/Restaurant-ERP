// Integer decimal arithmetic: scale an initial recipe once, never at order time.
export function scaleVariantQuantity(quantity: string, multiplier: string): string {
  const scaled = (value: string) => {
    if (!/^\d{1,6}(\.\d{1,3})?$/.test(value)) throw new Error("Use a positive decimal with at most 3 decimals");
    const [whole, fraction = ""] = value.split(".");
    const n = BigInt(whole + fraction.padEnd(3, "0"));
    if (n <= 0n) throw new Error("Quantity must be positive");
    return n;
  };
  const result = (scaled(quantity) * scaled(multiplier) + 500n) / 1000n;
  if (result < 1n || result > 999999999n) throw new Error("Variant ingredient must be between 0.001 and 999999.999");
  return `${result / 1000n}.${String(result % 1000n).padStart(3, "0")}`;
}
