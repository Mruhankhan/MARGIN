export const DAY_MS = 86_400_000;

export function nowIso(): string {
  return new Date().toISOString();
}

export function addDays(date: Date | string, days: number): Date {
  const d = typeof date === "string" ? new Date(date) : new Date(date.getTime());
  return new Date(d.getTime() + days * DAY_MS);
}

export function isoDate(d: Date): string {
  return d.toISOString().slice(0, 10);
}

/** Whole calendar days from a to b (UTC dates), so "today" and "due today" never depend on the time of day. */
export function daysBetween(a: Date | string, b: Date | string): number {
  const day = (v: Date | string) => {
    const d = typeof v === "string" ? new Date(v.length === 10 ? `${v}T00:00:00Z` : v) : v;
    return Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate());
  };
  return Math.round((day(b) - day(a)) / DAY_MS);
}

export function fmtDate(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return value;
  return d.toLocaleDateString("en-US", { month: "short", day: "numeric", year: "numeric", timeZone: "UTC" });
}

export function fmtDateTime(value: string | null | undefined): string {
  if (!value) return "—";
  const d = new Date(value);
  return d.toLocaleString("en-US", { month: "short", day: "numeric", hour: "numeric", minute: "2-digit", timeZone: "UTC" }) + " UTC";
}

export function relative(value: string | null | undefined, now = new Date()): string {
  if (!value) return "—";
  const diff = new Date(value).getTime() - now.getTime();
  const abs = Math.abs(diff);
  const rtf = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  if (abs < 3_600_000) return rtf.format(Math.round(diff / 60_000), "minute");
  if (abs < DAY_MS) return rtf.format(Math.round(diff / 3_600_000), "hour");
  if (abs < 45 * DAY_MS) return rtf.format(Math.round(diff / DAY_MS), "day");
  return rtf.format(Math.round(diff / (30 * DAY_MS)), "month");
}

/** True for a real calendar date written YYYY-MM-DD (rejects 2026-02-31). */
export function isRealDate(v: string): boolean {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

/**
 * The latest date anyone could call "today": UTC today plus one day, so people east of UTC can record
 * what happened on their today without the server calling it the future.
 */
export function latestToday(now = new Date()): string {
  return new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10);
}
