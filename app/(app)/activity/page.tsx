"use client";
import { useMemo, useState } from "react";
import { Download } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { fmtDateTime } from "@/lib/format";
import { downloadCsv } from "@/lib/export";
import type { ActivityLog } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Input, PageHeader, Select, Skeleton } from "@/components/ui/primitives";
import { ActivityFeed, describe } from "@/components/common/activity-feed";
import { useApp } from "@/components/shell/app-context";

export default function AuditPage() {
  const { me, people } = useApp();
  const [entity, setEntity] = useState("");
  const [actor, setActor] = useState("");
  const [from, setFrom] = useState("");
  const { data, loading } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [logs, reqs] = await Promise.all([
      sb.from("activity_logs").select("*").order("created_at", { ascending: false }).limit(2000),
      sb.from("printing_requests").select("id, request_number"),
    ]);
    return { logs: (logs.data ?? []) as ActivityLog[], reqs: Object.fromEntries((reqs.data ?? []).map((r) => [r.id, { number: r.request_number as string }])) };
  }, []);
  const rows = useMemo(() => (data?.logs ?? []).filter((l) => (!entity || l.entity === entity) && (!actor || l.actor_id === actor) && (!from || l.created_at >= from)), [data, entity, actor, from]);
  if (!can.viewAudit(me.role)) return <Card><EmptyState title="The audit trail is available to administrators" /></Card>;
  return (
    <div>
      <PageHeader title="Activity & audit trail" subtitle="Every status change, approval, price, delivery and payment action — with who, which company and when"
        actions={<Button variant="outline" size="sm" onClick={() => downloadCsv("PrintFlow-audit-log.csv", ["Time (Africa/Harare)", "User", "Request", "Entity", "Action", "From", "To", "Details"],
          rows.map((l) => [fmtDateTime(l.created_at), people[l.actor_id ?? ""]?.full_name ?? "System", l.request_id ? data?.reqs[l.request_id]?.number : "", l.entity, describe(l), l.from_status, l.to_status, JSON.stringify(l.details)]))}><Download className="h-3.5 w-3.5" />CSV</Button>} />
      <div className="mb-4 flex flex-wrap gap-2">
        <Select className="w-44" value={entity} onChange={(e) => setEntity(e.target.value)}>
          <option value="">All records</option>{["request", "item", "quotation", "proof", "production", "delivery", "invoice", "payment", "user"].map((x) => <option key={x} value={x}>{x}</option>)}
        </Select>
        <Select className="w-52" value={actor} onChange={(e) => setActor(e.target.value)}>
          <option value="">Everyone</option>{Object.values(people).map((p) => <option key={p.id} value={p.id}>{p.full_name}</option>)}
        </Select>
        <Input type="date" className="w-44" value={from} onChange={(e) => setFrom(e.target.value)} title="Since" />
      </div>
      {loading ? <Skeleton className="h-96" /> : <Card className="p-6 pl-10"><ActivityFeed logs={rows.slice(0, 500)} showRequest={data?.reqs} /></Card>}
    </div>
  );
}
