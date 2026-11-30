"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Truck } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { fmtDate, fmtNum, todayHarare } from "@/lib/format";
import type { Delivery } from "@/lib/types";
import { Badge, Card, EmptyState, PageHeader, Segmented, Skeleton } from "@/components/ui/primitives";
import { useApp } from "@/components/shell/app-context";

type Row = Delivery & { printing_requests: { request_number: string; title: string } };

export default function DeliveriesPage() {
  const { people } = useApp();
  const [filter, setFilter] = useState<"dispatched" | "issues" | "all">("dispatched");
  const { data, loading, reload } = useQuery(async () => {
    const { data } = await supabaseBrowser().from("deliveries").select("*, delivery_items(*), printing_requests(request_number, title)").order("dispatch_date", { ascending: false }).limit(500);
    return (data ?? []) as Row[];
  }, []);
  useRealtime("deliveries-list", [{ table: "deliveries" }], () => reload());
  const today = todayHarare();
  const rows = useMemo(() => (data ?? []).filter((d) => filter === "all" || (filter === "dispatched" ? d.status === "dispatched" : d.status === "disputed")), [data, filter]);
  return (
    <div>
      <PageHeader title="Deliveries" subtitle="Dispatches from Giraffe and receipt confirmations from Probottlers"
        actions={<Segmented value={filter} onChange={setFilter} options={[{ value: "dispatched", label: "Awaiting receipt" }, { value: "issues", label: "With issues" }, { value: "all", label: "All" }]} />} />
      {loading ? <Skeleton className="h-80" /> : rows.length === 0 ? <Card><EmptyState icon={Truck} title="No deliveries here" /></Card> : (
        <Card className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[900px] text-sm">
            <thead><tr className="table-head"><th className="px-4 py-2.5">Delivery note</th><th className="px-3 py-2.5">Request</th><th className="px-3 py-2.5">Dispatched</th><th className="px-3 py-2.5">Expected</th><th className="px-3 py-2.5">Delivered</th><th className="px-3 py-2.5 text-right">Units</th><th className="px-3 py-2.5 text-right">Accepted</th><th className="px-3 py-2.5">Status</th></tr></thead>
            <tbody className="divide-y">
              {rows.map((d) => {
                const units = (d.delivery_items ?? []).reduce((a, x) => a + Number(x.qty_delivered), 0);
                const acc = (d.delivery_items ?? []).reduce((a, x) => a + Number(x.qty_accepted), 0);
                const late = d.status === "dispatched" && d.expected_date && d.expected_date < today;
                return (
                  <tr key={d.id} className="hover:bg-muted/40">
                    <td className="px-4 py-3"><Link href={`/requests/${d.request_id}?tab=deliveries`} className="font-medium hover:text-electric">{d.delivery_note_number}</Link><p className="text-[11px] text-muted-foreground">by {people[d.created_by]?.full_name}</p></td>
                    <td className="px-3 py-3"><p className="text-xs text-muted-foreground">{d.printing_requests.request_number}</p><p className="max-w-[260px] truncate">{d.printing_requests.title}</p></td>
                    <td className="px-3 py-3 text-xs">{fmtDate(d.dispatch_date)}</td>
                    <td className={`px-3 py-3 text-xs ${late ? "font-medium text-urgent" : ""}`}>{fmtDate(d.expected_date)}</td>
                    <td className="px-3 py-3 text-xs">{fmtDate(d.actual_date)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{fmtNum(units)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{d.status === "dispatched" ? "—" : fmtNum(acc)}</td>
                    <td className="px-3 py-3"><Badge tone={d.status === "received" ? "emerald" : d.status === "disputed" ? "orange" : late ? "red" : "blue"}>{d.status === "dispatched" ? (late ? "Late — awaiting receipt" : "Awaiting receipt") : d.status === "disputed" ? "Issues reported" : "Received"}</Badge></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
