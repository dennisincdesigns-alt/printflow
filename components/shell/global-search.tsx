"use client";
import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { Search } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useDebounced } from "@/lib/hooks";
import { StatusBadge } from "@/components/common/badges";
import type { RequestStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

interface Hit { id: string; request_number: string; title: string; status: RequestStatus; brand_name: string | null; campaign: string | null; match?: string }

export function GlobalSearch() {
  const router = useRouter();
  const [term, setTerm] = useState("");
  const [open, setOpen] = useState(false);
  const [hits, setHits] = useState<Hit[]>([]);
  const [active, setActive] = useState(0);
  const debounced = useDebounced(term, 200);
  const box = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); input.current?.focus(); setOpen(true); }
    };
    const onDoc = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); };
    window.addEventListener("keydown", onKey);
    document.addEventListener("mousedown", onDoc);
    return () => { window.removeEventListener("keydown", onKey); document.removeEventListener("mousedown", onDoc); };
  }, []);

  useEffect(() => {
    const t = debounced.trim().replace(/[%,()]/g, " ");
    if (t.length < 2) { setHits([]); return; }
    const sb = supabaseBrowser();
    (async () => {
      const like = `%${t}%`;
      const [reqs, items] = await Promise.all([
        sb.from("v_request_overview").select("id,request_number,title,status,brand_name,campaign")
          .or(`request_number.ilike.${like},title.ilike.${like},campaign.ilike.${like},brand_name.ilike.${like}`)
          .eq("is_template", false).order("created_at", { ascending: false }).limit(8),
        sb.from("request_items").select("name, request_id").ilike("name", like).limit(6),
      ]);
      const list: Hit[] = (reqs.data ?? []) as Hit[];
      const extraIds = (items.data ?? []).map((i) => i.request_id).filter((id) => !list.some((h) => h.id === id));
      if (extraIds.length) {
        const { data } = await sb.from("v_request_overview").select("id,request_number,title,status,brand_name,campaign").in("id", extraIds);
        (data ?? []).forEach((d) => list.push({ ...(d as Hit), match: (items.data ?? []).find((i) => i.request_id === d.id)?.name }));
      }
      setHits(list.slice(0, 10));
      setActive(0);
    })();
  }, [debounced]);

  const go = (h: Hit) => { setOpen(false); setTerm(""); router.push(`/requests/${h.id}`); };

  return (
    <div ref={box} className="relative">
      <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
      <input ref={input} value={term} onFocus={() => setOpen(true)} onChange={(e) => { setTerm(e.target.value); setOpen(true); }}
        onKeyDown={(e) => {
          if (e.key === "ArrowDown") { e.preventDefault(); setActive((a) => Math.min(a + 1, hits.length - 1)); }
          if (e.key === "ArrowUp") { e.preventDefault(); setActive((a) => Math.max(a - 1, 0)); }
          if (e.key === "Enter" && hits[active]) go(hits[active]);
          if (e.key === "Escape") setOpen(false);
        }}
        placeholder="Search requests, items, campaigns…" className="input h-9 rounded-full bg-muted/60 pl-9 pr-12" />
      <kbd className="pointer-events-none absolute right-3 top-1/2 hidden -translate-y-1/2 rounded border bg-surface px-1.5 text-[10px] text-muted-foreground sm:block">⌘K</kbd>
      {open && term.trim().length >= 2 && (
        <div className="absolute left-0 right-0 top-11 z-50 overflow-hidden rounded-xl border bg-card shadow-lift">
          {hits.length === 0 && <p className="px-4 py-6 text-center text-sm text-muted-foreground">No matches for “{term}”</p>}
          {hits.map((h, i) => (
            <button key={h.id} onMouseEnter={() => setActive(i)} onClick={() => go(h)}
              className={cn("flex w-full items-center justify-between gap-3 px-4 py-2.5 text-left", i === active && "bg-muted")}>
              <div className="min-w-0">
                <p className="truncate text-sm font-medium"><span className="text-muted-foreground">{h.request_number}</span> · {h.title}</p>
                <p className="truncate text-xs text-muted-foreground">{h.brand_name ?? "No brand"}{h.campaign ? ` · ${h.campaign}` : ""}{h.match ? ` · item: ${h.match}` : ""}</p>
              </div>
              <StatusBadge status={h.status} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
