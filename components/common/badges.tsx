import { Badge } from "@/components/ui/primitives";
import { PRIORITY, QUOTE_STATUS, STATUS, PROOF_STATUS, PAYMENT_STATUS_TONE } from "@/lib/constants";
import type { Priority, ProofStatus, QuotationStatus, RequestStatus } from "@/lib/types";
import { cn } from "@/lib/utils";

export function StatusBadge({ status, className }: { status: RequestStatus; className?: string }) {
  const s = STATUS[status];
  return <Badge tone={s.tone} className={className}>{s.label}</Badge>;
}

export function PriorityBadge({ priority, className }: { priority: Priority; className?: string }) {
  const p = PRIORITY[priority];
  return (
    <span title={p.hint} className={cn("inline-flex items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium ring-1 ring-inset", p.chip, className)}>
      <span className={cn("h-1.5 w-1.5 rounded-full", p.dot, priority === "urgent" && "animate-pulse")} />
      {p.label}
    </span>
  );
}

export function QuoteBadge({ status }: { status: QuotationStatus }) {
  const s = QUOTE_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function ProofBadge({ status }: { status: ProofStatus }) {
  const s = PROOF_STATUS[status];
  return <Badge tone={s.tone}>{s.label}</Badge>;
}

export function PaymentBadge({ status }: { status: string }) {
  return <Badge tone={PAYMENT_STATUS_TONE[status] ?? "slate"}>{status}</Badge>;
}

export function BrandDot({ color, name, className }: { color?: string | null; name?: string | null; className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-1.5 text-xs", className)}>
      <span className="h-2.5 w-2.5 shrink-0 rounded-full ring-2 ring-white dark:ring-card" style={{ background: color ?? "#94a3b8" }} />
      <span className="truncate">{name ?? "No brand"}</span>
    </span>
  );
}

export function DeadlineChip({ date, days, overdue, done }: { date: string | null; days: number | null; overdue?: boolean; done?: boolean }) {
  if (!date) return <span className="text-xs text-muted-foreground">No deadline</span>;
  if (done) return <span className="text-xs text-muted-foreground">{new Date(date + "T12:00:00").toLocaleDateString("en-GB", { day: "2-digit", month: "short" })}</span>;
  const tone = overdue ? "text-urgent" : days !== null && days <= 2 ? "text-warning" : "text-muted-foreground";
  const label = overdue ? `${Math.abs(days ?? 0)}d overdue` : days === 0 ? "Due today" : days === 1 ? "Due tomorrow" : `${days}d left`;
  return <span className={cn("text-xs font-medium tabular-nums", tone)}>{label}</span>;
}
