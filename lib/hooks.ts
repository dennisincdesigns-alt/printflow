"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { supabaseBrowser } from "./supabase/client";

/** Minimal async data hook: runs `fn` on mount and whenever deps change. */
export function useQuery<T>(fn: () => Promise<T>, deps: unknown[] = []) {
  const [data, setData] = useState<T | undefined>(undefined);
  const [error, setError] = useState<unknown>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const seq = useRef(0);

  const reload = useCallback(async (silent = true) => {
    const mine = ++seq.current;
    if (!silent) setLoading(true);
    try {
      const result = await fnRef.current();
      if (mine === seq.current) { setData(result); setError(null); }
    } catch (e) {
      if (mine === seq.current) setError(e);
    } finally {
      if (mine === seq.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  return { data, error, loading, reload, setData };
}

/** Throw Supabase errors so useQuery can catch them. */
export async function q<T>(p: PromiseLike<{ data: T | null; error: unknown }>): Promise<T> {
  const { data, error } = await p;
  if (error) throw error;
  return data as T;
}

/**
 * Subscribe to postgres_changes for one or more tables. RLS applies to realtime,
 * so each user only receives rows they're allowed to read.
 */
export function useRealtime(
  channel: string,
  tables: { table: string; filter?: string }[],
  onChange: () => void,
  enabled = true,
) {
  const cb = useRef(onChange);
  cb.current = onChange;
  const key = JSON.stringify(tables);
  useEffect(() => {
    if (!enabled) return;
    const sb = supabaseBrowser();
    let timer: ReturnType<typeof setTimeout> | undefined;
    const debounced = () => {
      clearTimeout(timer);
      timer = setTimeout(() => cb.current(), 250);
    };
    let ch = sb.channel(`${channel}-${Math.random().toString(36).slice(2)}`);
    for (const t of JSON.parse(key) as { table: string; filter?: string }[]) {
      ch = ch.on("postgres_changes", { event: "*", schema: "public", table: t.table, ...(t.filter ? { filter: t.filter } : {}) }, debounced);
    }
    ch.subscribe();
    return () => {
      clearTimeout(timer);
      sb.removeChannel(ch);
    };
  }, [channel, key, enabled]);
}

export function useDebounced<T>(value: T, ms = 250) {
  const [v, setV] = useState(value);
  useEffect(() => {
    const t = setTimeout(() => setV(value), ms);
    return () => clearTimeout(t);
  }, [value, ms]);
  return v;
}
