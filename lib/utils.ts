import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]) {
  return twMerge(clsx(inputs));
}

/** Turn a Postgres/Supabase error into a message a user can act on. */
export function errorMessage(err: unknown): string {
  if (!err) return "Something went wrong";
  if (typeof err === "string") return err;
  const e = err as { message?: string; details?: string; hint?: string };
  const msg = e.message ?? "Something went wrong";
  if (/row-level security/i.test(msg)) return "You don't have permission to do that.";
  if (/duplicate key/i.test(msg)) return "That record already exists (duplicate number or name).";
  return msg;
}

export function initials(name?: string | null) {
  if (!name) return "?";
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join("");
}

export function sum<T>(rows: T[], pick: (r: T) => number | string | null | undefined) {
  return rows.reduce((acc, r) => acc + Number(pick(r) ?? 0), 0);
}

export function groupBy<T, K extends string>(rows: T[], key: (r: T) => K) {
  return rows.reduce((acc, r) => {
    const k = key(r);
    (acc[k] ||= []).push(r);
    return acc;
  }, {} as Record<K, T[]>);
}

export function round2(n: number) {
  return Math.round((n + Number.EPSILON) * 100) / 100;
}
