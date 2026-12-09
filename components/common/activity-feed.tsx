"use client";
import { Activity, ArrowRight, Lock } from "lucide-react";
import { STATUS, QUOTE_STATUS } from "@/lib/constants";
import { fmtDateTime, fmtMoney, timeAgo } from "@/lib/format";
import type { ActivityLog, QuotationStatus, RequestStatus } from "@/lib/types";
import { Avatar, EmptyState } from "@/components/ui/primitives";
import { useApp } from "@/components/shell/app-context";
import Link from "next/link";

const label = (s?: string | null) => (s ? STATUS[s as RequestStatus]?.label ?? QUOTE_STATUS[s as QuotationStatus]?.label ?? s.replace(/_/g, " ") : "");

export function describe(a: ActivityLog): string {
  const d = a.details as Record<string, string | number | null>;
  switch (a.action) {
    case "status_changed": return "changed the request status";
    case "item_status_changed": return `moved “${d.item}”`;
    case "priority_changed": return "changed the priority";
    case "deadline_changed": return "changed the deadline";
    case "assigned": return "assigned the production team";
    case "put_on_hold": return `put the request on hold${d.reason ? ` — ${d.reason}` : ""}`;
    case "resumed": return "resumed the request";
    case "duplicated": return `created this request from ${d.from}`;
    case "proof_uploaded": return `uploaded proof v${d.version}`;
    case "proof_approved": return `approved proof v${d.version}`;
    case "proof_rejected": return `rejected proof v${d.version}${d.note ? ` — ${d.note}` : ""}`;
    case "proof_changes_requested": return `requested corrections on proof v${d.version}${d.note ? ` — ${d.note}` : ""}`;
    case "production_update": return `updated production on “${d.item}” (QC passed ${d.qc_passed}, rejected ${d.rejected})`;
    case "production_challenge": return `reported a production challenge on “${d.item}”${d.note ? ` — ${d.note}` : ""}`;
    case "delivery_dispatched": return `dispatched delivery ${d.note}`;
    case "delivery_received": return `confirmed receipt of ${d.note}`;
    case "delivery_received_with_issues": return `confirmed receipt of ${d.note} with issues`;
    case "branding_update": return `updated branding on “${d.item}” → ${label(a.to_status)}${d.note ? ` — ${d.note}` : ""}`;
    case "branding_signed_off": return `signed off branding on “${d.item}”${d.note ? ` — ${d.note}` : ""}`;
    case "branding_rework": return `requested rework on “${d.item}” — ${d.note}`;
    case "restock_created": return `created a stock reorder (${d.lines} item(s))`;
    case "balance_closed": return `closed the outstanding balance on “${d.item}” — ${d.reason}`;
    case "invoice_uploaded": return `uploaded invoice ${d.number} (${fmtMoney(d.amount, String(d.currency))})${d.exceeds_approved ? " — exceeds approval" : ""}`;
    case "invoice_accepted": return "accepted an invoice";
    case "invoice_rejected": return `rejected an invoice${d.note ? ` — ${d.note}` : ""}`;
    case "invoice_disputed": return `disputed an invoice — ${d.reason}`;
    case "invoice_dispute_resolved": return "resolved an invoice dispute";
    case "invoice_voided": return `voided an invoice — ${d.reason}`;
    case "payment_recorded": return `recorded a payment of ${fmtMoney(d.amount, String(d.currency))} against ${d.invoice}`;
    case "payment_voided": return `voided a payment — ${d.reason}`;
    case "member_updated": return `updated team member ${d.email}`;
    default:
      if (a.entity === "quotation") return `quotation ${d.quote_number} v${d.version}: ${label(a.to_status)}`;
      return a.action.replace(/_/g, " ");
  }
}

export function ActivityFeed({ logs, showRequest }: { logs: ActivityLog[]; showRequest?: Record<string, { number: string }> }) {
  const { people, avatarUrls } = useApp();
  if (!logs.length) return <EmptyState icon={Activity} title="No activity yet" />;
  return (
    <ol className="relative space-y-4 border-l pl-6">
      {logs.map((a) => {
        const actor = a.actor_id ? people[a.actor_id] : null;
        return (
          <li key={a.id} className="relative">
            <span className="absolute -left-[37px] top-0"><Avatar size={22} name={actor?.full_name ?? "System"} url={a.actor_id ? avatarUrls[a.actor_id] : undefined} company={actor?.company_kind} /></span>
            <p className="text-sm">
              <b>{actor?.full_name ?? "PrintFlow"}</b>
              {actor?.company_kind && <span className="ml-1 text-[11px] text-muted-foreground">({actor.company_kind === "giraffe" ? "Giraffe" : "Probottlers"})</span>}{" "}
              {describe(a)}
              {a.visibility !== "shared" && <Lock className="ml-1 inline h-3 w-3 text-amber-500" />}
            </p>
            {(a.from_status || a.to_status) && ["status_changed", "item_status_changed", "priority_changed", "deadline_changed"].includes(a.action) && (
              <p className="mt-0.5 flex items-center gap-1.5 text-xs text-muted-foreground">{label(a.from_status)}<ArrowRight className="h-3 w-3" /><span className="font-medium text-foreground">{label(a.to_status)}</span></p>
            )}
            <p className="mt-0.5 text-[11px] text-muted-foreground" title={fmtDateTime(a.created_at)}>
              {fmtDateTime(a.created_at)} · {timeAgo(a.created_at)}
              {showRequest && a.request_id && showRequest[a.request_id] && <> · <Link className="text-electric hover:underline" href={`/requests/${a.request_id}`}>{showRequest[a.request_id]!.number}</Link></>}
            </p>
          </li>
        );
      })}
    </ol>
  );
}
