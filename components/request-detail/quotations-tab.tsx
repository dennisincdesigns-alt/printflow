"use client";
import { useEffect, useMemo, useState } from "react";
import { CheckCircle2, FileDown, FilePlus2, GitCompare, Paperclip, Plus, RotateCcw, Save, Send, Trash2, XCircle } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { can } from "@/lib/permissions";
import { CHARGE_TYPE, QUOTE_STATUS } from "@/lib/constants";
import { fmtDate, fmtDateTime, fmtMoney, fmtNum, todayHarare } from "@/lib/format";
import { downloadPdf } from "@/lib/export";
import { requestPath, uploadWithProgress } from "@/lib/storage";
import type { ChargeType, QuotationCharge, QuotationLine } from "@/lib/types";
import { cn, errorMessage, round2 } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Card, CardHeader, EmptyState, Field, Input, Select, Textarea } from "@/components/ui/primitives";
import { QuoteBadge } from "@/components/common/badges";
import { openFile } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";
import type { QuoteBundle, RequestData } from "./use-request";

export function calcLine(qty: number, unit: number, discount: number, rate: number) {
  const total = round2(qty * unit);
  const net = round2(total - discount);
  const tax = round2(net * rate);
  return { total, net, tax, final: round2(net + tax) };
}

export function QuotationsTab({ data, reload }: { data: RequestData; reload: () => void }) {
  const { me, currencies, people } = useApp();
  const quotes = data.quotes;
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = quotes.find((q) => q.id === selectedId) ?? quotes[0] ?? null;
  const [currency, setCurrency] = useState("USD");
  const [busy, setBusy] = useState(false);
  const r = data.request;
  const canCreate = can.editPricing(me.role) && ["request_submitted", "awaiting_quotation"].includes(r.status) && !quotes.some((q) => ["draft", "submitted"].includes(q.status));
  const canRevise = can.editPricing(me.role) && quotes.length > 0 && !quotes.some((q) => ["draft", "submitted"].includes(q.status))
    && !["completed", "cancelled", "draft"].includes(r.status);

  useEffect(() => { setSelectedId(null); }, [quotes.length]);

  async function create() {
    setBusy(true);
    const { error } = await supabaseBrowser().rpc("create_quotation", { p_request: r.id, p_currency: currency });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("Draft quotation created — enter unit costs");
    reload();
  }
  async function revise(id: string) {
    setBusy(true);
    const { error } = await supabaseBrowser().rpc("create_quotation_revision", { p_quote: id });
    setBusy(false);
    if (error) return toast.error(errorMessage(error));
    toast.success("New quotation version created");
    reload();
  }

  if (!quotes.length) {
    return (
      <Card>
        <EmptyState icon={FilePlus2} title={canCreate ? "Prepare the quotation" : "No quotation yet"}
          body={canCreate ? "A line is created for every requested item. Enter unit costs, discounts, tax and any additional charges." : "Giraffe will submit an itemised quotation for approval."}
          action={canCreate ? (
            <div className="flex items-center gap-2">
              <Select className="w-32" value={currency} onChange={(e) => setCurrency(e.target.value)}>
                {currencies.filter((c) => c.is_active).map((c) => <option key={c.code} value={c.code}>{c.code}</option>)}
              </Select>
              <Button loading={busy} onClick={create}><FilePlus2 className="h-4 w-4" />Create quotation</Button>
            </div>
          ) : undefined} />
      </Card>
    );
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center gap-2">
        {quotes.map((q) => (
          <button key={q.id} onClick={() => setSelectedId(q.id)}
            className={cn("flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs transition", selected?.id === q.id ? "border-electric bg-electric/5" : "bg-card hover:bg-muted")}>
            <span className="font-semibold">v{q.version_no}</span>
            <QuoteBadge status={q.status} />
            <span className="tabular-nums text-muted-foreground">{fmtMoney(q.grand_total, q.currency)}</span>
          </button>
        ))}
        <div className="ml-auto flex gap-2">
          {canCreate && <Button size="sm" loading={busy} onClick={create}><FilePlus2 className="h-3.5 w-3.5" />New version</Button>}
          {canRevise && <Button size="sm" variant="outline" loading={busy} onClick={() => revise(quotes[0]!.id)}><RotateCcw className="h-3.5 w-3.5" />Revise prices (new version)</Button>}
        </div>
      </div>
      {selected && (
        selected.status === "draft" && can.editPricing(me.role)
          ? <QuoteEditor key={selected.id + selected.version_no} quote={selected} data={data} reload={reload} />
          : <QuoteView quote={selected} previous={quotes.find((q) => q.version_no === selected.version_no - 1)} data={data} reload={reload} people={people} />
      )}
    </div>
  );
}

