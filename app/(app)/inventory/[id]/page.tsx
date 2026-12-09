"use client";
import { use, useState } from "react";
import Link from "next/link";
import { ArrowDownToLine, ArrowUpFromLine, Boxes, ClipboardCheck, Pencil, RefreshCcw, ShoppingCart, Truck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { fmtDate, fmtNum } from "@/lib/format";
import type { InventoryItem, StockMovement } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Badge, Card, CardHeader, EmptyState, Skeleton } from "@/components/ui/primitives";
import { StatCard } from "@/components/common/stat-card";
import { BrandDot, StatusBadge } from "@/components/common/badges";
import { LinesChart } from "@/components/charts/charts";
import { useApp } from "@/components/shell/app-context";
import { AdjustDialog, DistributeDialog, ItemDialog, ReorderDialog } from "@/components/inventory/dialogs";
import { LedgerTable } from "@/components/inventory/ledger-table";
import type { RequestStatus } from "@/lib/types";

const STATUS_TONE = { "In stock": "emerald", "Low stock": "amber", "Out of stock": "red" } as const;

export default function InventoryItemPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { me } = useApp();
  const [dialog, setDialog] = useState<null | "edit" | "adjust" | "distribute" | "reorder">(null);
  const { data, loading, reload } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [item, moves, orders] = await Promise.all([
      sb.from("v_inventory").select("*").eq("id", id).maybeSingle(),
      sb.from("v_stock_movements").select("*").eq("inventory_item_id", id).order("created_at", { ascending: false }).limit(1000),
      sb.from("request_items").select("id, quantity_required, qty_accepted, qty_closed, request_id, printing_requests!inner(request_number, title, status, required_by)").eq("inventory_item_id", id).order("created_at", { ascending: false }).limit(20),
    ]);
    return {
      item: item.data as InventoryItem | null,
      moves: (moves.data ?? []) as StockMovement[],
      orders: (orders.data ?? []) as unknown as { id: string; quantity_required: number; qty_accepted: number; request_id: string; printing_requests: { request_number: string; title: string; status: RequestStatus; required_by: string | null } }[],
    };
  }, [id]);
  useRealtime(`inv-${id}`, [{ table: "stock_movements", filter: `inventory_item_id=eq.${id}` }, { table: "inventory_items", filter: `id=eq.${id}` }], () => reload());

  if (!can.viewInventory(me.role)) return <Card><EmptyState icon={Boxes} title="Inventory is restricted" /></Card>;
  if (loading) return <Skeleton className="h-96" />;
  if (!data?.item) return <Card><EmptyState title="Stock item not found" /></Card>;
  const i = data.item;
  const done = () => { setDialog(null); reload(); };
  const chart = [...data.moves].reverse().map((m) => ({ date: fmtDate(m.moved_on).slice(0, 6), balance: Number(m.balance_after) }));

  return (
    <div>
      <div className="mb-3 text-xs text-muted-foreground"><Link href="/inventory" className="hover:text-foreground">Inventory</Link> / <span className="text-foreground">{i.sku}</span></div>
      <div className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="flex flex-wrap items-center gap-2 text-2xl font-semibold tracking-tight">{i.name}<Badge tone={STATUS_TONE[i.stock_status]}>{i.stock_status}</Badge>{!i.is_active && <Badge>Inactive</Badge>}</h1>
          <div className="mt-2 flex flex-wrap items-center gap-3 text-sm text-muted-foreground">
            <span className="font-mono text-xs">{i.sku}</span><BrandDot color={i.brand_color} name={i.brand_name} />
            {i.category_name && <span>{i.category_name}</span>}{i.location && <span>📍 {i.location}</span>}
          </div>
          {i.description && <p className="mt-2 max-w-2xl text-sm text-muted-foreground">{i.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" size="sm" onClick={() => setDialog("edit")}><Pencil className="h-3.5 w-3.5" />Edit</Button>
          <Button variant="outline" size="sm" onClick={() => setDialog("adjust")}><RefreshCcw className="h-3.5 w-3.5" />Stock count</Button>
          <Button variant="outline" size="sm" onClick={() => setDialog("reorder")}><ShoppingCart className="h-3.5 w-3.5" />Reorder</Button>
          <Button size="sm" disabled={!Number(i.on_hand)} onClick={() => setDialog("distribute")}><Truck className="h-4 w-4" />Distribute</Button>
        </div>
      </div>

      <div className="mb-6 grid grid-cols-2 gap-4 md:grid-cols-4">
        <StatCard label="In stock now" value={<>{fmtNum(i.on_hand)} <span className="text-sm font-normal text-muted-foreground">{i.uom}</span></>} icon={ClipboardCheck} accent="#10B981" sub={Number(i.reorder_level) ? `Reorder at ${fmtNum(i.reorder_level)}` : "No reorder level set"} />
        <StatCard label="Total received" value={fmtNum(i.total_received)} icon={ArrowDownToLine} accent="#0EA5E9" sub={i.last_received_on ? `Last ${fmtDate(i.last_received_on)}` : undefined} />
        <StatCard label="Total distributed" value={fmtNum(i.total_distributed)} icon={ArrowUpFromLine} accent="#8B5CF6" sub={i.last_distributed_on ? `Last ${fmtDate(i.last_distributed_on)}` : undefined} />
        <StatCard label="On order" value={fmtNum(i.on_order)} icon={ShoppingCart} accent="#F59E0B" sub="Open printing requests" />
      </div>

      <div className="grid gap-6 xl:grid-cols-[1fr_380px]">
        <Card className="overflow-hidden">
          <CardHeader title="Stock ledger" subtitle="Every unit in and out, with the running balance" />
          {data.moves.length ? <LedgerTable rows={data.moves} /> : <EmptyState title="No movements yet" />}
        </Card>
        <div className="space-y-6">
          <Card><CardHeader title="Balance over time" /><div className="p-4">{chart.length > 1 ? <LinesChart data={chart} xKey="date" series={[{ key: "balance", name: "In stock" }]} height={200} /> : <p className="py-10 text-center text-sm text-muted-foreground">Not enough movements yet</p>}</div></Card>
          <Card>
            <CardHeader title="Printing orders for this item" />
            <div className="divide-y">
              {data.orders.length === 0 && <p className="px-5 py-6 text-center text-sm text-muted-foreground">None yet</p>}
              {data.orders.map((o) => (
                <Link key={o.id} href={`/requests/${o.request_id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/40">
                  <div className="min-w-0"><p className="truncate text-sm font-medium">{o.printing_requests.title}</p><p className="text-xs text-muted-foreground">{o.printing_requests.request_number} · {fmtNum(o.qty_accepted)} / {fmtNum(o.quantity_required)} received</p></div>
                  <StatusBadge status={o.printing_requests.status} />
                </Link>
              ))}
            </div>
          </Card>
        </div>
      </div>

      {dialog === "edit" && <ItemDialog item={i} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "adjust" && <AdjustDialog item={i} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "distribute" && <DistributeDialog items={[i]} preselect={[i.id]} onClose={() => setDialog(null)} onDone={done} />}
      {dialog === "reorder" && <ReorderDialog items={[i]} onClose={() => setDialog(null)} />}
    </div>
  );
}
