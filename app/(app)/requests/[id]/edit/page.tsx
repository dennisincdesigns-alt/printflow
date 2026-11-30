"use client";
import { use } from "react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery } from "@/lib/hooks";
import type { Attachment, PrintingRequest, RequestItem } from "@/lib/types";
import { Card, PageHeader, Skeleton, EmptyState } from "@/components/ui/primitives";
import { RequestForm } from "@/components/requests/request-form";

export default function EditRequest({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const { data, loading } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [r, items, files] = await Promise.all([
      sb.from("printing_requests").select("*").eq("id", id).maybeSingle(),
      sb.from("request_items").select("*").eq("request_id", id).order("line_no"),
      sb.from("attachments").select("*").eq("request_id", id).in("kind", ["artwork", "reference"]),
    ]);
    return { request: r.data as PrintingRequest | null, items: (items.data ?? []) as RequestItem[], files: (files.data ?? []) as Attachment[] };
  }, [id]);
  if (loading) return <Skeleton className="h-96" />;
  if (!data?.request) return <Card><EmptyState title="Request not found" body="It may have been deleted or you may not have access." /></Card>;
  return (
    <div>
      <PageHeader title={`Edit ${data.request.is_template ? "template" : data.request.request_number}`} subtitle={data.request.title} />
      <RequestForm existing={data.request} existingItems={data.items} existingFiles={data.files} />
    </div>
  );
}
