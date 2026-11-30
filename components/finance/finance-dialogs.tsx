"use client";
import { useEffect, useMemo, useState } from "react";
import { AlertTriangle } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { fmtMoney, todayHarare, addDays } from "@/lib/format";
import { folderPath, requestPath, uploadWithProgress } from "@/lib/storage";
import type { InvoiceStatus } from "@/lib/types";
import { errorMessage, round2 } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Dialog } from "@/components/ui/dialog";
import { Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { Dropzone, toPending, type PendingFile } from "@/components/ui/dropzone";
import { useApp } from "@/components/shell/app-context";

interface ApprovedRequest { id: string; request_number: string; title: string; approved_currency: string; approved_total: number }

/** Giraffe uploads an invoice against a request with an approved quotation. */
export function InvoiceDialog({ requestId, onClose, onDone }: { requestId?: string; onClose: () => void; onDone: () => void }) {
  const { me } = useApp();
  const [requests, setRequests] = useState<(ApprovedRequest & { invoiced: number })[]>([]);
  const [f, setF] = useState({ request: requestId ?? "", number: "", date: todayHarare(), po: "", amount: "", due: addDays(todayHarare(), 30), terms: "30 days", remarks: "" });
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    (async () => {
      const sb = supabaseBrowser();
      const [{ data: reqs }, { data: fin }] = await Promise.all([
        sb.from("v_request_overview").select("id,request_number,title,approved_currency,approved_total").not("approved_quotation_id", "is", null).neq("status", "cancelled").order("request_number", { ascending: false }),
        sb.from("v_request_finance").select("request_id, invoiced"),
      ]);
      const inv = Object.fromEntries((fin ?? []).map((x) => [x.request_id, Number(x.invoiced)]));
      setRequests(((reqs ?? []) as ApprovedRequest[]).map((r) => ({ ...r, invoiced: inv[r.id] ?? 0 })));
    })();
  }, []);
  const req = requests.find((r) => r.id === f.request);
  const remaining = req ? round2(Number(req.approved_total) - req.invoiced) : 0;
  const exceeds = req && Number(f.amount) > remaining;

  const save = async () => {
    if (!req) return toast.error("Choose the printing request");
    if (!f.number.trim() || !(Number(f.amount) > 0)) return toast.error("Enter the invoice number and amount");
    setBusy(true);
    const sb = supabaseBrowser();
    const { data, error } = await sb.from("invoices").insert({
      request_id: req.id, invoice_number: f.number.trim(), invoice_date: f.date, po_number: f.po || null, amount: Number(f.amount),
      currency: req.approved_currency, due_date: f.due || null, payment_terms: f.terms || null, remarks: f.remarks || null, created_by: me.id,
    }).select("id, review_status").single();
    if (error) { setBusy(false); return toast.error(errorMessage(error)); }
    for (const p of files) {
      try {
        const path = requestPath(req.id, p.file.name);
        await uploadWithProgress(path, p.file);
        await sb.from("attachments").insert({ request_id: req.id, kind: "invoice", storage_path: path, file_name: p.file.name, mime_type: p.file.type, size_bytes: p.file.size, invoice_id: data.id, uploaded_by: me.id, company_id: me.company_id });
      } catch (e) { toast.error(errorMessage(e)); }
    }
    setBusy(false);
    toast.success(data.review_status === "pending_review" ? "Invoice uploaded — it exceeds the approved amount and awaits Probottlers review" : "Invoice uploaded");
    onDone();
  };

  return (
    <Dialog open onClose={onClose} size="lg" title="Upload invoice" footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save}>Upload invoice</Button></>}>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Related printing request" required className="sm:col-span-2">
          <Select value={f.request} onChange={(e) => setF({ ...f, request: e.target.value })} disabled={!!requestId}>
            <option value="">Choose a request with an approved quotation…</option>
            {requests.map((r) => <option key={r.id} value={r.id}>{r.request_number} · {r.title} · {fmtMoney(r.approved_total, r.approved_currency)}</option>)}
          </Select>
        </Field>
        {req && <p className="text-xs text-muted-foreground sm:col-span-2">Approved {fmtMoney(req.approved_total, req.approved_currency)} · already invoiced {fmtMoney(req.invoiced, req.approved_currency)} · remaining <b>{fmtMoney(remaining, req.approved_currency)}</b>. Invoice currency is fixed to {req.approved_currency}.</p>}
        <Field label="Invoice number" required><Input value={f.number} onChange={(e) => setF({ ...f, number: e.target.value })} /></Field>
        <Field label="Invoice date" required><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label={`Invoice amount${req ? ` (${req.approved_currency})` : ""}`} required><Input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Purchase order number"><Input value={f.po} onChange={(e) => setF({ ...f, po: e.target.value })} /></Field>
        <Field label="Payment due date"><Input type="date" value={f.due} onChange={(e) => setF({ ...f, due: e.target.value })} /></Field>
        <Field label="Payment terms"><Input value={f.terms} onChange={(e) => setF({ ...f, terms: e.target.value })} /></Field>
        <Field label="Remarks" className="sm:col-span-2"><Textarea value={f.remarks} onChange={(e) => setF({ ...f, remarks: e.target.value })} /></Field>
        <div className="sm:col-span-2"><span className="label">Invoice attachment</span><Dropzone compact accept=".pdf,image/*" files={files} onAdd={(x) => setFiles((l) => [...l, ...toPending(x)])} onRemove={(id) => setFiles((l) => l.filter((p) => p.id !== id))} /></div>
        {exceeds && <p className="flex items-center gap-2 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-700 dark:bg-amber-500/10 dark:text-amber-300 sm:col-span-2"><AlertTriangle className="h-4 w-4" />This exceeds the approved quotation. It will be flagged for review by a Probottlers administrator before it can be paid.</p>}
      </div>
    </Dialog>
  );
}

