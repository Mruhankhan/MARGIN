/** Money and number helpers shared by server and client. */
export const round2 = (n: number) => Math.round((n + Number.EPSILON) * 100) / 100;

export function usd(n: number | null | undefined, opts: { cents?: boolean; compact?: boolean } = {}): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  if (opts.compact && Math.abs(n) >= 1000) {
    return new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1 }).format(n);
  }
  const cents = opts.cents ?? Math.abs(n) < 1000;
  return new Intl.NumberFormat("en-US", {
    style: "currency",
    currency: "USD",
    minimumFractionDigits: cents ? 2 : 0,
    maximumFractionDigits: cents ? 2 : 0,
  }).format(n);
}

/** A number with thousands separators. Quantities can be fractional (2.5 boxes), so up to 3 decimals show unless digits is set. */
export function num(n: number | null | undefined, digits?: number): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  if (digits === undefined) return new Intl.NumberFormat("en-US", { maximumFractionDigits: 3 }).format(Number(n));
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n);
}

export function pct(n: number | null | undefined, digits = 1): string {
  if (n === null || n === undefined || Number.isNaN(n)) return "—";
  return `${(n * 100).toFixed(digits)}%`;
}

/** Annualize a per-period quantity. */
export function periodsPerYear(period: string): number {
  switch (period) {
    case "week": return 52;
    case "month": return 12;
    case "quarter": return 4;
    case "year": return 1;
    default: return 1;
  }
}
