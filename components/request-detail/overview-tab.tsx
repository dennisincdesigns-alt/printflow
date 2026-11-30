"use client";
import { AlertTriangle, CheckCircle2, Clock, FileCheck2, Receipt, Truck } from "lucide-react";
import { fmtDate, fmtMoney, fmtNum } from "@/lib/format";
import { STATUS } from "@/lib/constants";
import { can } from "@/lib/permissions";
import { Card, CardHeader, Progress } from "@/components/ui/primitives";
import { StatusBadge } from "@/components/common/badges";
import { AttachmentList } from "@/components/common/attachments";
import { ActivityFeed } from "@/components/common/activity-feed";
import { useApp } from "@/components/shell/app-context";
import type { RequestData } from "./use-request";

export function OverviewTab({ data, onTab }: { data: RequestData; onTab: (t: string) => void }) {
  const { me } = useApp();
  const r = data.request;
  const pendingQuote = data.quotes.find((q) => q.status === "submitted");
  const pendingProofs = data.proofs.filter((p) => p.status === "pending");
  const awaitingReceipt = data.deliveries.filter((d) => d.status === "dispatched");
  const challenges = data.updates.filter((u) => u.is_challenge).slice(0, 3);
  const approved = data.quotes.find((q) => ["approved", "partially_approved"].includes(q.status));
  const general = data.files.filter((f) => !f.item_id && f.kind === "reference");

  const actions: { icon: React.ElementType; text: string; tab: string; tone: string }[] = [];
  if (pendingQuote && can.viewQuotations(me.role)) actions.push({ icon: Receipt, text: `Quotation v${pendingQuote.version_no} (${fmtMoney(pendingQuote.grand_total, pendingQuote.currency)}) awaits approval`, tab: "quotations", tone: "text-violet" });
  if (pendingProofs.length) actions.push({ icon: FileCheck2, text: `${pendingProofs.length} print proof(s) awaiting review`, tab: "proofs", tone: "text-violet" });
  if (awaitingReceipt.length) actions.push({ icon: Truck, text: `${awaitingReceipt.length} deliver${awaitingReceipt.length > 1 ? "ies" : "y"} awaiting receipt confirmation`, tab: "deliveries", tone: "text-warning" });
  if (["request_submitted", "awaiting_quotation"].includes(r.status)) actions.push({ icon: Clock, text: "Waiting for Giraffe's itemised quotation", tab: "quotations", tone: "text-muted-foreground" });
  challenges.forEach((c) => actions.push({ icon: AlertTriangle, text: `Production challenge: ${c.note ?? ""}`, tab: "items", tone: "text-urgent" }));

  return (
    <div className="space-y-4">
      {actions.length > 0 && (
        <Card className="divide-y">
          {actions.map((a, i) => (
            <button key={i} onClick={() => onTab(a.tab)} className="flex w-full items-center gap-3 px-5 py-3 text-left text-sm hover:bg-muted/50">
              <a.icon className={`h-4 w-4 shrink-0 ${a.tone}`} /><span className="flex-1">{a.text}</span><span className="text-xs text-electric">Open →</span>
            </button>
          ))}
        </Card>
      )}
      {r.status === "completed" && <Card className="flex items-center gap-3 p-4 text-sm text-success"><CheckCircle2 className="h-5 w-5" />Completed {fmtDate(r.completed_at)} — all required items accepted or formally closed.</Card>}

      <Card>
        <CardHeader title="Requested items" subtitle={`${data.items.length} item(s) · ${fmtNum(data.overview.qty_required)} units requested`} />
        <div className="divide-y">
          {data.items.map((i) => {
            const line = approved?.lines.find((l) => l.request_item_id === i.id);
            return (
              <div key={i.id} className="grid items-center gap-3 px-5 py-3 text-sm md:grid-cols-[1fr_140px_180px_120px]">
                <div className="min-w-0">
                  <p className="truncate font-medium">{i.line_no}. {i.name}</p>
                  <p className="text-xs text-muted-foreground">{fmtNum(i.quantity_required)} {i.uom}{i.width && i.height ? ` · ${i.width}×${i.height} ${i.dim_unit}` : ""}</p>
                </div>
                <StatusBadge status={i.status} />
                <Progress value={i.quantity_required ? (i.qty_qc_passed / i.quantity_required) * 100 : 0} showLabel />
                <p className="text-right tabular-nums">{line ? fmtMoney(line.final_cost, approved!.currency) : <span className="text-muted-foreground">{STATUS[i.status].label === "Cancelled" ? "Rejected" : "—"}</span>}</p>
              </div>
            );
          })}
        </div>
      </Card>

      {general.length > 0 && <Card className="p-5"><p className="text-sm font-semibold">General files</p><AttachmentList files={general} /></Card>}

      <Card>
        <CardHeader title="Recent activity" action={<button onClick={() => onTab("activity")} className="text-xs text-electric">View all</button>} />
        <div className="p-5 pl-8"><ActivityFeed logs={data.activity.slice(0, 6)} /></div>
      </Card>
    </div>
  );
}
