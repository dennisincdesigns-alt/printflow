"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Bell, CheckCheck, Trash2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { fmtDateTime, timeAgo } from "@/lib/format";
import type { Notification } from "@/lib/types";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, PageHeader, Segmented, Skeleton } from "@/components/ui/primitives";
import { useApp } from "@/components/shell/app-context";

const GROUPS: Record<string, string[]> = {
  requests: ["new_request", "acknowledged", "priority_changed", "deadline_changed", "assigned", "hold", "cancelled", "completed", "deadline_soon", "overdue"],
  quotes: ["quotation_submitted", "quotation_approved", "quotation_partially_approved", "quotation_rejected", "quotation_revision_requested"],
  branding: ["branding_update", "branding_completed", "branding_signed_off", "branding_rework"],
  production: ["production_update", "production_challenge", "ready_for_dispatch", "delivery_dispatched", "delivery_received"],
  comments: ["comment", "mention"],
  inventory: ["stock_received", "low_stock"],
  finance: ["new_invoice", "invoice_review", "invoice_accepted", "invoice_rejected", "invoice_dispute", "payment_recorded", "payment_overdue"],
};

export default function NotificationsPage() {
  const { me } = useApp();
  const [filter, setFilter] = useState<"all" | "unread" | keyof typeof GROUPS>("all");
  const { data, loading, reload } = useQuery(async () => {
    const { data } = await supabaseBrowser().from("notifications").select("*").eq("user_id", me.id).order("created_at", { ascending: false }).limit(500);
    return (data ?? []) as Notification[];
  }, [me.id]);
  useRealtime("notif-page", [{ table: "notifications", filter: `user_id=eq.${me.id}` }], () => reload());
  const rows = useMemo(() => (data ?? []).filter((n) => filter === "all" || (filter === "unread" ? !n.read_at : GROUPS[filter]!.includes(n.type))), [data, filter]);
  const markAll = async () => { await supabaseBrowser().rpc("mark_notifications_read", { p_ids: null }); reload(); };
  const clearRead = async () => { await supabaseBrowser().from("notifications").delete().eq("user_id", me.id).not("read_at", "is", null); reload(); };
  const open = async (n: Notification) => { if (!n.read_at) await supabaseBrowser().rpc("mark_notifications_read", { p_ids: [n.id] }); };

  return (
    <div>
      <PageHeader title="Notifications" subtitle="Every notification links straight to the relevant request"
        actions={<><Button variant="outline" size="sm" onClick={clearRead}><Trash2 className="h-3.5 w-3.5" />Clear read</Button><Button size="sm" onClick={markAll}><CheckCheck className="h-3.5 w-3.5" />Mark all read</Button></>} />
      <Segmented className="mb-4" value={filter} onChange={setFilter} options={[
        { value: "all", label: "All" }, { value: "unread", label: `Unread (${(data ?? []).filter((n) => !n.read_at).length})` }, { value: "requests", label: "Requests" },
        { value: "quotes", label: "Quotations" }, { value: "branding", label: "Branding" }, { value: "production", label: "Production" }, { value: "comments", label: "Comments" }, { value: "inventory", label: "Inventory" }, { value: "finance", label: "Finance" },
      ]} />
      {loading ? <Skeleton className="h-96" /> : rows.length === 0 ? <Card><EmptyState icon={Bell} title="Nothing here" body="You're all caught up." /></Card> : (
        <Card className="divide-y">
          {rows.map((n) => (
            <Link key={n.id} href={n.link ?? "#"} onClick={() => open(n)} className={cn("flex gap-4 px-5 py-4 hover:bg-muted/40", !n.read_at && "bg-electric/[0.04]")}>
              <span className={cn("mt-2 h-2 w-2 shrink-0 rounded-full", n.read_at ? "bg-border" : "bg-electric")} />
              <div className="min-w-0 flex-1">
                <p className={cn("text-sm", !n.read_at && "font-semibold")}>{n.title}</p>
                {n.body && <p className="mt-0.5 truncate text-sm text-muted-foreground">{n.body}</p>}
              </div>
              <span className="shrink-0 text-xs text-muted-foreground" title={fmtDateTime(n.created_at)}>{timeAgo(n.created_at)}</span>
            </Link>
          ))}
        </Card>
      )}
    </div>
  );
}
