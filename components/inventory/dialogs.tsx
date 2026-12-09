"use client";
import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Plus, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { DESTINATION_TYPES, UNITS } from "@/lib/constants";
import { fmtNum, todayHarare } from "@/lib/format";
import type { InventoryItem } from "@/lib/types";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Checkbox, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { useApp } from "@/components/shell/app-context";

/** Add a stock item (with optional opening balance) or edit an existing item's details. */
export function ItemDialog({ item, onClose, onDone }: { item?: InventoryItem; onClose: () => void; onDone: () => void }) {
  const { brands, categories } = useApp();
  const [f, setF] = useState({
    name: item?.name ?? "", brand: item?.brand_id ?? "", category: item?.category_id ?? "", uom: item?.uom ?? "units",
    location: item?.location ?? "", reorder: String(item?.reorder_level ?? ""), opening: "", description: item?.description ?? "", active: item?.is_active ?? true,
  });
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!f.name.trim()) return toast.error("Enter the item name");
    setBusy(true);
    const sb = supabaseBrowser();
    const { error } = item
      ? await sb.from("inventory_items").update({ name: f.name.trim(), brand_id: f.brand || null, category_id: f.category || null, uom: f.uom,
          location: f.location || null, reorder_level: Number(f.reorder || 0), description: f.description || null, is_active: f.active }).eq("id", item.id)
      : await sb.rpc("create_inventory_item", { p_name: f.name, p_brand: f.brand || null, p_category: f.category || null, p_uom: f.uom,
          p_location: f.location || null, p_reorder_level: Number(f.reorder || 0), p_opening: Number(f.opening || 0), p_description: f.description || null });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success(item ? "Stock item updated" : "Stock item added");
    onDone();
  };
  return (
    <Dialog open onClose={onClose} title={item ? `Edit ${item.sku}` : "Add stock item"} size="lg"
      description={item ? "Stock balances change only through receipts, distributions and stock counts." : "Items received from accepted deliveries are added automatically. Use this for stock you already hold."}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>{item ? "Save" : "Add item"}</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Item name" required className="sm:col-span-2"><Input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="e.g. A3 Posters — Fizzi Summer" /></Field>
        <Field label="Brand"><Select value={f.brand} onChange={(e) => setF({ ...f, brand: e.target.value })}><option value="">—</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select></Field>
        <Field label="Category"><Select value={f.category} onChange={(e) => setF({ ...f, category: e.target.value })}><option value="">—</option>{categories.filter((c) => c.job_type !== "branding").map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select></Field>
        <Field label="Unit"><Select value={f.uom} onChange={(e) => setF({ ...f, uom: e.target.value })}>{[...new Set([f.uom, ...UNITS])].map((u) => <option key={u}>{u}</option>)}</Select></Field>
        <Field label="Storage location"><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} placeholder="e.g. Harare store, shelf B2" /></Field>
        <Field label="Reorder level" hint="You're alerted when stock falls to this level."><Input type="number" min="0" value={f.reorder} onChange={(e) => setF({ ...f, reorder: e.target.value })} /></Field>
        {!item && <Field label="Opening stock (on hand now)"><Input type="number" min="0" value={f.opening} onChange={(e) => setF({ ...f, opening: e.target.value })} /></Field>}
        <Field label="Description" className="sm:col-span-2"><Textarea className="min-h-[60px]" value={f.description} onChange={(e) => setF({ ...f, description: e.target.value })} /></Field>
        {item && <Checkbox className="sm:col-span-2" label="Active (show in distribution and reorder lists)" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} />}
      </div>
    </Dialog>
  );
}

interface Line { key: string; itemId: string; qty: string }

