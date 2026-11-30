"use client";
import { useMemo, useState } from "react";
import Link from "next/link";
import { FileCheck2 } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { PROOF_TYPE, PROOF_STATUS } from "@/lib/constants";
import { timeAgo } from "@/lib/format";
import type { ProofStatus, ProofVersion } from "@/lib/types";
import { Card, EmptyState, PageHeader, Segmented, Skeleton } from "@/components/ui/primitives";
import { ProofBadge } from "@/components/common/badges";
import { Thumb } from "@/components/common/attachments";
import { useApp } from "@/components/shell/app-context";

type Row = ProofVersion & { request_items: { name: string }; printing_requests: { request_number: string; title: string } };

export default function ProofsPage() {
  const { people } = useApp();
  const [filter, setFilter] = useState<ProofStatus | "all">("pending");
  const { data, loading, reload } = useQuery(async () => {
    const { data } = await supabaseBrowser().from("proof_versions").select("*, request_items(name), printing_requests(request_number, title)").order("created_at", { ascending: false }).limit(300);
    return (data ?? []) as Row[];
  }, []);
  useRealtime("proofs-list", [{ table: "proof_versions" }], () => reload());
  const rows = useMemo(() => (data ?? []).filter((p) => filter === "all" || p.status === filter), [data, filter]);
  return (
    <div>
      <PageHeader title="Proofs & Approvals" subtitle="Print proofs, sample photos, colour proofs and mockups across all requests"
        actions={<Segmented value={filter} onChange={setFilter} options={[{ value: "pending", label: "Awaiting review" }, { value: "changes_requested", label: "Corrections" }, { value: "approved", label: "Approved" }, { value: "all", label: "All" }]} />} />
      {loading ? <Skeleton className="h-80" /> : rows.length === 0 ? <Card><EmptyState icon={FileCheck2} title={`No ${filter === "all" ? "" : PROOF_STATUS[filter].label.toLowerCase()} proofs`} /></Card> : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {rows.map((p) => (
            <Link key={p.id} href={`/requests/${p.request_id}?tab=proofs&proof=${p.id}`} className="card group overflow-hidden transition hover:-translate-y-0.5 hover:shadow-lift">
              <div className="aspect-[4/3] overflow-hidden border-b"><Thumb path={p.storage_path} name={p.file_name} className="transition group-hover:scale-105" /></div>
              <div className="p-4">
                <div className="flex items-center justify-between gap-2"><span className="text-xs font-semibold">v{p.version_no} · {PROOF_TYPE[p.proof_type]}</span><ProofBadge status={p.status} /></div>
                <p className="mt-2 truncate text-sm font-medium">{p.request_items.name}</p>
                <p className="truncate text-xs text-muted-foreground">{p.printing_requests.request_number} · {p.printing_requests.title}</p>
                <p className="mt-2 text-[11px] text-muted-foreground">{people[p.uploaded_by]?.full_name} · {timeAgo(p.created_at)}</p>
              </div>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
