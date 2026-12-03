"use client";
import { useState } from "react";
import { AlertTriangle, CheckCircle2, PackageCheck, Truck } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { can } from "@/lib/permissions";
import { fmtDate, fmtDateTime, fmtNum, todayHarare } from "@/lib/format";
import { requestPath, uploadWithProgress } from "@/lib/storage";
import type { AttachmentKind, Delivery } from "@/lib/types";
import { cn, errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Badge, Card, EmptyState, Field, Input, Textarea } from "@/components/ui/primitives";
import { Dropzone, toPending, type PendingFile } from "@/components/ui/dropzone";
import { AttachmentList } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";
import type { RequestData } from "./use-request";

async function uploadAll(requestId: string, files: PendingFile[], kind: AttachmentKind, deliveryId: string, set: (f: PendingFile[]) => void, me: { id: string; company_id: string | null }) {
  const sb = supabaseBrowser();
  let cur = files;
  for (const p of files) {
    const path = requestPath(requestId, p.file.name);
    await uploadWithProgress(path, p.file, (pct) => { cur = cur.map((x) => (x.id === p.id ? { ...x, progress: pct } : x)); set(cur); });
    const { error } = await sb.from("attachments").insert({ request_id: requestId, kind, storage_path: path, file_name: p.file.name, mime_type: p.file.type,
      size_bytes: p.file.size, delivery_id: deliveryId, uploaded_by: me.id, company_id: me.company_id });
    if (error) throw error;
  }
}

export function DeliveriesTab({ data, reload }: { data: RequestData; reload: () => void }) {
  const { me, people } = useApp();
  const [creating, setCreating] = useState(false);
  const [receiving, setReceiving] = useState<Delivery | null>(null);
  const items = Object.fromEntries(data.items.map((i) => [i.id, i]));
  const dispatchable = data.items.filter((i) => i.job_type !== "branding" && !i.is_cancelled && i.qty_ready_dispatch - i.qty_delivered > 0);
  const live = !["draft", "cancelled", "completed", "on_hold"].includes(data.request.status);
  const owner = data.request.requested_by === me.id;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted-foreground">{data.deliveries.length} deliver{data.deliveries.length === 1 ? "y" : "ies"} · multiple partial deliveries are supported.{data.overview.branding_count ? " Branding jobs are signed off on the Printing Items tab instead of delivered." : ""}</p>
        {can.recordDelivery(me.role) && live && (
          <Button size="sm" disabled={!dispatchable.length} title={!dispatchable.length ? "Record quantities ready for dispatch first" : undefined} onClick={() => setCreating(true)}>
            <Truck className="h-3.5 w-3.5" />Record delivery
          </Button>
        )}
      </div>
      {data.deliveries.length === 0 && <Card><EmptyState icon={Truck} title="No deliveries yet" body="Deliveries appear here once Giraffe dispatches printed items." /></Card>}
      {data.deliveries.map((d) => {
        const files = data.files.filter((f) => f.delivery_id === d.id);
        return (
          <Card key={d.id} className="overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b px-5 py-3">
              <div>
                <p className="flex items-center gap-2 font-semibold">{d.delivery_note_number}
                  <Badge tone={d.status === "received" ? "emerald" : d.status === "disputed" ? "orange" : "blue"}>{d.status === "dispatched" ? "Awaiting receipt" : d.status === "disputed" ? "Received with issues" : "Received"}</Badge>
                </p>
                <p className="text-xs text-muted-foreground">Dispatched {fmtDate(d.dispatch_date)}{d.expected_date ? ` · expected ${fmtDate(d.expected_date)}` : ""}{d.actual_date ? ` · delivered ${fmtDate(d.actual_date)}` : ""} · {d.location ?? data.request.delivery_location ?? ""}</p>
              </div>
              {d.status === "dispatched" && can.confirmReceipt(me.role, owner) && <Button size="sm" variant="success" onClick={() => setReceiving(d)}><PackageCheck className="h-3.5 w-3.5" />Confirm receipt</Button>}
            </div>
            <table className="w-full text-sm">
              <thead><tr className="table-head"><th className="px-5 py-2">Item</th><th className="px-3 py-2 text-right">Delivered</th><th className="px-3 py-2 text-right">Accepted</th><th className="px-3 py-2 text-right">Damaged</th><th className="px-3 py-2 text-right">Missing</th><th className="px-3 py-2">Quality notes</th></tr></thead>
              <tbody className="divide-y">
                {(d.delivery_items ?? []).map((di) => (
                  <tr key={di.id}>
                    <td className="px-5 py-2">{items[di.item_id]?.name}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{fmtNum(di.qty_delivered)}</td>
                    <td className="px-3 py-2 text-right tabular-nums">{d.status === "dispatched" ? "—" : fmtNum(di.qty_accepted)}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", di.qty_damaged > 0 && "text-urgent")}>{d.status === "dispatched" ? "—" : fmtNum(di.qty_damaged)}</td>
                    <td className={cn("px-3 py-2 text-right tabular-nums", di.qty_missing > 0 && "text-urgent")}>{d.status === "dispatched" ? "—" : fmtNum(di.qty_missing)}</td>
                    <td className="px-3 py-2 text-xs text-muted-foreground">{di.quality_notes}</td>
                  </tr>
                ))}
              </tbody>
            </table>
            <div className="grid gap-4 border-t px-5 py-3 text-sm md:grid-cols-2">
              <div>
                {d.remarks && <p><span className="text-muted-foreground">Giraffe remarks:</span> {d.remarks}</p>}
                <p className="text-xs text-muted-foreground">Recorded by {people[d.created_by]?.full_name} · {fmtDateTime(d.created_at)}</p>
                {d.received_at && <p className="mt-1 text-xs text-muted-foreground">Receipt confirmed by {people[d.received_by ?? ""]?.full_name} · {fmtDateTime(d.received_at)}</p>}
                {d.receipt_feedback && <p className="mt-1"><span className="text-muted-foreground">Feedback:</span> {d.receipt_feedback}</p>}
              </div>
              <div>{files.length ? <AttachmentList files={files} /> : <p className="text-xs text-muted-foreground">No delivery note or photos attached.</p>}</div>
            </div>
          </Card>
        );
      })}
      {creating && <CreateDeliveryDialog data={data} onClose={() => setCreating(false)} onDone={() => { setCreating(false); reload(); }} />}
      {receiving && <ReceiveDialog delivery={receiving} data={data} onClose={() => setReceiving(null)} onDone={() => { setReceiving(null); reload(); }} />}
    </div>
  );
}

