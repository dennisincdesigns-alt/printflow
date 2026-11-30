"use client";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import type {
  ActivityLog, Attachment, Delivery, InvoiceStatus, PrintingRequest, ProductionUpdate, ProofVersion, Quotation,
  QuotationCharge, QuotationLine, RequestItem, RequestOverview,
} from "@/lib/types";

export interface QuoteBundle extends Quotation { lines: QuotationLine[]; charges: QuotationCharge[] }

export interface RequestData {
  request: PrintingRequest;
  overview: RequestOverview;
  items: RequestItem[];
  files: Attachment[];
  proofs: ProofVersion[];
  quotes: QuoteBundle[];
  updates: ProductionUpdate[];
  deliveries: Delivery[];
  invoices: InvoiceStatus[];
  activity: ActivityLog[];
}

export function useRequest(id: string, financeVisible: boolean) {
  const query = useQuery<RequestData | null>(async () => {
    const sb = supabaseBrowser();
    const [r, ov, items, files, proofs, quotes, updates, deliveries, invoices, activity] = await Promise.all([
      sb.from("printing_requests").select("*").eq("id", id).maybeSingle(),
      sb.from("v_request_overview").select("*").eq("id", id).maybeSingle(),
      sb.from("request_items").select("*").eq("request_id", id).order("line_no"),
      sb.from("attachments").select("*").eq("request_id", id).order("created_at"),
      sb.from("proof_versions").select("*").eq("request_id", id).order("version_no", { ascending: false }),
      sb.from("quotations").select("*, lines:quotation_lines(*), charges:quotation_charges(*)").eq("request_id", id).order("version_no", { ascending: false }),
      sb.from("production_updates").select("*").eq("request_id", id).order("created_at", { ascending: false }),
      sb.from("deliveries").select("*, delivery_items(*)").eq("request_id", id).order("dispatch_date", { ascending: false }),
      financeVisible ? sb.from("v_invoice_status").select("*").eq("request_id", id).order("invoice_date") : Promise.resolve({ data: [] }),
      sb.from("activity_logs").select("*").eq("request_id", id).order("created_at", { ascending: false }).limit(300),
    ]);
    if (!r.data || !ov.data) return null;
    return {
      request: r.data as PrintingRequest,
      overview: ov.data as RequestOverview,
      items: (items.data ?? []) as RequestItem[],
      files: (files.data ?? []) as Attachment[],
      proofs: (proofs.data ?? []) as ProofVersion[],
      quotes: ((quotes.data ?? []) as QuoteBundle[]).map((q) => ({ ...q, lines: [...q.lines].sort((a, b) => a.line_no - b.line_no) })),
      updates: (updates.data ?? []) as ProductionUpdate[],
      deliveries: (deliveries.data ?? []) as Delivery[],
      invoices: (invoices.data ?? []) as InvoiceStatus[],
      activity: (activity.data ?? []) as ActivityLog[],
    };
  }, [id, financeVisible]);

  useRealtime(`req-${id}`, [
    { table: "printing_requests", filter: `id=eq.${id}` },
    { table: "request_items", filter: `request_id=eq.${id}` },
    { table: "proof_versions", filter: `request_id=eq.${id}` },
    { table: "quotations", filter: `request_id=eq.${id}` },
    { table: "production_updates", filter: `request_id=eq.${id}` },
    { table: "deliveries", filter: `request_id=eq.${id}` },
    { table: "invoices", filter: `request_id=eq.${id}` },
  ], () => query.reload());

  return query;
}