/** Stock out: one distribution can include several items going to the same place. */
export function DistributeDialog({ items, preselect, onClose, onDone }: { items: InventoryItem[]; preselect?: string[]; onClose: () => void; onDone: () => void }) {
  const available = items.filter((i) => i.is_active && Number(i.on_hand) > 0);
  const [lines, setLines] = useState<Line[]>(() => (preselect?.length ? preselect : [""]).map((id) => ({ key: crypto.randomUUID(), itemId: id, qty: "" })));
  const [f, setF] = useState({ to: "", type: "outlet", date: todayHarare(), reference: "", notes: "" });
  const [busy, setBusy] = useState(false);
  const byId = useMemo(() => Object.fromEntries(items.map((i) => [i.id, i])), [items]);
  const problems = lines.map((l) => {
    const it = byId[l.itemId]; const q = Number(l.qty || 0);
    if (!it || !q) return null;
    return q > Number(it.on_hand) ? `Only ${fmtNum(it.on_hand)} ${it.uom} of ${it.name} in stock` : null;
  }).filter(Boolean) as string[];
  const save = async () => {
    if (!f.to.trim()) return toast.error("Say where or to whom the stock is going");
    const valid = lines.filter((l) => l.itemId && Number(l.qty) > 0);
    if (!valid.length) return toast.error("Add at least one item and quantity");
    if (problems.length) return toast.error(problems[0]!);
    setBusy(true);
    const { error } = await supabaseBrowser().rpc("record_distribution", {
      p_to: f.to, p_type: f.type, p_date: f.date, p_reference: f.reference || null, p_notes: f.notes || null,
      p_lines: valid.map((l) => ({ inventory_item_id: l.itemId, qty: Number(l.qty) })),
    });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Distribution recorded — stock updated");
    onDone();
  };
  return (
    <Dialog open onClose={onClose} size="lg" title="Record distribution" description="Stock leaving the store. Balances update immediately."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!!problems.length} onClick={save}>Record distribution</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Distributed to" required className="sm:col-span-2"><Input value={f.to} onChange={(e) => setF({ ...f, to: e.target.value })} placeholder="e.g. OK Mart Borrowdale, Bulawayo branch, Sales rep Tendai M." /></Field>
        <Field label="Destination type"><Select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value })}>{DESTINATION_TYPES.map((d) => <option key={d.value} value={d.value}>{d.label}</option>)}</Select></Field>
        <Field label="Date"><Input type="date" value={f.date} max={todayHarare()} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Reference (e.g. delivery note / waybill)" className="sm:col-span-2"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
      </div>
      <p className="mb-2 mt-5 text-sm font-semibold">Items</p>
      <div className="space-y-2">
        {lines.map((l) => {
          const it = byId[l.itemId];
          const left = it ? Number(it.on_hand) - Number(l.qty || 0) : null;
          return (
            <div key={l.key} className="grid grid-cols-12 items-center gap-2">
              <Select className="col-span-7 h-9" value={l.itemId} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, itemId: e.target.value } : x)))}>
                <option value="">Choose stock item…</option>
                {available.map((i) => <option key={i.id} value={i.id} disabled={lines.some((x) => x.itemId === i.id && x.key !== l.key)}>{i.name} · {fmtNum(i.on_hand)} {i.uom} in stock</option>)}
              </Select>
              <Input className="col-span-2 h-9 text-right" type="number" min="0" placeholder="Qty" value={l.qty} onChange={(e) => setLines((ls) => ls.map((x) => (x.key === l.key ? { ...x, qty: e.target.value } : x)))} />
              <span className={`col-span-2 text-xs tabular-nums ${left !== null && left < 0 ? "font-semibold text-urgent" : "text-muted-foreground"}`}>{left !== null && l.qty ? `${fmtNum(left)} left` : ""}</span>
              <button className="col-span-1 justify-self-end rounded p-1.5 text-muted-foreground hover:text-urgent" onClick={() => setLines((ls) => (ls.length > 1 ? ls.filter((x) => x.key !== l.key) : ls))} aria-label="Remove line"><Trash2 className="h-4 w-4" /></button>
            </div>
          );
        })}
      </div>
      <Button className="mt-2" size="sm" variant="secondary" onClick={() => setLines((ls) => [...ls, { key: crypto.randomUUID(), itemId: "", qty: "" }])}><Plus className="h-3.5 w-3.5" />Add item</Button>
      {problems.length > 0 && <p className="mt-3 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300">{problems[0]}</p>}
      <Field label="Notes" className="mt-4"><Textarea className="min-h-[60px]" value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
    </Dialog>
  );
}