function CreateDeliveryDialog({ data, onClose, onDone }: { data: RequestData; onClose: () => void; onDone: () => void }) {
  const { me } = useApp();
  const avail = data.items.filter((i) => i.job_type !== "branding" && !i.is_cancelled && i.qty_ready_dispatch - i.qty_delivered > 0);
  const [qty, setQty] = useState<Record<string, string>>(() => Object.fromEntries(avail.map((i) => [i.id, String(i.qty_ready_dispatch - i.qty_delivered)])));
  const [f, setF] = useState({ note: "", dispatch: todayHarare(), expected: "", location: data.request.delivery_location ?? "", remarks: "" });
  const [note, setNote] = useState<PendingFile[]>([]);
  const [photos, setPhotos] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const save = async () => {
    if (!f.note.trim()) return toast.error("Enter the delivery note number");
    const lines = avail.map((i) => ({ item_id: i.id, qty: Number(qty[i.id] || 0) })).filter((l) => l.qty > 0);
    if (!lines.length) return toast.error("Enter at least one delivered quantity");
    setBusy(true);
    const { data: id, error } = await supabaseBrowser().rpc("create_delivery", {
      p_request: data.request.id, p_note_number: f.note, p_dispatch_date: f.dispatch, p_expected_date: f.expected || null,
      p_location: f.location || null, p_remarks: f.remarks || null, p_items: lines,
    });
    if (error) { setBusy(false); return toast.error(errorMessage(error)); }
    try {
      await uploadAll(data.request.id, note, "delivery_note", id as string, setNote, me);
      await uploadAll(data.request.id, photos, "delivery_photo", id as string, setPhotos, me);
    } catch (e) { toast.error(errorMessage(e)); }
    setBusy(false);
    toast.success("Delivery recorded — Probottlers asked to confirm receipt");
    onDone();
  };
  return (
    <Dialog open onClose={onClose} size="lg" title="Record delivery" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Record delivery</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Delivery note number" required><Input value={f.note} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        <Field label="Delivery location"><Input value={f.location} onChange={(e) => setF({ ...f, location: e.target.value })} /></Field>
        <Field label="Dispatch date" required><Input type="date" value={f.dispatch} onChange={(e) => setF({ ...f, dispatch: e.target.value })} /></Field>
        <Field label="Expected delivery date"><Input type="date" value={f.expected} onChange={(e) => setF({ ...f, expected: e.target.value })} /></Field>
      </div>
      <p className="mb-2 mt-5 text-sm font-semibold">Items in this delivery</p>
      <div className="space-y-2">
        {avail.map((i) => (
          <div key={i.id} className="flex items-center gap-3 rounded-lg border px-3 py-2">
            <div className="min-w-0 flex-1"><p className="truncate text-sm font-medium">{i.name}</p><p className="text-[11px] text-muted-foreground">{fmtNum(i.qty_ready_dispatch - i.qty_delivered)} ready · {fmtNum(i.qty_delivered)} already delivered of {fmtNum(i.quantity_required)}</p></div>
            <Input className="h-9 w-28 text-right" type="number" min="0" max={i.qty_ready_dispatch - i.qty_delivered} value={qty[i.id] ?? ""} onChange={(e) => setQty({ ...qty, [i.id]: e.target.value })} />
          </div>
        ))}
      </div>
      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div><span className="label">Delivery note attachment</span><Dropzone compact files={note} onAdd={(x) => setNote((l) => [...l, ...toPending(x)])} onRemove={(id) => setNote((l) => l.filter((p) => p.id !== id))} /></div>
        <div><span className="label">Delivery photographs</span><Dropzone compact accept="image/*" files={photos} onAdd={(x) => setPhotos((l) => [...l, ...toPending(x)])} onRemove={(id) => setPhotos((l) => l.filter((p) => p.id !== id))} /></div>
        <Field label="Delivery remarks" className="sm:col-span-2"><Textarea value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
      </div>
    </Dialog>
  );
}

