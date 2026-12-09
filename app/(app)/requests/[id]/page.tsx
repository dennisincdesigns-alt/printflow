"use client";
import { Suspense, use, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Plus } from "lucide-react";
import { can } from "@/lib/permissions";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Skeleton } from "@/components/ui/primitives";
import { Tabs } from "@/components/ui/tabs";
import { useApp } from "@/components/shell/app-context";
import { useRequest } from "@/components/request-detail/use-request";
import { RequestHeader } from "@/components/request-detail/header";
import { ProductionTimeline } from "@/components/request-detail/timeline";
import { InfoPanel } from "@/components/request-detail/info-panel";
import { OverviewTab } from "@/components/request-detail/overview-tab";
import { ItemsTab } from "@/components/request-detail/items-tab";
import { QuotationsTab } from "@/components/request-detail/quotations-tab";
import { CommentsPanel } from "@/components/request-detail/comments";
import { DeliveriesTab } from "@/components/request-detail/deliveries-tab";
import { ActivityFeed } from "@/components/common/activity-feed";
import { AttachmentList } from "@/components/common/attachments";
import { InvoiceTable } from "@/components/finance/invoice-table";
import { InvoiceDialog, PaymentDialog } from "@/components/finance/finance-dialogs";

// old notification links used ?tab=proofs
const norm = (t: string | null) => (t === "proofs" ? "artwork" : t) as Tab | null;
type Tab = "overview" | "items" | "artwork" | "quotations" | "comments" | "deliveries" | "invoices" | "activity";

function RequestPage({ id }: { id: string }) {
  const { me } = useApp();
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const [tab, setTabState] = useState<Tab>(norm(params.get("tab")) ?? "overview");
  const [invoiceOpen, setInvoiceOpen] = useState(false);
  const [payFor, setPayFor] = useState<string | null>(null);
  const finance = can.viewFinance(me.role);
  const { data, loading, reload } = useRequest(id, finance);

  const setTab = (t: string) => {
    setTabState(t as Tab);
    router.replace(`${pathname}?tab=${t}`, { scroll: false });
  };
  useEffect(() => { const t = norm(params.get("tab")); if (t) setTabState(t); }, [params]);

  if (loading && !data) return <div className="space-y-4"><Skeleton className="h-20" /><Skeleton className="h-16" /><div className="grid gap-4 xl:grid-cols-[300px_1fr_380px]"><Skeleton className="h-96" /><Skeleton className="h-96" /><Skeleton className="h-96" /></div></div>;
  if (!data) return <Card><EmptyState title="Request not found" body="It may have been deleted, or you don't have access to it." /></Card>;

  const artwork = data.files.filter((f) => ["artwork", "reference"].includes(f.kind) && !f.comment_id);
  const photos = data.files.filter((f) => f.kind === "production_photo");
  const active = data.items.filter((i) => !i.is_cancelled);
  const hasBranding = active.some((i) => i.job_type === "branding");
  const hasPrint = active.some((i) => i.job_type !== "branding") || !active.length;

  return (
    <div>
      <RequestHeader data={data} reload={reload} onTab={setTab} />
      <Card className="mb-5 px-5 py-4"><ProductionTimeline status={data.request.status} holdFrom={data.request.hold_from_status} activity={[...data.activity].reverse()} hasPrint={hasPrint} hasBranding={hasBranding} /></Card>

      <div className="grid gap-5 xl:grid-cols-[300px_minmax(0,1fr)_400px]">
        <div className="order-2 xl:order-1"><InfoPanel data={data} /></div>

        <div className="order-1 min-w-0 xl:order-2">
          <Tabs className="mb-4" value={tab} onChange={setTab} tabs={[
            { value: "overview", label: "Overview" },
            { value: "items", label: "Printing Items", count: data.items.length },
            { value: "artwork", label: "Artwork & Files", count: artwork.length },
            { value: "quotations", label: "Quotations", hidden: !can.viewQuotations(me.role) || ((me.role === "pb_requester" || me.role === "pb_inventory") && data.request.requested_by !== me.id) },
            { value: "comments", label: "Comments", count: data.overview.unread_count },
            { value: "deliveries", label: "Deliveries", count: data.deliveries.length },
            { value: "invoices", label: "Invoices", hidden: !finance, count: data.invoices.length },
            { value: "activity", label: "Activity History" },
          ]} />
          {tab === "overview" && <OverviewTab data={data} onTab={setTab} />}
          {tab === "items" && <>
            <ItemsTab data={data} reload={reload} />
            {photos.length > 0 && <Card className="mt-4 p-5"><p className="text-sm font-semibold">Production photographs</p><AttachmentList files={photos} grid /></Card>}
          </>}
          {tab === "artwork" && (
            <Card className="p-5">
              {artwork.length === 0 ? <EmptyState title="No artwork attached" body="Artwork and reference files added on the request form appear here." /> : (
                <div className="space-y-6">
                  {[...data.items.map((i) => ({ key: i.id, title: i.name })), { key: "", title: "General files" }].map((g) => {
                    const files = artwork.filter((f) => (f.item_id ?? "") === g.key);
                    return files.length ? <div key={g.key || "general"}><p className="text-sm font-semibold">{g.title}</p><AttachmentList files={files} grid /></div> : null;
                  })}
                </div>
              )}
            </Card>
          )}
          {tab === "quotations" && <QuotationsTab data={data} reload={reload} />}
          {tab === "comments" && <Card className="overflow-hidden"><CommentsPanel requestId={id} items={data.items} /></Card>}
          {tab === "deliveries" && <DeliveriesTab data={data} reload={reload} />}
          {tab === "invoices" && finance && (
            <Card className="overflow-hidden">
              <div className="flex items-center justify-between border-b px-5 py-3">
                <p className="text-sm font-semibold">Invoices for this request</p>
                {can.uploadInvoice(me.role) && data.overview.approved_quotation_id && <Button size="sm" onClick={() => setInvoiceOpen(true)}><Plus className="h-3.5 w-3.5" />Upload invoice</Button>}
              </div>
              {data.invoices.length ? <InvoiceTable invoices={data.invoices} files={data.files} reload={reload} onPay={setPayFor} showRequest={false} />
                : <EmptyState title="No invoices yet" body={data.overview.approved_quotation_id ? "Giraffe uploads invoices against the approved quotation." : "Invoices can be uploaded once a quotation is approved."} />}
            </Card>
          )}
          {tab === "activity" && <Card className="p-6 pl-10"><ActivityFeed logs={data.activity} /></Card>}
        </div>

        <div className="order-3 hidden xl:block">
          {tab !== "comments" && (
            <Card className="sticky top-24 overflow-hidden">
              <div className="border-b px-4 py-3"><p className="text-sm font-semibold">Communication</p><p className="text-xs text-muted-foreground">Real-time comments between Probottlers and Giraffe</p></div>
              <CommentsPanel requestId={id} items={data.items} compact />
            </Card>
          )}
        </div>
      </div>
      {invoiceOpen && <InvoiceDialog requestId={id} onClose={() => setInvoiceOpen(false)} onDone={() => { setInvoiceOpen(false); reload(); }} />}
      {payFor && <PaymentDialog invoices={data.invoices} preselect={payFor} onClose={() => setPayFor(null)} onDone={() => { setPayFor(null); reload(); }} />}
    </div>
  );
}

export default function Page({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  return <Suspense><RequestPage id={id} /></Suspense>;
}
