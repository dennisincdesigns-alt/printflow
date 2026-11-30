"use client";
import { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Copy, Layers, Repeat } from "lucide-react";
import { toast } from "sonner";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery } from "@/lib/hooks";
import { loadOverview } from "@/lib/data";
import { can } from "@/lib/permissions";
import { fmtDate } from "@/lib/format";
import { errorMessage } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, PageHeader } from "@/components/ui/primitives";
import { Tabs } from "@/components/ui/tabs";
import { RequestForm } from "@/components/requests/request-form";
import { BrandDot, StatusBadge } from "@/components/common/badges";
import { useApp } from "@/components/shell/app-context";

function NewRequest() {
  const { me } = useApp();
  const router = useRouter();
  const params = useSearchParams();
  const [tab, setTab] = useState<"form" | "templates" | "previous">((params.get("tab") as "templates") ?? "form");
  const [busy, setBusy] = useState<string | null>(null);
  const all = useQuery(() => loadOverview({ includeTemplates: true }), []);
  const templates = (all.data ?? []).filter((r) => r.is_template);
  const previous = (all.data ?? []).filter((r) => !r.is_template && r.status !== "draft").slice(0, 30);

  if (!can.createRequest(me.role)) return <Card><EmptyState title="Only Probottlers users create printing requests" /></Card>;

  const duplicate = async (id: string) => {
    setBusy(id);
    const { data, error } = await supabaseBrowser().rpc("duplicate_request", { p_request: id, p_as_template: false, p_template_name: null });
    setBusy(null);
    if (error) return toast.error(errorMessage(error));
    toast.success("Draft created — review and submit");
    router.push(`/requests/${data}/edit`);
  };

  return (
    <div>
      <PageHeader title="New printing request" subtitle="Describe what needs printing, attach artwork and submit for a Giraffe quotation." />
      <Tabs className="mb-6" value={tab} onChange={setTab} tabs={[
        { value: "form", label: "New request" },
        { value: "templates", label: <><Layers className="h-3.5 w-3.5" />Templates</>, count: templates.length },
        { value: "previous", label: <><Copy className="h-3.5 w-3.5" />Duplicate previous</> },
      ]} />
      {tab === "form" && <RequestForm />}
      {tab !== "form" && (
        <Card className="divide-y">
          {(tab === "templates" ? templates : previous).length === 0 && (
            <EmptyState icon={tab === "templates" ? Repeat : Copy} title={tab === "templates" ? "No templates yet" : "No previous requests"}
              body={tab === "templates" ? "Tick “Save as template” on a request form to create recurring printing templates." : undefined} />
          )}
          {(tab === "templates" ? templates : previous).map((r) => (
            <div key={r.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-4">
              <div className="min-w-0">
                <p className="truncate font-medium">{r.is_template ? r.template_name ?? r.title : r.title}</p>
                <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-muted-foreground">
                  <span>{r.request_number}</span><BrandDot color={r.brand_color} name={r.brand_name} />
                  <span>{r.item_count} item(s)</span><span>{fmtDate(r.requested_at)}</span>
                  {!r.is_template && <StatusBadge status={r.status} />}
                </div>
              </div>
              <div className="flex gap-2">
                {r.is_template && <Button variant="ghost" size="sm" onClick={() => router.push(`/requests/${r.id}/edit`)}>Edit template</Button>}
                <Button size="sm" loading={busy === r.id} onClick={() => duplicate(r.id)}><Copy className="h-3.5 w-3.5" />{r.is_template ? "Use template" : "Duplicate"}</Button>
              </div>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}

export default function Page() { return <Suspense><NewRequest /></Suspense>; }
