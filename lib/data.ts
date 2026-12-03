"use client";
import { supabaseBrowser } from "./supabase/client";
import type { RequestOverview } from "./types";
import type { CalEvent } from "@/components/requests/calendar-view";
import { todayHarare } from "./format";

export async function loadOverview(opts: { includeTemplates?: boolean } = {}): Promise<RequestOverview[]> {
  let qb = supabaseBrowser().from("v_request_overview").select("*").order("created_at", { ascending: false }).limit(2000);
  if (!opts.includeTemplates) qb = qb.eq("is_template", false);
  const { data, error } = await qb;
  if (error) throw error;
  return (data ?? []) as RequestOverview[];
}

export async function loadCalendarEvents(): Promise<CalEvent[]> {
  const sb = supabaseBrowser();
  const today = todayHarare();
  const [reqs, deliveries, lines, branding] = await Promise.all([
    loadOverview(),
    sb.from("deliveries").select("id, request_id, delivery_note_number, expected_date, actual_date, status"),
    sb.from("quotation_lines").select("id, est_completion, request_item_id, quotations!inner(request_id, status)")
      .in("quotations.status", ["approved", "partially_approved"]).not("est_completion", "is", null),
    sb.from("request_items").select("id, request_id, name, vehicle_registration, scheduled_for, signed_off_at").eq("job_type", "branding").not("scheduled_for", "is", null),
  ]);
  const byId = Object.fromEntries(reqs.map((r) => [r.id, r]));
  const ev: CalEvent[] = [];
  for (const r of reqs) {
    if (r.status === "cancelled" || r.status === "draft") continue;
    if (r.required_by) ev.push({
      id: `d-${r.id}`, date: r.required_by, kind: "deadline", title: `${r.request_number} · ${r.title}`, href: `/requests/${r.id}`,
      color: r.brand_color, priority: r.priority, overdue: r.is_overdue, sub: r.campaign ?? r.brand_name ?? "",
    });
  }
  const seen = new Set<string>();
  for (const l of (lines.data ?? []) as unknown as { est_completion: string; quotations: { request_id: string } }[]) {
    const r = byId[l.quotations.request_id];
    const key = `${l.quotations.request_id}-${l.est_completion}`;
    if (!r || seen.has(key) || r.status === "completed") continue;
    seen.add(key);
    ev.push({ id: `c-${key}`, date: l.est_completion, kind: "completion", title: `${r.request_number} ready`, href: `/requests/${r.id}`, color: r.brand_color, priority: r.priority, sub: r.title });
  }
  for (const b of branding.data ?? []) {
    const r = byId[b.request_id];
    if (!r || r.status === "cancelled" || r.status === "draft") continue;
    ev.push({ id: `b-${b.id}`, date: b.scheduled_for!, kind: "branding", title: `Branding: ${b.vehicle_registration ?? b.name}`, href: `/requests/${r.id}?tab=items`,
      color: r.brand_color, priority: r.priority, overdue: !b.signed_off_at && b.scheduled_for! < today && r.status === "ready_for_branding", sub: r.title });
  }
  for (const d of deliveries.data ?? []) {
    const r = byId[d.request_id];
    if (!r) continue;
    if (d.actual_date) ev.push({ id: `dl-${d.id}`, date: d.actual_date, kind: "delivered", title: `${d.delivery_note_number} delivered`, href: `/requests/${r.id}?tab=deliveries`, color: r.brand_color, sub: r.title });
    else if (d.expected_date) ev.push({ id: `de-${d.id}`, date: d.expected_date, kind: "delivery", title: `${d.delivery_note_number} due`, href: `/requests/${r.id}?tab=deliveries`, color: r.brand_color, overdue: d.expected_date < today, sub: r.title });
  }
  return ev;
}
