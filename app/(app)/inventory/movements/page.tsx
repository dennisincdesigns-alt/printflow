"use client";
import { useMemo, useState } from "react";
import { ArrowLeftRight, Download, Search } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { DESTINATION_TYPES, MOVEMENT_LABEL } from "@/lib/constants";
import { fmtDate, todayHarare } from "@/lib/format";
import { downloadCsv, downloadXlsx } from "@/lib/export";
import type { StockMovement } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Input, PageHeader, Select, Skeleton } from "@/components/ui/primitives";
import { LedgerTable } from "@/components/inventory/ledger-table";
import { useApp } from "@/components/shell/app-context";

export default function MovementsPage() {
  const { me, brands } = useApp();
  const [f, setF] = useState({ search: "", type: "", brand: "", dest: "", from: "", to: "" });
  const { data, loading, reload } = useQuery(async () => {
    const { data, error } = await supabaseBrowser().from("v_stock_movements").select("*").order("created_at", { ascending: false }).limit(5000);
    if (error) throw error;
    return (data ?? []) as StockMovement[];
  }, []);
  useRealtime("movements", [{ table: "stock_movements" }], () => reload());
  const rows = useMemo(() => (data ?? []).filter((m) =>
    (!f.type || m.movement_type === f.type) && (!f.brand || m.brand_id === f.brand) && (!f.dest || m.destination_type === f.dest) &&
    (!f.from || m.moved_on >= f.from) && (!f.to || m.moved_on <= f.to) &&
    (!f.search || `${m.item_name} ${m.sku} ${m.distributed_to ?? ""} ${m.distribution_number ?? ""} ${m.request_number ?? ""} ${m.reason ?? ""}`.toLowerCase().includes(f.search.toLowerCase()))), [data, f]);

  if (!can.viewInventory(me.role)) return <Card><EmptyState icon={ArrowLeftRight} title="Inventory is restricted" /></Card>;
  const exportRows = rows.map((m) => ({ date: m.moved_on, sku: m.sku, item: m.item_name, brand: m.brand_name, type: MOVEMENT_LABEL[m.movement_type]?.label,
    in: Number(m.quantity) > 0 ? Number(m.quantity) : null, out: Number(m.quantity) < 0 ? -Number(m.quantity) : null, balance: Number(m.balance_after), uom: m.uom,
    to: m.distributed_to, distribution: m.distribution_number, reference: m.distribution_reference, request: m.request_number, reason: m.reason, by: m.recorded_by_name }));
  const stamp = todayHarare();

  return (
    <div>
      <PageHeader title="Stock Movements" subtitle="Everything received into and distributed out of inventory"
        actions={<>
          <Button variant="outline" size="sm" onClick={() => downloadXlsx(`PrintFlow-Stock-Movements-${stamp}.xlsx`, [{
            name: "Stock movements", title: `Stock movements${f.from || f.to ? ` ${f.from || "…"} → ${f.to || "…"}` : ""}`, totals: ["in", "out"],
            columns: [{ header: "Date", key: "date", type: "date" }, { header: "SKU", key: "sku" }, { header: "Item", key: "item", width: 32 }, { header: "Brand", key: "brand", width: 16 },
              { header: "Movement", key: "type", width: 14 }, { header: "In", key: "in", type: "number" }, { header: "Out", key: "out", type: "number" }, { header: "Balance", key: "balance", type: "number" },
              { header: "Unit", key: "uom" }, { header: "Distributed To", key: "to", width: 26 }, { header: "Distribution #", key: "distribution" }, { header: "Reference", key: "reference" },
              { header: "Request", key: "request" }, { header: "Reason / Notes", key: "reason", width: 34 }, { header: "Recorded By", key: "by", width: 18 }],
            rows: exportRows }])}><Download className="h-3.5 w-3.5" />Excel</Button>
          <Button variant="outline" size="sm" onClick={() => downloadCsv(`PrintFlow-Stock-Movements-${stamp}.csv`, Object.keys(exportRows[0] ?? { date: "" }), exportRows.map((r) => Object.values(r)))}>CSV</Button>
        </>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <div className="relative min-w-[220px] flex-1"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Item, outlet, reference, request…" value={f.search} onChange={(e) => setF({ ...f, search: e.target.value })} /></div>
        <Select className="w-40" value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}><option value="">All movements</option>{Object.entries(MOVEMENT_LABEL).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
        <Select className="w-40" value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}><option value="">All brands</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
        <Select className="w-44" value={f.dest} onChange={(e) => setF({ ...f, dest: e.target.value })}><option value="">Any destination</option>{DESTINATION_TYPES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</Select>
        <Input type="date" className="w-40" title="From" value={f.from} onChange={(e) => setF({ ...f, from: e.target.value })} />
        <Input type="date" className="w-40" title="To" value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} />
      </div>
      {loading ? <Skeleton className="h-96" /> : rows.length === 0 ? <Card><EmptyState icon={ArrowLeftRight} title="No stock movements" /></Card>
        : <Card className="overflow-hidden"><LedgerTable rows={rows} showItem /></Card>}
    </div>
  );
}
