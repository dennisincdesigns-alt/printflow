"use client";
import Link from "next/link";
import { MessageSquare, Star } from "lucide-react";
import type { RequestOverview } from "@/lib/types";
import { fmtDate, fmtMoney, fmtNum } from "@/lib/format";
import { Progress } from "@/components/ui/primitives";
import { BrandDot, DeadlineChip, PriorityBadge, StatusBadge } from "@/components/common/badges";
import { cn } from "@/lib/utils";

export function RequestTable({ rows, showMoney = true, compact }: { rows: RequestOverview[]; showMoney?: boolean; compact?: boolean }) {
  return (
    <div className="overflow-x-auto scrollbar-thin">
      <table className="w-full min-w-[980px] text-sm">
        <thead>
          <tr className="table-head">
            <th className="px-4 py-2.5">Request</th>
            <th className="px-3 py-2.5">Brand</th>
            <th className="px-3 py-2.5">Priority</th>
            <th className="px-3 py-2.5">Status</th>
            <th className="px-3 py-2.5">Deadline</th>
            {!compact && <th className="px-3 py-2.5 w-44">Production</th>}
            {!compact && <th className="px-3 py-2.5 text-right">Outstanding</th>}
            {showMoney && <th className="px-3 py-2.5 text-right">Approved cost</th>}
            <th className="px-3 py-2.5"></th>
          </tr>
        </thead>
        <tbody className="divide-y">
          {rows.map((r) => {
            const done = ["completed", "cancelled"].includes(r.status);
            return (
              <tr key={r.id} className={cn("group transition hover:bg-muted/40", r.is_overdue && "bg-red-50/40 dark:bg-red-500/[0.04]")}>
                <td className="px-4 py-3">
                  <Link href={`/requests/${r.id}`} className="block">
                    <p className="flex items-center gap-1.5 text-[11px] font-medium text-muted-foreground">
                      {r.request_number}{r.is_favourite && <Star className="h-3 w-3 fill-amber-400 text-amber-400" />}
                    </p>
                    <p className="max-w-[320px] truncate font-medium group-hover:text-electric">{r.title}</p>
                    <p className="text-xs text-muted-foreground">{r.requester_name} · {fmtDate(r.requested_at)}{r.campaign ? ` · ${r.campaign}` : ""}</p>
                  </Link>
                </td>
                <td className="px-3 py-3"><BrandDot color={r.brand_color} name={r.brand_name} /></td>
                <td className="px-3 py-3"><PriorityBadge priority={r.priority} /></td>
                <td className="px-3 py-3"><StatusBadge status={r.status} /></td>
                <td className="px-3 py-3">
                  <p className="text-xs">{fmtDate(r.required_by)}</p>
                  <DeadlineChip date={r.required_by} days={r.days_to_deadline} overdue={r.is_overdue} done={done} />
                </td>
                {!compact && <td className="px-3 py-3"><Progress value={Number(r.production_pct)} showLabel /></td>}
                {!compact && <td className="px-3 py-3 text-right tabular-nums">{fmtNum(r.qty_outstanding)}</td>}
                {showMoney && (
                  <td className="px-3 py-3 text-right tabular-nums">
                    {r.approved_total != null ? fmtMoney(r.approved_total, r.approved_currency ?? "USD")
                      : r.open_quote_total != null && r.open_quote_status === "submitted" ? <span className="text-xs text-violet">{fmtMoney(r.open_quote_total, r.open_quote_currency ?? "USD")} quoted</span>
                      : <span className="text-muted-foreground">—</span>}
                  </td>
                )}
                <td className="px-3 py-3 text-right">
                  {r.comment_count > 0 && (
                    <span className={cn("inline-flex items-center gap-1 text-xs", r.unread_count ? "font-semibold text-electric" : "text-muted-foreground")}>
                      <MessageSquare className="h-3.5 w-3.5" />{r.comment_count}
                      {r.unread_count > 0 && <span className="h-1.5 w-1.5 rounded-full bg-electric" />}
                    </span>
                  )}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
