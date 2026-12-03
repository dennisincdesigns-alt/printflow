"use client";
import { useState } from "react";
import Link from "next/link";
import { motion } from "framer-motion";
import { MessageSquare, Package } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { KANBAN_COLUMNS, STATUS } from "@/lib/constants";
import { fmtMoney, fmtNum } from "@/lib/format";
import { can } from "@/lib/permissions";
import type { RequestOverview, RequestStatus } from "@/lib/types";
import { cn, errorMessage } from "@/lib/utils";
import { Avatar, Progress } from "@/components/ui/primitives";
import { DeadlineChip, PriorityBadge } from "@/components/common/badges";
import { useApp } from "@/components/shell/app-context";

export function KanbanBoard({ rows, onChanged }: { rows: RequestOverview[]; onChanged: () => void }) {
  const { me, logoUrls } = useApp();
  const [dragging, setDragging] = useState<RequestOverview | null>(null);
  const [over, setOver] = useState<string | null>(null);
  const [optimistic, setOptimistic] = useState<Record<string, RequestStatus>>({});

  const statusOf = (r: RequestOverview) => optimistic[r.id] ?? r.status;

  async function drop(colKey: string) {
    const col = KANBAN_COLUMNS.find((c) => c.key === colKey)!;
    const r = dragging;
    setOver(null); setDragging(null);
    if (!r || col.statuses.includes(statusOf(r))) return;
    if (!col.dropTarget) {
      toast.info(`“${col.label}” is reached through the request workflow`, { description: "Open the request to approve the quotation, record deliveries, confirm receipt or sign off branding." });
      return;
    }
    if (col.dropTarget === "awaiting_quotation" ? me.role !== "gf_admin" : !can.recordProduction(me.role)) {
      toast.error("Only Giraffe can move jobs into this stage");
      return;
    }
    setOptimistic((o) => ({ ...o, [r.id]: col.dropTarget! }));
    const { error } = await supabaseBrowser().rpc("move_request_stage", { p_request: r.id, p_target: col.dropTarget });
    setOptimistic((o) => { const n = { ...o }; delete n[r.id]; return n; });
    if (error) return toast.error(errorMessage(error));
    toast.success(`${r.request_number} moved to ${STATUS[col.dropTarget].label}`);
    onChanged();
  }

  return (
    <div className="flex gap-4 overflow-x-auto pb-4 scrollbar-thin">
      {KANBAN_COLUMNS.map((col) => {
        const items = rows.filter((r) => col.statuses.includes(statusOf(r)));
        return (
          <div key={col.key}
            onDragOver={(e) => { e.preventDefault(); setOver(col.key); }}
            onDragLeave={() => setOver((o) => (o === col.key ? null : o))}
            onDrop={() => drop(col.key)}
            className={cn("flex w-[300px] shrink-0 flex-col rounded-2xl border bg-muted/40 transition", over === col.key && "border-electric bg-electric/5")}>
            <div className="flex items-center justify-between px-3.5 pb-2 pt-3">
              <div className="flex items-center gap-2">
                <span className="h-2 w-2 rounded-full" style={{ background: col.accent }} />
                <p className="text-sm font-semibold">{col.label}</p>
              </div>
              <span className="rounded-full bg-card px-2 py-0.5 text-[11px] font-semibold text-muted-foreground">{items.length}</span>
            </div>
            <div className="flex min-h-[120px] flex-1 flex-col gap-2.5 px-2.5 pb-3">
              {items.map((r) => (
                <motion.div layout key={r.id}>
                <div draggable onDragStart={(e) => { e.dataTransfer.effectAllowed = "move"; e.dataTransfer.setData("text/plain", r.id); setDragging(r); }} onDragEnd={() => setDragging(null)}
                  className={cn("cursor-grab rounded-xl border bg-card p-3 shadow-card transition hover:shadow-lift active:cursor-grabbing", dragging?.id === r.id && "opacity-50", r.is_overdue && "border-red-300 dark:border-red-500/40")}>
                  <Link href={`/requests/${r.id}`} draggable={false}>
                    <div className="flex items-start justify-between gap-2">
                      <div className="flex min-w-0 items-center gap-2">
                        {r.brand_id && logoUrls[r.brand_id]
                          ? <img src={logoUrls[r.brand_id]} alt="" className="h-6 w-6 rounded-md object-contain" />
                          : <span className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[10px] font-bold text-white" style={{ background: r.brand_color ?? "#94a3b8" }}>{(r.brand_name ?? "?").slice(0, 2)}</span>}
                        <span className="truncate text-[11px] font-medium text-muted-foreground">{r.request_number}</span>
                      </div>
                      <PriorityBadge priority={r.priority} />
                    </div>
                    <p className="mt-2 line-clamp-2 text-sm font-medium leading-snug">{r.title}</p>
                    <p className="mt-0.5 text-[11px] text-muted-foreground">{STATUS[statusOf(r)].label}</p>
                    <Progress value={Number(r.production_pct)} className="mt-3" showLabel />
                    <div className="mt-3 flex items-center justify-between text-xs">
                      <DeadlineChip date={r.required_by} days={r.days_to_deadline} overdue={r.is_overdue} done={r.status === "completed"} />
                      <span className="font-medium tabular-nums">{r.approved_total != null ? fmtMoney(r.approved_total, r.approved_currency ?? "USD") : ""}</span>
                    </div>
                    <div className="mt-2.5 flex items-center justify-between border-t pt-2.5 text-[11px] text-muted-foreground">
                      <span className="flex items-center gap-1.5">
                        {r.assignee_name ? <><Avatar name={r.assignee_name} size={18} />{r.assignee_name.split(" ")[0]}</> : "Unassigned"}
                      </span>
                      <span className="flex items-center gap-3">
                        <span className="flex items-center gap-1" title="Outstanding quantity"><Package className="h-3 w-3" />{fmtNum(r.qty_outstanding)}</span>
                        <span className={cn("flex items-center gap-1", r.unread_count && "font-semibold text-electric")}><MessageSquare className="h-3 w-3" />{r.comment_count}</span>
                      </span>
                    </div>
                  </Link>
                </div>
                </motion.div>
              ))}
              {items.length === 0 && <p className="py-6 text-center text-xs text-muted-foreground">{col.dropTarget ? "Drop jobs here" : "Nothing here"}</p>}
            </div>
          </div>
        );
      })}
    </div>
  );
}
