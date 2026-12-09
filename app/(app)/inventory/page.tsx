"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { AlertTriangle, ArrowDownToLine, ArrowUpFromLine, Boxes, ClipboardCheck, Download, MoreHorizontal, PackageX, Pencil, Plus, RefreshCcw, Search, ShoppingCart, Truck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { fmtDate, fmtNum, todayHarare } from "@/lib/format";
import { downloadXlsx } from "@/lib/export";
import type { InventoryItem } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Badge, Card, EmptyState, Input, PageHeader, Select, Skeleton } from "@/components/ui/primitives";
import { Dropdown, MenuItem } from "@/components/ui/dropdown";
import { StatCard } from "@/components/common/stat-card";
import { BrandDot } from "@/components/common/badges";
import { useApp } from "@/components/shell/app-context";
import { AdjustDialog, DistributeDialog, ItemDialog, ReorderDialog } from "@/components/inventory/dialogs";

const STATUS_TONE = { "In stock": "emerald", "Low stock": "amber", "Out of stock": "red" } as const;

export default function InventoryPage() {
  const { me, brands } = useApp();
  const [search, setSearch] = useState("");
  const [brand, setBrand] = useState("");
  const [status, setStatus] = useState("");
  const [showInactive, setShowInactive] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [dialog, setDialog] = useState<null | { kind: "add" } | { kind: "edit" | "adjust"; item: InventoryItem } | { kind: "distribute"; ids?: string[] } | { kind: "reorder"; items: InventoryItem[] }>(null);

  const { data, loading, reload } = useQuery(async () => {
    const sb = supabaseBrowser();
    const month = todayHarare().slice(0, 7) + "-01";
    const [items, moves] = await Promise.all([
      sb.from("v_inventory").select("*").order("name"),
      sb.from("stock_movements").select("movement_type, quantity").gte("moved_on", month),
    ]);
    if (items.error) throw items.error;
    const m = moves.data ?? [];
    return {
      items: (items.data ?? []) as InventoryItem[],
      receivedThisMonth: m.filter((x) => x.movement_type === "received").reduce((a, x) => a + Number(x.quantity), 0),
      distributedThisMonth: -m.filter((x) => x.movement_type === "distributed").reduce((a, x) => a + Number(x.quantity), 0),
    };
  }, []);
  useRealtime("inventory", [{ table: "inventory_items" }, { table: "stock_movements" }], () => reload());

  const all = data?.items ?? [];
  const rows = useMemo(() => all.filter((i) =>
    (showInactive || i.is_active) && (!brand || i.brand_id === brand) && (!status || i.stock_status === status) &&
    (!search || `${i.name} ${i.sku} ${i.location ?? ""} ${i.category_name ?? ""}`.toLowerCase().includes(search.toLowerCase())))
    .sort((a, b) => ({ "Out of stock": 0, "Low stock": 1, "In stock": 2 }[a.stock_status] - { "Out of stock": 0, "Low stock": 1, "In stock": 2 }[b.stock_status]) || a.name.localeCompare(b.name)),
  [all, search, brand, status, showInactive]);
  const active = all.filter((i) => i.is_active);
  const low = active.filter((i) => i.stock_status === "Low stock");
  const out = active.filter((i) => i.stock_status === "Out of stock");
  const selItems = all.filter((i) => selected.includes(i.id));

  if (!can.viewInventory(me.role)) return <Card><EmptyState icon={Boxes} title="Inventory is restricted" body="Only Probottlers administrators and inventory managers can access inventory." /></Card>;

  const done = () => { setDialog(null); setSelected([]); reload(); };
  const exportXlsx = () => downloadXlsx(`PrintFlow-Inventory-${todayHarare()}.xlsx`, [{
    name: "Stock on hand", title: `Stock on hand — ${fmtDate(todayHarare())}`, totals: ["on_hand", "total_received", "total_distributed", "on_order"],
    columns: [{ header: "SKU", key: "sku" }, { header: "Item", key: "name", width: 34 }, { header: "Brand", key: "brand_name", width: 18 }, { header: "Category", key: "category_name", width: 18 },
      { header: "Unit", key: "uom" }, { header: "Location", key: "location", width: 20 }, { header: "On Hand", key: "on_hand", type: "number" }, { header: "Reorder Level", key: "reorder_level", type: "number" },
      { header: "Status", key: "stock_status", width: 14 }, { header: "On Order", key: "on_order", type: "number" }, { header: "Total Received", key: "total_received", type: "number" },
      { header: "Total Distributed", key: "total_distributed", type: "number" }, { header: "Last Received", key: "last_received_on", type: "date" }, { header: "Last Distributed", key: "last_distributed_on", type: "date" }],
    rows: rows as unknown as Record<string, string | number | null>[],
  }]);

  return (
    <div>
      <PageHeader title="Inventory" subtitle="Printed stock held by Probottlers. Accepted deliveries are added automatically; record distributions as stock goes out."
        actions={<>
          <Button variant="outline" size="sm" onClick={exportXlsx}><Download className="h-3.5 w-3.5" />Excel</Button>
          <Button variant="outline" size="sm" onClick={() => setDialog({ kind: "add" })}><Plus className="h-3.5 w-3.5" />Add stock item</Button>
          <Button size="sm" onClick={() => setDialog({ kind: "distribute" })}><Truck className="h-4 w-4" />Record distribution</Button>
        </>} />

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
        <StatCard index={0} label="Stock items" value={fmtNum(active.length)} icon={Boxes} accent="#2563EB" />
        <StatCard index={1} label="Units on hand" value={fmtNum(active.reduce((a, i) => a + Number(i.on_hand), 0))} icon={ClipboardCheck} accent="#10B981" />
        <StatCard index={2} label="Low stock" value={low.length} icon={AlertTriangle} accent="#F59E0B" sub={low.length ? "At or below reorder level" : "All above reorder level"} />
        <StatCard index={3} label="Out of stock" value={out.length} icon={PackageX} accent="#EF4444" />
        <StatCard index={4} label="Received this month" value={fmtNum(data?.receivedThisMonth ?? 0)} icon={ArrowDownToLine} accent="#0EA5E9" sub="From accepted deliveries" />
        <StatCard index={5} label="Distributed this month" value={fmtNum(data?.distributedThisMonth ?? 0)} icon={ArrowUpFromLine} accent="#8B5CF6" />
      </div>

      {(low.length + out.length) > 0 && (
        <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 border-amber-300 bg-amber-50 px-5 py-3 dark:border-amber-500/30 dark:bg-amber-500/10">
          <p className="flex items-center gap-2 text-sm text-amber-800 dark:text-amber-200"><AlertTriangle className="h-4 w-4" />{low.length + out.length} item(s) need restocking.</p>
          <Button size="sm" onClick={() => setDialog({ kind: "reorder", items: [...out, ...low] })}><ShoppingCart className="h-3.5 w-3.5" />Reorder all</Button>
        </Card>
      )}

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="relative min-w-[220px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search item, SKU, location…" value={search} onChange={(e) => setSearch(e.target.value)} /></div>
        <Select className="w-44" value={brand} onChange={(e) => setBrand(e.target.value)}><option value="">All brands</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
        <Select className="w-40" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">Any status</option><option>In stock</option><option>Low stock</option><option>Out of stock</option></Select>
        <label className="flex items-center gap-1.5 text-sm text-muted-foreground"><input type="checkbox" checked={showInactive} onChange={(e) => setShowInactive(e.target.checked)} />Inactive</label>
        {selected.length > 0 && <>
          <span className="ml-auto text-sm text-muted-foreground">{selected.length} selected</span>
          <Button size="sm" variant="outline" onClick={() => setDialog({ kind: "distribute", ids: selected })}><Truck className="h-3.5 w-3.5" />Distribute</Button>
          <Button size="sm" onClick={() => setDialog({ kind: "reorder", items: selItems })}><ShoppingCart className="h-3.5 w-3.5" />Reorder</Button>
        </>}
      </div>

      {loading ? <Skeleton className="h-96" /> : rows.length === 0 ? (
        <Card><EmptyState icon={Boxes} title={all.length ? "No stock items match" : "No stock yet"}
          body={all.length ? undefined : "Stock appears here automatically when a delivery is accepted. You can also add stock you already hold."}
          action={<Button onClick={() => setDialog({ kind: "add" })}><Plus className="h-4 w-4" />Add stock item</Button>} /></Card>
      ) : (
        <Card className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[1000px] text-sm">
            <thead><tr className="table-head">
              <th className="w-10 px-4 py-2.5"><input type="checkbox" aria-label="Select all" checked={selected.length === rows.length} onChange={(e) => setSelected(e.target.checked ? rows.map((r) => r.id) : [])} /></th>
              <th className="px-3 py-2.5">Item</th><th className="px-3 py-2.5">Brand</th><th className="px-3 py-2.5">Location</th>
              <th className="px-3 py-2.5 text-right">On hand</th><th className="px-3 py-2.5 text-right">Reorder at</th><th className="px-3 py-2.5 text-right">On order</th>
              <th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5">Last movement</th><th className="px-3 py-2.5" />
            </tr></thead>
            <tbody className="divide-y">
              {rows.map((i) => (
                <tr key={i.id} className={cn("hover:bg-muted/40", !i.is_active && "opacity-50", selected.includes(i.id) && "bg-electric/5")}>
                  <td className="px-4 py-3"><input type="checkbox" aria-label={`Select ${i.name}`} checked={selected.includes(i.id)} onChange={(e) => setSelected((s) => (e.target.checked ? [...s, i.id] : s.filter((x) => x !== i.id)))} /></td>
                  <td className="px-3 py-3"><Link href={`/inventory/${i.id}`} className="font-medium hover:text-electric">{i.name}</Link><p className="text-[11px] text-muted-foreground">{i.sku}{i.category_name ? ` · ${i.category_name}` : ""}</p></td>
                  <td className="px-3 py-3"><BrandDot color={i.brand_color} name={i.brand_name} /></td>
                  <td className="px-3 py-3 text-xs">{i.location ?? "—"}</td>
                  <td className="px-3 py-3 text-right"><span className="text-base font-semibold tabular-nums">{fmtNum(i.on_hand)}</span> <span className="text-xs text-muted-foreground">{i.uom}</span></td>
                  <td className="px-3 py-3 text-right tabular-nums text-muted-foreground">{Number(i.reorder_level) ? fmtNum(i.reorder_level) : "—"}</td>
                  <td className="px-3 py-3 text-right tabular-nums">{Number(i.on_order) ? fmtNum(i.on_order) : "—"}</td>
                  <td className="px-3 py-3"><Badge tone={STATUS_TONE[i.stock_status]}>{i.stock_status}</Badge></td>
                  <td className="px-3 py-3 text-xs text-muted-foreground">
                    {i.last_received_on && <div>In: {fmtDate(i.last_received_on)}</div>}
                    {i.last_distributed_on && <div>Out: {fmtDate(i.last_distributed_on)}</div>}
                  </td>
                  <td className="px-3 py-3 text-right">
                    <div className="flex justify-end gap-1">
                      <Button size="sm" variant="outline" disabled={!Number(i.on_hand)} onClick={() => setDialog({ kind: "distribute", ids: [i.id] })}><Truck className="h-3.5 w-3.5" />Distribute</Button>
                      <Dropdown trigger={() => <button className="rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label="More actions"><MoreHorizontal className="h-4 w-4" /></button>}>
                        {(close) => <>
                          <MenuItem icon={ShoppingCart} onClick={() => { close(); setDialog({ kind: "reorder", items: [i] }); }}>Reorder</MenuItem>
                          <MenuItem icon={RefreshCcw} onClick={() => { close(); setDialog({ kind: "adjust", item: i }); }}>Stock count / adjust</MenuItem>
                          <MenuItem icon={Pencil} onClick={() => { close(); setDialog({ kind: "edit", item: i }); }}>Edit details</MenuItem>
                        </>}
                      </Dropdown>
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}

      {dialog?.kind === "add" && <ItemDialog onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "edit" && <ItemDialog item={dialog.item} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "adjust" && <AdjustDialog item={dialog.item} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "distribute" && <DistributeDialog items={all} preselect={dialog.ids} onClose={() => setDialog(null)} onDone={done} />}
      {dialog?.kind === "reorder" && <ReorderDialog items={dialog.items} onClose={() => setDialog(null)} />}
    </div>
  );
}
