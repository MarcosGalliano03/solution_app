//Money.js

export function toCents(n) {
  // admite string "67962.00" o número
  const x = typeof n === "string" ? n.replace(/[^\d.-]/g, "") : String(n ?? 0);
  const [int, dec = ""] = x.split(".");
  const c =
    parseInt(int || "0", 10) * 100 + parseInt((dec + "00").slice(0, 2), 10);
  return Number.isNaN(c) ? 0 : c;
}

export function fromCents(cents) {
  return (cents / 100).toFixed(2);
}

export function pctOfCents(cents, pct) {
  // pct = 8.8 => 8.8%
  // redondeo clásico a centavos
  return Math.round((cents * pct) / 100);
}
