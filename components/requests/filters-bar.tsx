"use client";
import { Bookmark, Search, X } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery } from "@/lib/hooks";
import { QUICK_FILTERS, DEFAULT_FILTERS, type RequestFilterState } from "@/lib/request-filters";
import { PRIORITY, STATUS, STATUS_ORDER } from "@/lib/constants";
import { Input, Select, Checkbox } from "@/components/ui/primitives";
import { Button } from "@/components/ui/button";
import { Dropdown, MenuItem } from "@/components/ui/dropdown";
import { useApp } from "@/components/shell/app-context";
import { cn } from "@/lib/utils";

export function FiltersBar({ value, onChange, counts }: { value: RequestFilterState; onChange: (v: RequestFilterState) => void; counts: Record<string, number> }) {
  const { brands, me } = useApp();
  const set = (patch: Partial<RequestFilterState>) => onChange({ ...value, ...patch });
  const saved = useQuery(async () => {
    const { data } = await supabaseBrowser().from("saved_filters").select("*").eq("scope", "requests").order("created_at");
    return (data ?? []) as { id: string; name: string; filters: RequestFilterState }[];
  }, []);
  const save = async () => {
    const name = prompt("Name this view");
    if (!name) return;
    const { error } = await supabaseBrowser().from("saved_filters").insert({ user_id: me.id, scope: "requests", name, filters: value });
    if (error) return toast.error(error.message);
    toast.success("View saved");
    saved.reload();
  };
  const remove = async (id: string) => { await supabaseBrowser().from("saved_filters").delete().eq("id", id); saved.reload(); };
  const dirty = JSON.stringify(value) !== JSON.stringify(DEFAULT_FILTERS);

  return (
    <div className="space-y-3">
      <div className="flex gap-1.5 overflow-x-auto pb-1 scrollbar-thin">
        {QUICK_FILTERS.map((q) => (
          <button key={q.key} onClick={() => set({ quick: q.key })}
            className={cn("flex shrink-0 items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition",
              value.quick === q.key ? "border-navy bg-navy text-white dark:border-electric dark:bg-electric" : "bg-surface text-muted-foreground hover:text-foreground")}>
            {q.label}
            <span className={cn("rounded-full px-1.5 text-[10px]", value.quick === q.key ? "bg-white/20" : "bg-muted")}>{counts[q.key] ?? 0}</span>
          </button>
        ))}
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" />
          <Input className="pl-9" placeholder="Search number, title, campaign, requester…" value={value.search} onChange={(e) => set({ search: e.target.value })} />
        </div>
        <Select className="w-44" value={value.brand} onChange={(e) => set({ brand: e.target.value })}>
          <option value="">All brands</option>
          {brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
        </Select>
        <Select className="w-36" value={value.priority} onChange={(e) => set({ priority: e.target.value })}>
          <option value="">All priorities</option>
          {Object.entries(PRIORITY).map(([k, p]) => <option key={k} value={k}>{p.label}</option>)}
        </Select>
        <Select className="w-48" value={value.status} onChange={(e) => set({ status: e.target.value as RequestFilterState["status"] })}>
          <option value="">Any status</option>
          {STATUS_ORDER.map((s) => <option key={s} value={s}>{STATUS[s].label}</option>)}
        </Select>
        <Select className="w-40" value={value.sort} onChange={(e) => set({ sort: e.target.value as RequestFilterState["sort"] })}>
          <option value="urgency">Sort: urgency</option>
          <option value="deadline">Sort: deadline</option>
          <option value="newest">Sort: newest</option>
          <option value="number">Sort: request ID</option>
        </Select>
        <Checkbox label="Archived" checked={value.archived} onChange={(e) => set({ archived: e.target.checked })} />
        {dirty && <Button variant="ghost" size="sm" onClick={() => onChange(DEFAULT_FILTERS)}><X className="h-3.5 w-3.5" />Reset</Button>}
        <Dropdown trigger={() => <Button variant="outline" size="sm"><Bookmark className="h-3.5 w-3.5" />Saved views</Button>}>
          {(close) => (
            <>
              {(saved.data ?? []).map((s) => (
                <div key={s.id} className="flex items-center">
                  <MenuItem onClick={() => { onChange({ ...DEFAULT_FILTERS, ...s.filters }); close(); }}>{s.name}</MenuItem>
                  <button onClick={() => remove(s.id)} className="rounded p-1.5 text-muted-foreground hover:text-urgent" aria-label="Delete view"><X className="h-3.5 w-3.5" /></button>
                </div>
              ))}
              {(saved.data ?? []).length === 0 && <p className="px-2.5 py-2 text-xs text-muted-foreground">No saved views yet</p>}
              <div className="my-1 h-px bg-border" />
              <MenuItem icon={Bookmark} onClick={() => { close(); save(); }}>Save current filters…</MenuItem>
            </>
          )}
        </Dropdown>
      </div>
    </div>
  );
}
