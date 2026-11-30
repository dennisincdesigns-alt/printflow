"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { Receipt } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { QUOTE_STATUS } from "@/lib/constants";
import { fmtDate, fmtMoney } from "@/lib/format";
import type { Quotation, QuotationStatus } from "@/lib/types";
import { Card, EmptyState, Input, PageHeader, Select, Skeleton } from "@/components/ui/primitives";
import { QuoteBadge } from "@/components/common/badges";
import { useApp } from "@/components/shell/app-context";

type Row = Quotation & { printing_requests: { request_number: string; title: string; brand_id: string | null } };

export default function QuotationsPage() {
  const { brands } = useApp();
  const [status, setStatus] = useState<QuotationStatus | "" | "open">("open");
  const [search, setSearch] = useState("");
  const { data, loading, reload } = useQuery(async () => {
    const { data, error } = await supabaseBrowser().from("quotations").select("*, printing_requests(request_number, title, brand_id)").order("created_at", { ascending: false });
    if (error) throw error;
    return (data ?? []) as Row[];
  }, []);
  useRealtime("quotes-list", [{ table: "quotations" }], () => reload());
  const rows = useMemo(() => (data ?? []).filter((q) =>
    (!status || (status === "open" ? ["draft", "submitted"].includes(q.status) : q.status === status)) &&
    (!search || `${q.quote_number} ${q.printing_requests.request_number} ${q.printing_requests.title}`.toLowerCase().includes(search.toLowerCase()))), [data, status, search]);
  const brandName = (id: string | null) => brands.find((b) => b.id === id)?.name ?? "—";

  return (
    <div>
      <PageHeader title="Quotations" subtitle="Itemised quotations and their full version history" />
      <div className="mb-4 flex flex-wrap gap-2">
        <Input className="max-w-xs" placeholder="Search quote or request…" value={search} onChange={(e) => setSearch(e.target.value)} />
        <Select className="w-56" value={status} onChange={(e) => setStatus(e.target.value as QuotationStatus)}>
          <option value="open">Open (draft & awaiting approval)</option>
          <option value="">All versions</option>
          {Object.entries(QUOTE_STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
        </Select>
      </div>
      {loading ? <Skeleton className="h-80" /> : rows.length === 0 ? <Card><EmptyState icon={Receipt} title="No quotations here" /></Card> : (
        <Card className="overflow-x-auto scrollbar-thin">
          <table className="w-full min-w-[900px] text-sm">
            <thead><tr className="table-head"><th className="px-4 py-2.5">Quotation</th><th className="px-3 py-2.5">Request</th><th className="px-3 py-2.5">Brand</th><th className="px-3 py-2.5">Submitted</th><th className="px-3 py-2.5">Status</th><th className="px-3 py-2.5 text-right">Grand total</th><th className="px-3 py-2.5 text-right">Approved</th></tr></thead>
            <tbody className="divide-y">
              {rows.map((q) => (
                <tr key={q.id} className="hover:bg-muted/40">
                  <td className="px-4 py-3"><Link href={`/requests/${q.request_id}?tab=quotations`} className="font-medium hover:text-electric">{q.quote_number} <span className="text-muted-foreground">v{q.version_no}</span></Link></td>
                  <td className="px-3 py-3"><p className="text-xs text-muted-foreground">{q.printing_requests.request_number}</p><p className="max-w-[280px] truncate">{q.printing_requests.title}</p></td>
                  <td className="px-3 py-3 text-xs">{brandName(q.printing_requests.brand_id)}</td>
                  <td className="px-3 py-3 text-xs">{fmtDate(q.submitted_at)}</td>
                  <td className="px-3 py-3"><QuoteBadge status={q.status} /></td>
                  <td className="px-3 py-3 text-right tabular-nums">{fmtMoney(q.grand_total, q.currency)}</td>
                  <td className="px-3 py-3 text-right font-semibold tabular-nums">{Number(q.approved_total) ? fmtMoney(q.approved_total, q.currency) : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </Card>
      )}
    </div>
  );
}