/** Probottlers finance records a payment and allocates it to one or more invoices in the same currency. */
export function PaymentDialog({ invoices, preselect, onClose, onDone }: { invoices: InvoiceStatus[]; preselect?: string; onClose: () => void; onDone: () => void }) {
  const { me, currencies } = useApp();
  const payable = invoices.filter((i) => !i.is_void && i.review_status === "accepted" && Number(i.outstanding) > 0);
  const pre = payable.find((i) => i.id === preselect);
  const [currency, setCurrency] = useState(pre?.currency ?? "USD");
  const [f, setF] = useState({ date: todayHarare(), amount: pre ? String(pre.outstanding) : "", reference: "", method: "Bank transfer", notes: "" });
  const [alloc, setAlloc] = useState<Record<string, string>>(pre ? { [pre.id]: String(pre.outstanding) } : {});
  const [files, setFiles] = useState<PendingFile[]>([]);
  const [busy, setBusy] = useState(false);
  const list = payable.filter((i) => i.currency === currency);
  const allocated = round2(Object.entries(alloc).filter(([id]) => list.some((i) => i.id === id)).reduce((a, [, v]) => a + Number(v || 0), 0));
  const amount = Number(f.amount || 0);
  const over = list.find((i) => Number(alloc[i.id] || 0) > Number(i.outstanding));

  const autoAllocate = () => {
    let left = amount;
    const next: Record<string, string> = {};
    for (const i of [...list].sort((a, b) => (a.due_date ?? "").localeCompare(b.due_date ?? ""))) {
      const take = round2(Math.min(left, Number(i.outstanding)));
      if (take > 0) { next[i.id] = String(take); left = round2(left - take); }
    }
    setAlloc(next);
  };

  const save = async () => {
    if (!(amount > 0)) return toast.error("Enter the payment amount");
    if (allocated <= 0) return toast.error("Allocate the payment to at least one invoice");
    if (allocated > amount) return toast.error("Allocations exceed the payment amount");
    if (over) return toast.error(`${over.invoice_number}: allocation exceeds the outstanding balance`);
    setBusy(true);
    const sb = supabaseBrowser();
    const { data: pid, error } = await sb.rpc("record_payment", {
      p_date: f.date, p_amount: amount, p_currency: currency, p_reference: f.reference || null, p_method: f.method || null, p_notes: f.notes || null,
      p_allocations: list.filter((i) => Number(alloc[i.id] || 0) > 0).map((i) => ({ invoice_id: i.id, amount: Number(alloc[i.id]) })),
    });
    if (error) { setBusy(false); return toast.error(errorMessage(error)); }
    for (const p of files) {
      try {
        const path = folderPath("payments", p.file.name);
        await uploadWithProgress(path, p.file);
        await sb.from("attachments").insert({ kind: "payment_proof", storage_path: path, file_name: p.file.name, mime_type: p.file.type, size_bytes: p.file.size, payment_id: pid, uploaded_by: me.id, company_id: me.company_id });
      } catch (e) { toast.error(errorMessage(e)); }
    }
    setBusy(false);
    toast.success("Payment recorded");
    onDone();
  };

  return (
    <Dialog open onClose={onClose} size="lg" title="Record payment" description="Payments are allocated to invoices in the same currency. Recorded payments can be voided but not edited."
      footer={<><Button variant="ghost" onClick={onClose}>Cancel</Button><Button loading={busy} onClick={save} disabled={allocated <= 0 || allocated > amount || !!over}>Record payment</Button></>}>
      <div className="grid gap-4 sm:grid-cols-3">
        <Field label="Currency"><Select value={currency} onChange={(e) => { setCurrency(e.target.value); setAlloc({}); }}>{currencies.map((c) => <option key={c.code}>{c.code}</option>)}</Select></Field>
        <Field label="Amount" required><Input type="number" min="0" step="0.01" value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} /></Field>
        <Field label="Payment date" required><Input type="date" value={f.date} onChange={(e) => setF({ ...f, date: e.target.value })} /></Field>
        <Field label="Payment reference"><Input value={f.reference} onChange={(e) => setF({ ...f, reference: e.target.value })} /></Field>
        <Field label="Method"><Select value={f.method} onChange={(e) => setF({ ...f, method: e.target.value })}>{["Bank transfer", "RTGS", "Cash", "Cheque", "Mobile money", "Other"].map((m) => <option key={m}>{m}</option>)}</Select></Field>
        <Field label="Notes"><Input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      </div>
      <div className="mb-2 mt-5 flex items-center justify-between">
        <p className="text-sm font-semibold">Allocate to invoices</p>
        <Button size="sm" variant="ghost" disabled={!amount} onClick={autoAllocate}>Auto-allocate oldest first</Button>
      </div>
      {list.length === 0 && <p className="text-sm text-muted-foreground">No accepted {currency} invoices with an outstanding balance.</p>}
      <div className="space-y-2">
        {list.map((i) => (
          <div key={i.id} className="flex items-center gap-3 rounded-lg border px-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-medium">{i.invoice_number} · {i.request_number}</p>
              <p className="text-[11px] text-muted-foreground">Outstanding {fmtMoney(i.outstanding, i.currency)} of {fmtMoney(i.amount, i.currency)}{i.due_date ? ` · due ${i.due_date}` : ""}</p>
            </div>
            <Input className="h-9 w-32 text-right" type="number" min="0" step="0.01" value={alloc[i.id] ?? ""} onChange={(e) => setAlloc({ ...alloc, [i.id]: e.target.value })} />
          </div>
        ))}
      </div>
      <p className="mt-3 text-right text-sm">Allocated <b>{fmtMoney(allocated, currency)}</b> of {fmtMoney(amount, currency)}{allocated < amount && amount > 0 ? ` · ${fmtMoney(round2(amount - allocated), currency)} unallocated` : ""}</p>
      <div className="mt-4"><span className="label">Proof of payment</span><Dropzone compact files={files} onAdd={(x) => setFiles((l) => [...l, ...toPending(x)])} onRemove={(id) => setFiles((l) => l.filter((p) => p.id !== id))} /></div>
    </Dialog>
  );
}

export function useInvoiceActions(reload: () => void) {
  return useMemo(() => ({
    review: async (id: string, decision: "accepted" | "rejected", note?: string) => {
      const { error } = await supabaseBrowser().rpc("review_invoice", { p_invoice: id, p_decision: decision, p_note: note ?? null });
      if (error) toast.error(errorMessage(error)); else { toast.success(`Invoice ${decision}`); reload(); }
    },
    dispute: async (id: string, disputed: boolean, reason?: string) => {
      const { error } = await supabaseBrowser().rpc("set_invoice_dispute", { p_invoice: id, p_disputed: disputed, p_reason: reason ?? null });
      if (error) toast.error(errorMessage(error)); else { toast.success(disputed ? "Invoice disputed" : "Dispute resolved"); reload(); }
    },
    voidInvoice: async (id: string, reason: string) => {
      const { error } = await supabaseBrowser().rpc("void_invoice", { p_invoice: id, p_reason: reason });
      if (error) toast.error(errorMessage(error)); else { toast.success("Invoice voided"); reload(); }
    },
  }), [reload]);
}
