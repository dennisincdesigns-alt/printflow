"use client";
import { useState } from "react";
import Link from "next/link";
import { AlertTriangle, Ban, CheckCircle2, MoreHorizontal, Paperclip, ShieldAlert, Wallet, XCircle } from "lucide-react";
import { can } from "@/lib/permissions";
import { fmtDate, fmtMoney } from "@/lib/format";
import type { Attachment, InvoiceStatus } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/dialog";
import { Dropdown, MenuItem } from "@/components/ui/dropdown";
import { Badge } from "@/components/ui/primitives";
import { PaymentBadge } from "@/components/common/badges";
import { openFile } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";
import { useInvoiceActions } from "./finance-dialogs";

export function InvoiceTable({ invoices, files, reload, onPay, highlight, showRequest = true }: {
  invoices: InvoiceStatus[]; files: Attachment[]; reload: () => void; onPay?: (id: string) => void; highlight?: string | null; showRequest?: boolean;
}) {
  const { me } = useApp();
  const act = useInvoiceActions(reload);
  const [dialog, setDialog] = useState<null | { kind: "reject" | "dispute" | "void"; inv: InvoiceStatus }>(null);
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-[1000px] text-sm">
        <thead><tr className="table-head">
          <th className="px-4 py-2.5">Invoice</th>{showRequest && <th className="px-3 py-2.5">Request</th>}<th className="px-3 py-2.5">PO</th>
          <th className="px-3 py-2.5">Date · Due</th><th className="px-3 py-2.5 text-right">Amount</th><th className="px-3 py-2.5 text-right">Paid</th>
          <th className="px-3 py-2.5 text-right">Outstanding</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5" />
        </tr></thead>
        <tbody className="divide-y">
          {invoices.map((i) => {
            const att = files.filter((f) => f.invoice_id === i.id);
            return (
              <tr key={i.id} id={`inv-${i.id}`} className={cn(i.is_void && "opacity-50", highlight === i.id && "bg-electric/5")}>
                <td className="px-4 py-3">
                  <p className="font-medium">{i.invoice_number}</p>
                  <p className="text-[11px] text-muted-foreground">{i.quote_number ?? ""}{i.payment_terms ? ` · ${i.payment_terms}` : ""}</p>
                </td>
                {showRequest && <td className="px-3 py-3"><Link href={`/requests/${i.request_id}?tab=invoices`} className="hover:text-electric"><p className="text-xs text-muted-foreground">{i.request_number}</p><p className="max-w-[220px] truncate">{i.request_title}</p></Link></td>}
                <td className="px-3 py-3 text-xs">{i.po_number ?? "—"}</td>
                <td className="px-3 py-3 text-xs">{fmtDate(i.invoice_date)}<br /><span className={cn(i.payment_status === "Overdue" && "font-medium text-urgent")}>{i.due_date ? `due ${fmtDate(i.due_date)}` : ""}</span></td>
                <td className="px-3 py-3 text-right tabular-nums">{fmtMoney(i.amount, i.currency)}</td>
                <td className="px-3 py-3 text-right tabular-nums text-success">{fmtMoney(i.paid, i.currency)}</td>
                <td className="px-3 py-3 text-right font-semibold tabular-nums">{fmtMoney(i.outstanding, i.currency)}</td>
                <td className="px-3 py-3">
                  <div className="flex flex-col items-start gap-1">
                    <PaymentBadge status={i.payment_status} />
                    {i.review_status === "pending_review" && <Badge tone="amber"><ShieldAlert className="h-3 w-3" />Exceeds approval — review</Badge>}
                    {i.is_disputed && i.dispute_reason && <span className="max-w-[180px] truncate text-[11px] text-muted-foreground" title={i.dispute_reason}>{i.dispute_reason}</span>}
                  </div>
                </td>
                <td className="px-3 py-3 text-right">
                  <div className="flex items-center justify-end gap-1">
                    {att.map((a) => <button key={a.id} title={a.file_name} onClick={() => openFile(a.storage_path, a.file_name)} className="rounded p-1.5 text-muted-foreground hover:bg-muted"><Paperclip className="h-4 w-4" /></button>)}
                    {onPay && can.recordPayment(me.role) && i.review_status === "accepted" && !i.is_void && Number(i.outstanding) > 0 && (
                      <Button size="sm" variant="outline" onClick={() => onPay(i.id)}><Wallet className="h-3.5 w-3.5" />Pay</Button>
                    )}
                    <Dropdown trigger={() => <button className="rounded p-1.5 text-muted-foreground hover:bg-muted" aria-label="Invoice actions"><MoreHorizontal className="h-4 w-4" /></button>}>
                      {(close) => (
                        <>
                          {can.reviewInvoice(me.role) && i.review_status === "pending_review" && <>
                            <MenuItem icon={CheckCircle2} onClick={() => { close(); act.review(i.id, "accepted"); }}>Accept despite exceeding approval</MenuItem>
                            <MenuItem icon={XCircle} danger onClick={() => { close(); setDialog({ kind: "reject", inv: i }); }}>Reject invoice</MenuItem>
                          </>}
                          {(me.role === "pb_admin" || me.role === "pb_finance") && !i.is_void && (i.is_disputed
                            ? <MenuItem icon={CheckCircle2} onClick={() => { close(); act.dispute(i.id, false); }}>Resolve dispute</MenuItem>
                            : <MenuItem icon={AlertTriangle} onClick={() => { close(); setDialog({ kind: "dispute", inv: i }); }}>Dispute invoice</MenuItem>)}
                          {me.role === "gf_admin" && !i.is_void && Number(i.paid) === 0 && <MenuItem icon={Ban} danger onClick={() => { close(); setDialog({ kind: "void", inv: i }); }}>Void invoice</MenuItem>}
                          {i.review_note && <p className="px-2.5 py-1.5 text-[11px] text-muted-foreground">Review: {i.review_note}</p>}
                        </>
                      )}
                    </Dropdown>
                  </div>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <ConfirmDialog open={dialog?.kind === "reject"} onClose={() => setDialog(null)} tone="danger" title={`Reject ${dialog?.inv.invoice_number}?`} reason="required" confirmLabel="Reject"
        onConfirm={async (n) => { await act.review(dialog!.inv.id, "rejected", n); setDialog(null); }} />
      <ConfirmDialog open={dialog?.kind === "dispute"} onClose={() => setDialog(null)} title={`Dispute ${dialog?.inv.invoice_number}`} reason="required" reasonLabel="Reason for dispute" confirmLabel="Dispute"
        onConfirm={async (n) => { await act.dispute(dialog!.inv.id, true, n); setDialog(null); }} />
      <ConfirmDialog open={dialog?.kind === "void"} onClose={() => setDialog(null)} tone="danger" title={`Void ${dialog?.inv.invoice_number}?`} reason="required" confirmLabel="Void invoice"
        body="A voided invoice no longer counts towards invoiced totals. Upload a corrected invoice afterwards." onConfirm={async (n) => { await act.voidInvoice(dialog!.inv.id, n); setDialog(null); }} />
    </div>
  );
}