// ------------------------------------------------------------------ editor (Giraffe)
function QuoteEditor({ quote, data, reload }: { quote: QuoteBundle; data: RequestData; reload: () => void }) {
  const { me, currencies, taxRates } = useApp();
  const [lines, setLines] = useState(() => quote.lines.map((l) => ({ ...l, unit: String(l.unit_cost), disc: String(l.discount), rate: String(round2(l.tax_rate * 100)) })));
  const [charges, setCharges] = useState<(Partial<QuotationCharge> & { key: string; amt: string; rate: string })[]>(
    () => quote.charges.map((c) => ({ ...c, key: c.id, amt: String(c.amount), rate: String(round2(c.tax_rate * 100)) })));
  const [meta, setMeta] = useState({ currency: quote.currency, notes: quote.notes ?? "", valid_until: quote.valid_until ?? "" });
  const [busy, setBusy] = useState<null | "save" | "submit" | "pdf">(null);
  const items = Object.fromEntries(data.items.map((i) => [i.id, i]));
  const defaultRate = String(round2((taxRates.find((t) => t.is_default)?.rate ?? 0) * 100));

  const calc = useMemo(() => {
    const ls = lines.map((l) => ({ id: l.id, ...calcLine(Number(l.quantity), Number(l.unit || 0), Number(l.disc || 0), Number(l.rate || 0) / 100) }));
    const cs = charges.map((c) => { const a = Number(c.amt || 0); const t = round2(a * Number(c.rate || 0) / 100); return { key: c.key, amount: a, tax: t, final: round2(a + t) }; });
    const sub = round2(ls.reduce((a, l) => a + l.total, 0));
    const disc = round2(lines.reduce((a, l) => a + Number(l.disc || 0), 0));
    const tax = round2(ls.reduce((a, l) => a + l.tax, 0) + cs.reduce((a, c) => a + c.tax, 0));
    const chg = round2(cs.reduce((a, c) => a + c.amount, 0));
    return { ls: Object.fromEntries(ls.map((l) => [l.id, l])), cs: Object.fromEntries(cs.map((c) => [c.key, c])), sub, disc, tax, chg, grand: round2(sub - disc + chg + tax) };
  }, [lines, charges]);

  async function persist(): Promise<boolean> {
    const sb = supabaseBrowser();
    for (const l of lines) {
      const orig = quote.lines.find((o) => o.id === l.id)!;
      const patch = { unit_cost: Number(l.unit || 0), discount: Number(l.disc || 0), tax_rate: Number(l.rate || 0) / 100, est_completion: l.est_completion || null, remarks: l.remarks || null };
      if (patch.unit_cost !== Number(orig.unit_cost) || patch.discount !== Number(orig.discount) || patch.tax_rate !== Number(orig.tax_rate) || patch.est_completion !== orig.est_completion || patch.remarks !== orig.remarks) {
        const { error } = await sb.from("quotation_lines").update(patch).eq("id", l.id);
        if (error) { toast.error(`${items[l.request_item_id]?.name}: ${errorMessage(error)}`); return false; }
      }
    }
    const keep = charges.filter((c) => c.id).map((c) => c.id!);
    for (const c of quote.charges.filter((c) => !keep.includes(c.id))) await sb.from("quotation_charges").delete().eq("id", c.id);
    for (const c of charges) {
      const row = { charge_type: c.charge_type as ChargeType, description: c.description || null, amount: Number(c.amt || 0), tax_rate: Number(c.rate || 0) / 100 };
      const { error } = c.id ? await sb.from("quotation_charges").update(row).eq("id", c.id) : await sb.from("quotation_charges").insert({ ...row, quotation_id: quote.id });
      if (error) { toast.error(errorMessage(error)); return false; }
    }
    const { error } = await sb.from("quotations").update({ currency: meta.currency, notes: meta.notes || null, valid_until: meta.valid_until || null }).eq("id", quote.id);
    if (error) { toast.error(errorMessage(error)); return false; }
    return true;
  }

  async function save() { setBusy("save"); const ok = await persist(); setBusy(null); if (ok) { toast.success("Quotation saved"); reload(); } }
  async function submit() {
    if (lines.some((l) => !(Number(l.unit) > 0))) return toast.error("Enter a unit cost for every item");
    setBusy("submit");
    if (await persist()) {
      const { error } = await supabaseBrowser().rpc("submit_quotation", { p_quote: quote.id });
      if (error) toast.error(errorMessage(error)); else { toast.success("Quotation submitted to Probottlers"); reload(); }
    }
    setBusy(null);
  }
  async function attachPdf(file: File) {
    setBusy("pdf");
    try {
      const path = requestPath(data.request.id, file.name);
      await uploadWithProgress(path, file);
      const sb = supabaseBrowser();
      const { data: att, error } = await sb.from("attachments").insert({ request_id: data.request.id, kind: "quotation_pdf", storage_path: path, file_name: file.name,
        mime_type: file.type, size_bytes: file.size, quotation_id: quote.id, uploaded_by: me.id, company_id: me.company_id }).select("id").single();
      if (error) throw error;
      const { error: e2 } = await sb.from("quotations").update({ pdf_attachment_id: att.id }).eq("id", quote.id);
      if (e2) throw e2;
      toast.success("Official PDF attached");
      reload();
    } catch (e) { toast.error(errorMessage(e)); }
    setBusy(null);
  }
  async function discard() {
    if (!confirm("Delete this draft quotation version?")) return;
    const { error } = await supabaseBrowser().from("quotations").delete().eq("id", quote.id);
    if (error) toast.error(errorMessage(error)); else reload();
  }
  const pdf = data.files.find((f) => f.id === quote.pdf_attachment_id);
  const set = (id: string, p: Record<string, string>) => setLines((ls) => ls.map((l) => (l.id === id ? { ...l, ...p } : l)));

  return (
    <Card className="overflow-hidden">
      <CardHeader title={`${quote.quote_number} · version ${quote.version_no} (draft)`} subtitle="Only Giraffe administrators can enter or revise supplier pricing. Totals calculate automatically."
        action={<div className="flex items-center gap-2">
          <Select className="h-8 w-24 text-xs" value={meta.currency} onChange={(e) => setMeta({ ...meta, currency: e.target.value })}>
            {currencies.filter((c) => c.is_active).map((c) => <option key={c.code}>{c.code}</option>)}
          </Select>
        </div>} />
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[1150px] text-sm">
          <thead><tr className="table-head">
            <th className="px-4 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2 text-right">Qty</th>
            <th className="px-3 py-2 w-32">Unit cost</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2 w-28">Discount</th>
            <th className="px-3 py-2 w-24">Tax %</th><th className="px-3 py-2 text-right">Tax</th><th className="px-3 py-2 text-right">Final</th>
            <th className="px-3 py-2 w-36">Est. completion</th><th className="px-3 py-2 w-44">Remarks</th>
          </tr></thead>
          <tbody className="divide-y">
            {lines.map((l) => {
              const c = calc.ls[l.id]!;
              const it = items[l.request_item_id];
              return (
                <tr key={l.id}>
                  <td className="px-4 py-2 text-muted-foreground">{l.line_no}</td>
                  <td className="px-3 py-2"><p className="font-medium">{it?.name}</p><p className="text-[11px] text-muted-foreground">{it?.description ?? it?.material}</p></td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtNum(l.quantity)} <span className="text-[11px] text-muted-foreground">{l.uom}</span></td>
                  <td className="px-3 py-2"><Input className={cn("h-8 text-right", !(Number(l.unit) > 0) && "border-amber-400")} type="number" min="0" step="0.0001" value={l.unit} onChange={(e) => set(l.id, { unit: e.target.value })} /></td>
                  <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(c.total, meta.currency)}</td>
                  <td className="px-3 py-2"><Input className="h-8 text-right" type="number" min="0" step="0.01" value={l.disc} onChange={(e) => set(l.id, { disc: e.target.value })} /></td>
                  <td className="px-3 py-2"><Input className="h-8 text-right" type="number" min="0" max="99" step="0.01" value={l.rate} onChange={(e) => set(l.id, { rate: e.target.value })} /></td>
                  <td className="px-3 py-2 text-right tabular-nums text-muted-foreground">{fmtMoney(c.tax, meta.currency)}</td>
                  <td className="px-3 py-2 text-right font-semibold tabular-nums">{fmtMoney(c.final, meta.currency)}</td>
                  <td className="px-3 py-2"><Input className="h-8" type="date" value={l.est_completion ?? ""} min={todayHarare()} onChange={(e) => set(l.id, { est_completion: e.target.value })} /></td>
                  <td className="px-3 py-2"><Input className="h-8" value={l.remarks ?? ""} onChange={(e) => set(l.id, { remarks: e.target.value })} /></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>

      <div className="grid gap-6 border-t p-5 lg:grid-cols-[1fr_340px]">
        <div className="space-y-4">
          <div>
            <div className="mb-2 flex items-center justify-between">
              <p className="text-sm font-semibold">Additional charges</p>
              <Button size="sm" variant="secondary" onClick={() => setCharges((c) => [...c, { key: crypto.randomUUID(), charge_type: "transportation", description: "", amt: "", rate: defaultRate }])}><Plus className="h-3.5 w-3.5" />Add charge</Button>
            </div>
            {charges.length === 0 && <p className="text-sm text-muted-foreground">Transportation, installation, artwork setup, printing setup, finishing or other charges.</p>}
            <div className="space-y-2">
              {charges.map((c) => (
                <div key={c.key} className="grid grid-cols-12 items-center gap-2">
                  <Select className="col-span-3 h-9" value={c.charge_type} onChange={(e) => setCharges((l) => l.map((x) => (x.key === c.key ? { ...x, charge_type: e.target.value as ChargeType } : x)))}>
                    {Object.entries(CHARGE_TYPE).map(([k, v]) => <option key={k} value={k}>{v}</option>)}
                  </Select>
                  <Input className="col-span-4 h-9" placeholder="Description" value={c.description ?? ""} onChange={(e) => setCharges((l) => l.map((x) => (x.key === c.key ? { ...x, description: e.target.value } : x)))} />
                  <Input className="col-span-2 h-9 text-right" type="number" min="0" step="0.01" placeholder="Amount" value={c.amt} onChange={(e) => setCharges((l) => l.map((x) => (x.key === c.key ? { ...x, amt: e.target.value } : x)))} />
                  <Input className="col-span-1 h-9 text-right" type="number" min="0" step="0.01" title="Tax %" value={c.rate} onChange={(e) => setCharges((l) => l.map((x) => (x.key === c.key ? { ...x, rate: e.target.value } : x)))} />
                  <span className="col-span-1 text-right text-xs tabular-nums">{fmtMoney(calc.cs[c.key]?.final ?? 0, meta.currency)}</span>
                  <button className="col-span-1 justify-self-end rounded p-1.5 text-muted-foreground hover:text-urgent" onClick={() => setCharges((l) => l.filter((x) => x.key !== c.key))} aria-label="Remove charge"><Trash2 className="h-4 w-4" /></button>
                </div>
              ))}
            </div>
          </div>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Valid until"><Input type="date" value={meta.valid_until} onChange={(e) => setMeta({ ...meta, valid_until: e.target.value })} /></Field>
            <div>
              <span className="label">Official PDF quotation</span>
              {pdf ? <button className="flex h-10 items-center gap-2 text-sm text-electric" onClick={() => openFile(pdf.storage_path, pdf.file_name)}><Paperclip className="h-4 w-4" />{pdf.file_name}</button>
                : <label className="flex h-10 cursor-pointer items-center gap-2 rounded-lg border border-dashed px-3 text-sm text-muted-foreground hover:bg-muted">
                    <Paperclip className="h-4 w-4" />{busy === "pdf" ? "Uploading…" : "Attach PDF"}
                    <input type="file" accept=".pdf" className="hidden" onChange={(e) => e.target.files?.[0] && attachPdf(e.target.files[0])} />
                  </label>}
            </div>
            <Field label="Notes to Probottlers" className="sm:col-span-2"><Textarea value={meta.notes} onChange={(e) => setMeta({ ...meta, notes: e.target.value })} /></Field>
          </div>
        </div>
        <Totals currency={meta.currency} sub={calc.sub} disc={calc.disc} chg={calc.chg} tax={calc.tax} grand={calc.grand}>
          <div className="mt-4 space-y-2">
            <Button className="w-full" loading={busy === "submit"} disabled={!!busy} onClick={submit}><Send className="h-4 w-4" />Submit quotation</Button>
            <Button className="w-full" variant="outline" loading={busy === "save"} disabled={!!busy} onClick={save}><Save className="h-4 w-4" />Save draft</Button>
            <Button className="w-full" variant="ghost" disabled={!!busy} onClick={discard}><Trash2 className="h-4 w-4" />Discard draft</Button>
          </div>
        </Totals>
      </div>
    </Card>
  );
}

function Totals({ currency, sub, disc, chg, tax, grand, approved, children }: { currency: string; sub: number; disc: number; chg: number; tax: number; grand: number; approved?: number | null; children?: React.ReactNode }) {
  return (
    <div className="rounded-2xl bg-muted/50 p-4">
      <dl className="space-y-1.5 text-sm">
        <div className="flex justify-between"><dt className="text-muted-foreground">Items subtotal</dt><dd className="tabular-nums">{fmtMoney(sub, currency)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">Discounts</dt><dd className="tabular-nums">−{fmtMoney(disc, currency)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">Additional charges</dt><dd className="tabular-nums">{fmtMoney(chg, currency)}</dd></div>
        <div className="flex justify-between"><dt className="text-muted-foreground">Tax / VAT</dt><dd className="tabular-nums">{fmtMoney(tax, currency)}</dd></div>
        <div className="mt-2 flex justify-between border-t pt-2 text-base font-semibold"><dt>Grand total</dt><dd className="tabular-nums">{fmtMoney(grand, currency)}</dd></div>
        {approved != null && <div className="flex justify-between font-semibold text-success"><dt>Approved</dt><dd className="tabular-nums">{fmtMoney(approved, currency)}</dd></div>}
      </dl>
      {children}
    </div>
  );
}

// ------------------------------------------------------------------ read-only view + decision (Probottlers)
function QuoteView({ quote, previous, data, reload, people }: { quote: QuoteBundle; previous?: QuoteBundle; data: RequestData; reload: () => void; people: ReturnType<typeof useApp>["people"] }) {
  const { me } = useApp();
  const items = Object.fromEntries(data.items.map((i) => [i.id, i]));
  const [decisions, setDecisions] = useState<Record<string, "approved" | "rejected">>(() => Object.fromEntries(quote.lines.map((l) => [l.id, "approved"])));
  const [dialog, setDialog] = useState<null | "approve" | "reject" | "request_revision">(null);
  const [compare, setCompare] = useState(false);
  const deciding = quote.status === "submitted" && can.approveQuotation(me.role);
  const pdf = data.files.find((f) => f.id === quote.pdf_attachment_id);
  const prevLine = (l: QuotationLine) => previous?.lines.find((p) => p.request_item_id === l.request_item_id);
  const nRejected = Object.values(decisions).filter((d) => d === "rejected").length;
  const approvedPreview = round2(quote.lines.filter((l) => decisions[l.id] === "approved").reduce((a, l) => a + Number(l.final_cost), 0)
    + Number(quote.charges_subtotal) + Number(quote.charges_tax_total));

  async function decide(action: string, note: string) {
    const lines = action === "approve" && nRejected ? Object.fromEntries(Object.entries(decisions)) : null;
    const { error } = await supabaseBrowser().rpc("decide_quotation", { p_quote: quote.id, p_action: action, p_lines: lines, p_note: note || null });
    if (error) return toast.error(errorMessage(error));
    toast.success(action === "approve" ? "Quotation approved — prices are now locked" : action === "reject" ? "Quotation rejected" : "Revision requested");
    setDialog(null);
    reload();
  }

  const exportPdf = () => downloadPdf(`${quote.quote_number}-v${quote.version_no}.pdf`, {
    title: `Quotation ${quote.quote_number} v${quote.version_no}`, subtitle: `${data.request.request_number} · ${data.request.title}`,
    summary: [["Status", QUOTE_STATUS[quote.status].label], ["Currency", quote.currency], ["Submitted", fmtDateTime(quote.submitted_at)], ["Valid until", fmtDate(quote.valid_until)],
      ["Decision", quote.decided_at ? `${people[quote.decided_by ?? ""]?.full_name ?? ""} · ${fmtDateTime(quote.decided_at)}` : "—"]],
    headers: ["#", "Item", "Qty", "Unit", "Unit cost", "Total", "Discount", "Tax", "Final", "Est. completion", "Decision", "Remarks"],
    rows: [
      ...quote.lines.map((l) => [l.line_no, items[l.request_item_id]?.name, fmtNum(l.quantity), l.uom, fmtMoney(l.unit_cost, quote.currency), fmtMoney(l.total_cost, quote.currency),
        fmtMoney(l.discount, quote.currency), fmtMoney(l.tax_amount, quote.currency), fmtMoney(l.final_cost, quote.currency), fmtDate(l.est_completion), l.decision, l.remarks]),
      ...quote.charges.map((c) => ["", CHARGE_TYPE[c.charge_type] + (c.description ? ` — ${c.description}` : ""), "", "", "", fmtMoney(c.amount, quote.currency), "", fmtMoney(c.tax_amount, quote.currency), fmtMoney(c.final_amount, quote.currency), "", "", ""]),
    ],
    foot: [["", "Grand total", "", "", "", fmtMoney(quote.items_subtotal + Number(quote.charges_subtotal), quote.currency), fmtMoney(quote.discount_total, quote.currency),
      fmtMoney(Number(quote.items_tax_total) + Number(quote.charges_tax_total), quote.currency), fmtMoney(quote.grand_total, quote.currency), "", "", ""]],
  });

  return (
    <Card className="overflow-hidden">
      <CardHeader title={<span className="flex items-center gap-2">{quote.quote_number} · version {quote.version_no}<QuoteBadge status={quote.status} /></span>}
        subtitle={`Submitted ${fmtDateTime(quote.submitted_at)}${quote.valid_until ? ` · valid until ${fmtDate(quote.valid_until)}` : ""} · ${quote.currency}`}
        action={<div className="flex gap-2">
          {previous && <Button size="sm" variant={compare ? "secondary" : "ghost"} onClick={() => setCompare((c) => !c)}><GitCompare className="h-3.5 w-3.5" />Compare v{previous.version_no}</Button>}
          {pdf && <Button size="sm" variant="ghost" onClick={() => openFile(pdf.storage_path, pdf.file_name)}><Paperclip className="h-3.5 w-3.5" />Official PDF</Button>}
          <Button size="sm" variant="outline" onClick={exportPdf}><FileDown className="h-3.5 w-3.5" />Summary PDF</Button>
        </div>} />
      {quote.decision_note && <p className="border-b bg-muted/40 px-5 py-2.5 text-sm"><b>{people[quote.decided_by ?? ""]?.full_name}:</b> {quote.decision_note}</p>}
      <div className="overflow-x-auto scrollbar-thin">
        <table className="w-full min-w-[1000px] text-sm">
          <thead><tr className="table-head">
            <th className="px-4 py-2">#</th><th className="px-3 py-2">Item</th><th className="px-3 py-2">Brand</th><th className="px-3 py-2 text-right">Qty</th>
            <th className="px-3 py-2 text-right">Unit cost</th><th className="px-3 py-2 text-right">Total</th><th className="px-3 py-2 text-right">Discount</th>
            <th className="px-3 py-2 text-right">Tax</th><th className="px-3 py-2 text-right">Final</th><th className="px-3 py-2">Est. completion</th>
            <th className="px-3 py-2">Remarks</th><th className="px-3 py-2">{deciding ? "Decision" : "Status"}</th>
          </tr></thead>
          <tbody className="divide-y">
            {quote.lines.map((l) => {
              const p = compare ? prevLine(l) : undefined;
              const diff = p ? Number(l.unit_cost) - Number(p.unit_cost) : 0;
              return (
                <tr key={l.id} className={cn(l.decision === "rejected" && "bg-red-50/50 text-muted-foreground line-through decoration-red-300 dark:bg-red-500/5")}>
                  <td className="px-4 py-2.5 text-muted-foreground">{l.line_no}</td>
                  <td className="px-3 py-2.5 font-medium">{items[l.request_item_id]?.name}</td>
                  <td className="px-3 py-2.5 text-xs">{data.overview.brand_name}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmtNum(l.quantity)} {l.uom}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">
                    {fmtMoney(l.unit_cost, quote.currency)}
                    {p && diff !== 0 && <span className={cn("ml-1 text-[11px]", diff < 0 ? "text-success" : "text-urgent")}>{diff > 0 ? "▲" : "▼"}{fmtMoney(Math.abs(diff), quote.currency)}</span>}
                  </td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(l.total_cost, quote.currency)}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{Number(l.discount) ? `−${fmtMoney(l.discount, quote.currency)}` : "—"}</td>
                  <td className="px-3 py-2.5 text-right tabular-nums">{fmtMoney(l.tax_amount, quote.currency)}</td>
                  <td className="px-3 py-2.5 text-right font-semibold tabular-nums">{fmtMoney(l.final_cost, quote.currency)}</td>
                  <td className="px-3 py-2.5 text-xs">{fmtDate(l.est_completion)}</td>
                  <td className="px-3 py-2.5 text-xs text-muted-foreground">{l.remarks}</td>
                  <td className="px-3 py-2.5">
                    {deciding ? (
                      <div className="inline-flex rounded-lg border p-0.5 no-underline">
                        {(["approved", "rejected"] as const).map((d) => (
                          <button key={d} onClick={() => setDecisions((s) => ({ ...s, [l.id]: d }))}
                            className={cn("rounded-md px-2 py-1 text-[11px] font-medium", decisions[l.id] === d ? (d === "approved" ? "bg-success text-white" : "bg-urgent text-white") : "text-muted-foreground")}>
                            {d === "approved" ? "Approve" : "Reject"}
                          </button>
                        ))}
                      </div>
                    ) : <span className="text-xs capitalize">{l.decision}</span>}
                  </td>
                </tr>
              );
            })}
            {quote.charges.map((c) => (
              <tr key={c.id} className="bg-muted/30">
                <td className="px-4 py-2" />
                <td className="px-3 py-2 text-sm" colSpan={4}>{CHARGE_TYPE[c.charge_type]}{c.description ? ` — ${c.description}` : ""}</td>
                <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(c.amount, quote.currency)}</td><td />
                <td className="px-3 py-2 text-right tabular-nums">{fmtMoney(c.tax_amount, quote.currency)}</td>
                <td className="px-3 py-2 text-right font-semibold tabular-nums">{fmtMoney(c.final_amount, quote.currency)}</td><td colSpan={3} />
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="grid gap-6 border-t p-5 lg:grid-cols-[1fr_340px]">
        <div className="text-sm text-muted-foreground">
          {quote.notes && <p className="whitespace-pre-wrap"><b className="text-foreground">Notes:</b> {quote.notes}</p>}
          {["approved", "partially_approved"].includes(quote.status) && <p className="mt-2 flex items-center gap-1.5 text-success"><CheckCircle2 className="h-4 w-4" />Prices are locked. Any change creates a new version that needs approval.</p>}
        </div>
        <Totals currency={quote.currency} sub={Number(quote.items_subtotal)} disc={Number(quote.discount_total)} chg={Number(quote.charges_subtotal)}
          tax={Number(quote.items_tax_total) + Number(quote.charges_tax_total)} grand={Number(quote.grand_total)}
          approved={["approved", "partially_approved", "superseded"].includes(quote.status) ? Number(quote.approved_total) : deciding && nRejected ? approvedPreview : null}>
          {deciding && (
            <div className="mt-4 space-y-2">
              <Button variant="success" className="w-full" onClick={() => setDialog("approve")}><CheckCircle2 className="h-4 w-4" />{nRejected ? `Approve ${quote.lines.length - nRejected} of ${quote.lines.length} items` : "Approve quotation"}</Button>
              <Button variant="outline" className="w-full" onClick={() => setDialog("request_revision")}><RotateCcw className="h-4 w-4" />Request revised quotation</Button>
              <Button variant="ghost" className="w-full text-urgent" onClick={() => setDialog("reject")}><XCircle className="h-4 w-4" />Reject</Button>
            </div>
          )}
        </Totals>
      </div>
      <ConfirmDialog open={dialog === "approve"} onClose={() => setDialog(null)} tone="success" confirmLabel="Approve & lock prices" reason="optional" reasonLabel="Note (optional)"
        title={nRejected ? "Approve selected items?" : "Approve this quotation?"}
        body={<>Approved cost: <b>{fmtMoney(nRejected ? approvedPreview : quote.grand_total, quote.currency)}</b>. {nRejected ? `${nRejected} rejected item(s) will be cancelled. ` : ""}Prices will be locked and the job moves to Ready for Production / Ready for Branding.</>}
        onConfirm={(n) => decide("approve", n)} />
      <ConfirmDialog open={dialog === "request_revision"} onClose={() => setDialog(null)} title="Request a revised quotation" reason="required" reasonLabel="What needs to change?" confirmLabel="Send to Giraffe" onConfirm={(n) => decide("request_revision", n)} />
      <ConfirmDialog open={dialog === "reject"} onClose={() => setDialog(null)} title="Reject this quotation?" tone="danger" reason="required" confirmLabel="Reject" onConfirm={(n) => decide("reject", n)} />
    </Card>
  );
}
