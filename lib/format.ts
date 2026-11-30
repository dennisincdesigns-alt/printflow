export const TIME_ZONE = "Africa/Harare";

const dateFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric" });
const dateTimeFmt = new Intl.DateTimeFormat("en-GB", {
  timeZone: TIME_ZONE, day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit",
});
const timeFmt = new Intl.DateTimeFormat("en-GB", { timeZone: TIME_ZONE, hour: "2-digit", minute: "2-digit" });

/** Plain dates (yyyy-mm-dd) are calendar dates — never shift them through a time zone. */
function parse(value: string | Date): Date {
  if (value instanceof Date) return value;
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return new Date(`${value}T12:00:00+02:00`);
  return new Date(value);
}

export function fmtDate(value?: string | Date | null) {
  return value ? dateFmt.format(parse(value)) : "—";
}
export function fmtDateTime(value?: string | Date | null) {
  return value ? dateTimeFmt.format(parse(value)) : "—";
}
export function fmtTime(value?: string | Date | null) {
  return value ? timeFmt.format(parse(value)) : "";
}

/** Today's calendar date in Harare as yyyy-mm-dd */
export function todayHarare(): string {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  return parts; // en-CA yields yyyy-mm-dd
}

export function addDays(isoDate: string, days: number) {
  const d = new Date(`${isoDate}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + days);
  return d.toISOString().slice(0, 10);
}

export function daysBetween(fromIso: string, toIso: string) {
  return Math.round((Date.parse(`${toIso}T00:00:00Z`) - Date.parse(`${fromIso}T00:00:00Z`)) / 86400000);
}

export function timeAgo(value?: string | null) {
  if (!value) return "";
  const s = Math.round((Date.now() - new Date(value).getTime()) / 1000);
  if (s < 60) return "just now";
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h}h ago`;
  const d = Math.round(h / 24);
  if (d < 7) return `${d}d ago`;
  return fmtDate(value);
}

export function fmtMoney(amount: number | string | null | undefined, currency = "USD") {
  const n = Number(amount ?? 0);
  const body = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(n);
  if (currency === "USD") return `${n < 0 ? "-" : ""}$${body.replace("-", "")}`;
  return `${currency} ${body}`;
}

export function fmtNum(n: number | string | null | undefined, digits = 0) {
  return new Intl.NumberFormat("en-US", { maximumFractionDigits: digits }).format(Number(n ?? 0));
}

export function fmtPct(n: number | string | null | undefined) {
  return `${Math.round(Number(n ?? 0))}%`;
}

export function monthKey(iso: string) {
  return iso.slice(0, 7);
}
export function monthLabel(key: string) {
  const [y, m] = key.split("-").map(Number);
  return new Date(Date.UTC(y!, m! - 1, 15)).toLocaleString("en-GB", { month: "short", year: "2-digit", timeZone: "UTC" });
}