function ReceiveDialog({ delivery, data, onClose, onDone }: { delivery: Delivery; data: RequestData; onClose: () => void; onDone: () => void }) {
  const { me } = useApp();
  const items = Object.fromEntries(data.items.map((i) => [i.id, i]));
  const lines = delivery.delivery_items ?? [];
  const [vals, setVals] = useState<Record<string, { accepted: string; damaged: string; missing: string; notes: string }>>(
    () => Object.fromEntries(lines.map((l) => [l.id, { accepted: String(l.qty_delivered), damaged: "0", missing: "0", notes: "" }])));
  const [feedback, setFeedback] = useState("");
  const [date, setDate] = useState(todayHarare());
  const [photos, setPhotos] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const invalid = lines.find((l) => { const v = vals[l.id]!; return Number(v.accepted) + Number(v.damaged) + Number(v.missing) > l.qty_delivered; });
  const issues = lines.some((l) => Number(vals[l.id]!.damaged) + Number(vals[l.id]!.missing) > 0);
  const save = async () => {
    if (invalid) return;
    setBusy(true);
    const { error } = await supabaseBrowser().rpc("confirm_delivery_receipt", {
      p_delivery: delivery.id, p_feedback: feedback || null, p_actual_date: date,
      p_items: lines.map((l) => ({ delivery_item_id: l.id, accepted: Number(vals[l.id]!.accepted || 0), damaged: Number(vals[l.id]!.damaged || 0), missing: Number(vals[l.id]!.missing || 0), notes: vals[l.id]!.notes || null })),
    });
    if (error) { setBusy(false); return toast.error(errorMessage(error)); }
    try { await uploadAll(data.request.id, photos, "delivery_photo", delivery.id, setPhotos, me); } catch (e) { toast.error(errorMessage(e)); }
    setBusy(false);
    toast.success(issues ? "Receipt recorded with issues — Giraffe notified" : "Receipt confirmed");
    onDone();
  };
  return (
    <Dialog open onClose={onClose} size="lg" title={`Confirm receipt · ${delivery.delivery_note_number}`} description="Record what was accepted. Damaged or missing items stay outstanding."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button variant={issues ? "primary" : "success"} loading={busy} disabled={!!invalid} onClick={save}>{issues ? <AlertTriangle className="h-4 w-4" /> : <CheckCircle2 className="h-4 w-4" />}Confirm receipt</Button></>}>
      <div className="space-y-3">
        {lines.map((l) => {
          const v = vals[l.id]!;
          const set = (p: Partial<typeof v>) => setVals({ ...vals, [l.id]: { ...v, ...p } });
          return (
            <div key={l.id} className="rounded-xl border p-3">
              <p className="text-sm font-medium">{items[l.item_id]?.name} <span className="font-normal text-muted-foreground">· {fmtNum(l.qty_delivered)} delivered</span></p>
              <div className="mt-2 grid grid-cols-3 gap-2">
                <Field label="Accepted"><Input type="number" min="0" value={v.accepted} onChange={(e) => set({ accepted: e.target.value })} /></Field>
                <Field label="Damaged"><Input type="number" min="0" value={v.damaged} onChange={(e) => set({ damaged: e.target.value })} /></Field>
                <Field label="Missing"><Input type="number" min="0" value={v.missing} onChange={(e) => set({ missing: e.target.value })} /></Field>
              </div>
              <Input className="mt-2" placeholder="Quality issues (optional)" value={v.notes} onChange={(e) => set({ notes: e.target.value })} />
              {invalid?.id === l.id && <p className="mt-1 text-xs text-urgent">Accepted + damaged + missing cannot exceed {fmtNum(l.qty_delivered)}.</p>}
            </div>
          );
        })}
        <div className="grid gap-3 sm:grid-cols-2">
          <Field label="Actual delivery date"><Input type="date" value={date} onChange={(e) => setDate(e.target.value)} /></Field>
        </div>
        <Field label="Delivery feedback"><Textarea value={feedback} onChange={(e) => setFeedback(e.target.value)} /></Field>
        <div><span className="label">Photographs</span><Dropzone compact accept="image/*" files={photos} onAdd={(x) => setPhotos((l) => [...l, ...toPending(x)])} onRemove={(id) => setPhotos((l) => l.filter((p) => p.id !== id))} /></div>
      </div>
    </Dialog>
  );
}