/** Stock count: set the balance to what was physically counted. */
export function AdjustDialog({ item, onClose, onDone }: { item: InventoryItem; onClose: () => void; onDone: () => void }) {
  const [counted, setCounted] = useState(String(item.on_hand));
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const diff = Number(counted || 0) - Number(item.on_hand);
  const save = async () => {
    setBusy(true);
    const { error } = await supabaseBrowser().rpc("adjust_stock", { p_item: item.id, p_counted: Number(counted || 0), p_reason: reason });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Stock count saved");
    onDone();
  };
  return (
    <Dialog open onClose={onClose} size="sm" title={`Stock count · ${item.name}`} description={`System balance: ${fmtNum(item.on_hand)} ${item.uom}`}
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} disabled={!diff || !reason.trim()} onClick={save}>Save count</Button></>}>
      <div className="space-y-4">
        <Field label={`Counted quantity (${item.uom})`}><Input type="number" min="0" value={counted} onChange={(e) => setCounted(e.target.value)} /></Field>
        {diff !== 0 && <p className={`text-sm font-medium ${diff < 0 ? "text-urgent" : "text-success"}`}>{diff > 0 ? "+" : ""}{fmtNum(diff)} {item.uom} adjustment</p>}
        <Field label="Reason" required><Textarea className="min-h-[60px]" value={reason} onChange={(e) => setReason(e.target.value)} placeholder="e.g. Monthly stock take — 5 damaged by water" /></Field>
      </div>
    </Dialog>
  );
}

/** Reorder: creates a draft printing request for the chosen items, then opens it for review. */
export function ReorderDialog({ items, onClose }: { items: InventoryItem[]; onClose: () => void }) {
  const router = useRouter();
  // suggest topping up to twice the reorder level
  const [qty, setQty] = useState<Record<string, string>>(() =>
    Object.fromEntries(items.map((i) => [i.id, String(Math.max(Number(i.reorder_level) * 2 - Number(i.on_hand) - Number(i.on_order), Number(i.reorder_level) || 0) || "")])));
  const [title, setTitle] = useState(items.length === 1 ? `Reorder: ${items[0]!.name}` : `Stock reorder (${items.length} items)`);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    const lines = items.filter((i) => Number(qty[i.id]) > 0).map((i) => ({ inventory_item_id: i.id, qty: Number(qty[i.id]) }));
    if (!lines.length) return toast.error("Enter a quantity for at least one item");
    setBusy(true);
    const { data, error } = await supabaseBrowser().rpc("create_restock_request", { p_lines: lines, p_title: title });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Draft order created — add the deadline and submit it to Giraffe");
    router.push(`/requests/${data}/edit`);
  };
  return (
    <Dialog open onClose={onClose} size="lg" title="Reorder stock" description="Creates a draft printing request linked to these stock items. When it's delivered and accepted, stock goes straight back into the same items."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Create draft order</Button></>}>
      <Field label="Request title"><Input value={title} onChange={(e) => setTitle(e.target.value)} /></Field>
      <div className="mt-4 space-y-2">
        {items.map((i) => (
          <div key={i.id} className="flex items-center gap-3 rounded-lg border px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{i.name}</p>
              <p className="text-[11px] text-muted-foreground">{fmtNum(i.on_hand)} in stock · reorder level {fmtNum(i.reorder_level)}{Number(i.on_order) ? ` · ${fmtNum(i.on_order)} already on order` : ""}</p>
            </div>
            <Input className="h-9 w-28 text-right" type="number" min="0" value={qty[i.id] ?? ""} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} />
            <span className="w-12 text-xs text-muted-foreground">{i.uom}</span>
          </div>
        ))}
      </div>
    </Dialog>
  );
}
