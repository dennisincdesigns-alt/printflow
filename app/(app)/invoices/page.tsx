"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { Ban, Download, FileText, Paperclip, Plus, Wallet } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { fmtDate, fmtMoney } from "@/lib/format";
import { downloadXlsx } from "@/lib/export";
import type { Attachment, InvoiceStatus, Payment } from "@/lib/types";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Badge, Card, EmptyState, Input, PageHeader, Select, Skeleton } from "@/components/ui/primitives";
import { Tabs } from "@/components/ui/tabs";
import { InvoiceTable } from "@/components/finance/invoice-table";
import { InvoiceDialog, PaymentDialog } from "@/components/finance/finance-dialogs";
import { openFile } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";

const STATUSES = ["Unpaid", "Partially Paid", "Fully Paid", "Overdue", "Disputed", "Rejected", "Void"];

function InvoicesInner() {
  const { me, people } = useApp();
  const params = useSearchParams();
  const highlight = params.get("invoice");
  const [tab, setTab] = useState<"invoices" | "payments">("invoices");
  const [status, setStatus] = useState("");
  const [currency, setCurrency] = useState("");
  const [search, setSearch] = useState("");
  const [uploading, setUploading] = useState(false);
  const [payFor, setPayFor] = useState<string | null | undefined>(undefined);
  const [voiding, setVoiding] = useState<Payment | null>(null);

  const { data, loading, reload } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [inv, pays, files] = await Promise.all([
      sb.from("v_invoice_status").select("*").order("invoice_date", { ascending: false }),
      sb.from("payments").select("*, payment_allocations(id, invoice_id, amount)").order("payment_date", { ascending: false }),
      sb.from("attachments").select("*").or("kind.eq.invoice,kind.eq.payment_proof"),
    ]);
    if (inv.error) throw inv.error;
    return { invoices: (inv.data ?? []) as InvoiceStatus[], payments: (pays.data ?? []) as Payment[], files: (files.data ?? []) as Attachment[] };
  }, []);
  useRealtime("invoices", [{ table: "invoices" }], () => reload());
  useEffect(() => { if (highlight && data) document.getElementById(`inv-${highlight}`)?.scrollIntoView({ block: "center" }); }, [highlight, data]);

  const invoices = useMemo(() => (data?.invoices ?? []).filter((i) =>
    (!status || i.payment_status === status || (status === "Rejected" && i.review_status === "rejected")) && (!currency || i.currency === currency) &&
    (!search || `${i.invoice_number} ${i.request_number} ${i.request_title} ${i.po_number ?? ""}`.toLowerCase().includes(search.toLowerCase()))), [data, status, currency, search]);
  const invById = Object.fromEntries((data?.invoices ?? []).map((i) => [i.id, i]));
  const totals = useMemo(() => {
    const t: Record<string, { amount: number; paid: number; outstanding: number; overdue: number }> = {};
    (data?.invoices ?? []).filter((i) => !i.is_void && i.review_status !== "rejected").forEach((i) => {
      const x = (t[i.currency] ||= { amount: 0, paid: 0, outstanding: 0, overdue: 0 });
      x.amount += Number(i.amount); x.paid += Number(i.paid); x.outstanding += Number(i.outstanding);
      if (i.payment_status === "Overdue") x.overdue += Number(i.outstanding);
    });
    return t;
  }, [data]);

  if (!can.viewFinance(me.role)) return <Card><EmptyState title="Financial information is restricted" /></Card>;

  const exportXlsx = () => downloadXlsx(`PrintFlow-Invoices-Payments-${new Date().toISOString().slice(0, 10)}.xlsx`, [
    { name: "Invoices", title: "Invoices", currencyKey: "currency", totals: ["amount", "paid", "outstanding"],
      columns: [{ header: "Invoice Number", key: "invoice_number", width: 18 }, { header: "Invoice Date", key: "invoice_date", type: "date" }, { header: "Request", key: "request_number", width: 14 },
        { header: "Request Title", key: "request_title", width: 30 }, { header: "PO Number", key: "po_number" }, { header: "Currency", key: "currency" }, { header: "Amount", key: "amount", type: "money", width: 15 },
        { header: "Paid", key: "paid", type: "money", width: 15 }, { header: "Outstanding", key: "outstanding", type: "money", width: 15 }, { header: "Due Date", key: "due_date", type: "date" },
        { header: "Payment Status", key: "payment_status", width: 16 }, { header: "Terms", key: "payment_terms" }],
      rows: invoices as unknown as Record<string, string | number | null>[] },
    { name: "Payments", title: "Payment history", currencyKey: "currency", totals: ["amount"],
      columns: [{ header: "Date", key: "payment_date", type: "date" }, { header: "Reference", key: "reference", width: 18 }, { header: "Method", key: "method" }, { header: "Currency", key: "currency" },
        { header: "Amount", key: "amount", type: "money", width: 15 }, { header: "Allocated To", key: "alloc", width: 40 }, { header: "Recorded By", key: "by", width: 20 }, { header: "Void", key: "void" }],
      rows: (data?.payments ?? []).filter((p) => !p.is_void).map((p) => ({ payment_date: p.payment_date, reference: p.reference, method: p.method, currency: p.currency, amount: p.amount, alloc: (p.payment_allocations ?? []).map((a) => `${invById[a.invoice_id]?.invoice_number ?? ""} (${a.amount})`).join(", "), by: people[p.recorded_by]?.full_name ?? "", void: p.is_void ? "Yes" : "" })) },
  ]);

  return (
    <div>
      <PageHeader title="Invoices & Payments" subtitle="Giraffe invoices against approved quotations; Probottlers records payments and allocations"
        actions={<>
          <Button variant="outline" size="sm" onClick={exportXlsx}><Download className="h-3.5 w-3.5" />Excel</Button>
          {can.uploadInvoice(me.role) && <Button size="sm" onClick={() => setUploading(true)}><Plus className="h-4 w-4" />Upload invoice</Button>}
          {can.recordPayment(me.role) && <Button size="sm" variant="success" onClick={() => setPayFor(null)}><Wallet className="h-4 w-4" />Record payment</Button>}
        </>} />
      <div className="mb-6 grid gap-4 md:grid-cols-2 xl:grid-cols-4">
        {Object.entries(totals).map(([cur, t]) => (
          <Card key={cur} className="p-4 md:col-span-2">
            <p className="text-xs font-semibold text-muted-foreground">{cur} invoices</p>
            <div className="mt-2 grid grid-cols-4 gap-3 text-sm">
              <div><p className="text-[11px] text-muted-foreground">Invoiced</p><p className="font-semibold tabular-nums">{fmtMoney(t.amount, cur)}</p></div>
              <div><p className="text-[11px] text-muted-foreground">Paid</p><p className="font-semibold tabular-nums text-success">{fmtMoney(t.paid, cur)}</p></div>
              <div><p className="text-[11px] text-muted-foreground">Outstanding</p><p className="font-semibold tabular-nums">{fmtMoney(t.outstanding, cur)}</p></div>
              <div><p className="text-[11px] text-muted-foreground">Overdue</p><p className="font-semibold tabular-nums text-urgent">{fmtMoney(t.overdue, cur)}</p></div>
            </div>
          </Card>
        ))}
      </div>
      <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[{ value: "invoices", label: "Invoices", count: data?.invoices.length }, { value: "payments", label: "Payment history", count: data?.payments.length }]} />
      {loading ? <Skeleton className="h-80" /> : tab === "invoices" ? (
        <>
          <div className="mb-3 flex flex-wrap gap-2">
            <Input className="max-w-xs" placeholder="Search invoice, request, PO…" value={search} onChange={(e) => setSearch(e.target.value)} />
            <Select className="w-44" value={status} onChange={(e) => setStatus(e.target.value)}><option value="">All statuses</option>{STATUSES.map((s) => <option key={s}>{s}</option>)}</Select>
            <Select className="w-32" value={currency} onChange={(e) => setCurrency(e.target.value)}><option value="">All currencies</option>{Object.keys(totals).map((c) => <option key={c}>{c}</option>)}</Select>
          </div>
          <Card className="overflow-hidden">
            {invoices.length ? <InvoiceTable invoices={invoices} files={data?.files ?? []} reload={reload} onPay={(id) => setPayFor(id)} highlight={highlight} />
              : <EmptyState icon={FileText} title="No invoices" body="Giraffe uploads invoices against approved printing requests." />}
          </Card>
        </>
      ) : (
        <Card className="overflow-x-auto scrollbar-thin">
          {(data?.payments ?? []).length === 0 ? <EmptyState icon={Wallet} title="No payments recorded" /> : (
            <table className="w-full min-w-[860px] text-sm">
              <thead><tr className="table-head"><th className="px-4 py-2.5">Date</th><th className="px-3 py-2.5">Reference</th><th className="px-3 py-2.5">Method</th><th className="px-3 py-2.5 text-right">Amount</th><th className="px-3 py-2.5">Allocated to</th><th className="px-3 py-2.5">Recorded by</th><th className="px-3 py-2.5" /></tr></thead>
              <tbody className="divide-y">
                {data!.payments.map((p) => {
                  const proofs = (data?.files ?? []).filter((f) => f.payment_id === p.id);
                  return (
                    <tr key={p.id} className={p.is_void ? "opacity-50" : ""}>
                      <td className="px-4 py-3">{fmtDate(p.payment_date)}</td>
                      <td className="px-3 py-3">{p.reference ?? "—"}{p.is_void && <Badge tone="slate" className="ml-2">Void</Badge>}{p.void_reason && <p className="text-[11px] text-muted-foreground">{p.void_reason}</p>}</td>
                      <td className="px-3 py-3 text-xs">{p.method}</td>
                      <td className="px-3 py-3 text-right font-semibold tabular-nums">{fmtMoney(p.amount, p.currency)}</td>
                      <td className="px-3 py-3 text-xs">{(p.payment_allocations ?? []).map((a) => <div key={a.id}>{invById[a.invoice_id]?.invoice_number} · {fmtMoney(a.amount, p.currency)}</div>)}</td>
                      <td className="px-3 py-3 text-xs">{people[p.recorded_by]?.full_name}</td>
                      <td className="px-3 py-3 text-right">
                        {proofs.map((a) => <button key={a.id} title={a.file_name} onClick={() => openFile(a.storage_path, a.file_name)} className="rounded p-1.5 text-muted-foreground hover:bg-muted"><Paperclip className="h-4 w-4" /></button>)}
                        {me.role === "pb_admin" && !p.is_void && <button onClick={() => setVoiding(p)} title="Void payment" className="rounded p-1.5 text-muted-foreground hover:text-urgent"><Ban className="h-4 w-4" /></button>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </Card>
      )}
      {uploading && <InvoiceDialog onClose={() => setUploading(false)} onDone={() => { setUploading(false); reload(); }} />}
      {payFor !== undefined && <PaymentDialog invoices={data?.invoices ?? []} preselect={payFor ?? undefined} onClose={() => setPayFor(undefined)} onDone={() => { setPayFor(undefined); reload(); }} />}
      <ConfirmDialog open={!!voiding} onClose={() => setVoiding(null)} tone="danger" title="Void this payment?" reason="required" confirmLabel="Void payment"
        body="Its allocations stop counting and the invoices' outstanding balances increase again."
        onConfirm={async (reason) => {
          const { error } = await supabaseBrowser().rpc("void_payment", { p_payment: voiding!.id, p_reason: reason });
          if (error) return toast.error(errorMessage(error));
          toast.success("Payment voided"); setVoiding(null); reload();
        }} />
    </div>
  );
}

export default function Page() { return <Suspense><InvoicesInner /></Suspense>; }
