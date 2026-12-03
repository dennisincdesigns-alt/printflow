"use client";
import { motion } from "framer-motion";
import { Check, PauseCircle, XCircle } from "lucide-react";
import { STATUS, STATUS_ORDER, timelineFor } from "@/lib/constants";
import type { ActivityLog, RequestStatus } from "@/lib/types";
import { fmtDateTime } from "@/lib/format";
import { cn } from "@/lib/utils";

const SHORT: Partial<Record<RequestStatus, string>> = {
  request_submitted: "Submitted", awaiting_quotation: "Quoting", quotation_submitted: "Quote sent", awaiting_cost_approval: "Cost approval",
  quotation_approved: "Approved", ready_for_production: "Ready to print", printing_in_progress: "Printing",
  ready_for_branding: "Ready for branding", branding_in_progress: "Branding", branding_completed: "Sign-off",
  finishing: "Finishing", quality_control: "QC", ready_for_dispatch: "Dispatch", partially_delivered: "Part delivered",
  delivered: "Delivered", completed: "Completed",
};

export function ProductionTimeline({ status, holdFrom, activity, hasPrint = true, hasBranding = false }: {
  status: RequestStatus; holdFrom?: RequestStatus | null; activity: ActivityLog[]; hasPrint?: boolean; hasBranding?: boolean;
}) {
  const effective = status === "on_hold" ? holdFrom ?? "request_submitted" : status;
  const TIMELINE = timelineFor(hasPrint, hasBranding);
  // place the current status on this request's own steps (last step at or before it)
  const rank = STATUS_ORDER.indexOf(effective);
  const idx = TIMELINE.reduce((acc, s, i) => (STATUS_ORDER.indexOf(s) <= rank ? i : acc), 0);
  const when = (s: RequestStatus) => activity.filter((a) => a.entity === "request" && a.action === "status_changed" && a.to_status === s).at(-1)?.created_at;

  if (status === "draft") return <div className="rounded-xl border border-dashed px-4 py-3 text-sm text-muted-foreground">Draft — not yet submitted to Giraffe.</div>;
  if (status === "cancelled") return <div className="flex items-center gap-2 rounded-xl bg-red-50 px-4 py-3 text-sm text-red-700 dark:bg-red-500/10 dark:text-red-300"><XCircle className="h-4 w-4" />This request was cancelled.</div>;

  return (
    <div className="relative">
      {status === "on_hold" && <div className="mb-3 flex items-center gap-2 rounded-xl bg-amber-50 px-4 py-2 text-sm text-amber-700 dark:bg-amber-500/10 dark:text-amber-300"><PauseCircle className="h-4 w-4" />On hold — paused at “{STATUS[effective].label}”.</div>}
      <div className="overflow-x-auto pb-1 scrollbar-thin">
        <ol className={cn("flex items-start", TIMELINE.length > 10 ? "min-w-[900px]" : "min-w-[640px]")}>
          {TIMELINE.map((s, i) => {
            const done = i < idx || (status === "completed" && i === idx);
            const current = i === idx && status !== "completed";
            const t = when(s);
            return (
              <li key={s} className="relative flex flex-1 flex-col items-center text-center">
                {i > 0 && (
                  <div className="absolute right-1/2 top-3.5 h-0.5 w-full bg-border">
                    <motion.div className="h-full bg-gradient-to-r from-electric to-violet" initial={{ width: 0 }} animate={{ width: i <= idx ? "100%" : 0 }} transition={{ delay: i * 0.04, duration: 0.3 }} />
                  </div>
                )}
                <motion.span initial={{ scale: 0.6, opacity: 0 }} animate={{ scale: 1, opacity: 1 }} transition={{ delay: i * 0.04 }}
                  className={cn("relative z-10 flex h-7 w-7 items-center justify-center rounded-full border-2 text-[10px] font-semibold",
                    done ? "border-transparent bg-gradient-to-br from-electric to-violet text-white"
                      : current ? "border-electric bg-card text-electric shadow-glow" : "border-border bg-card text-muted-foreground")}>
                  {done ? <Check className="h-3.5 w-3.5" /> : i + 1}
                  {current && <span className="absolute inset-0 animate-ping rounded-full border-2 border-electric opacity-30" />}
                </motion.span>
                <span className={cn("mt-1.5 px-1 text-[10px] font-medium leading-tight", current ? "text-electric" : done ? "text-foreground" : "text-muted-foreground")}>{SHORT[s]}</span>
                {t && <span className="text-[9px] text-muted-foreground">{fmtDateTime(t).replace(/,? \d{4}/, "")}</span>}
              </li>
            );
          })}
        </ol>
      </div>
    </div>
  );
}
