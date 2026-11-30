"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { CalendarDays, ClipboardList, Download, KanbanSquare, List, Plus } from "lucide-react";
import { loadCalendarEvents, loadOverview } from "@/lib/data";
import { useQuery, useRealtime } from "@/lib/hooks";
import { applyFilters, filtersFromParams, QUICK_FILTERS, type RequestFilterState } from "@/lib/request-filters";
import { can } from "@/lib/permissions";
import { STATUS } from "@/lib/constants";
import { fmtDate } from "@/lib/format";
import type { RequestOverview } from "@/lib/types";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, PageHeader, Segmented, Skeleton } from "@/components/ui/primitives";
import { useApp } from "@/components/shell/app-context";
import { FiltersBar } from "./filters-bar";
import { RequestTable } from "./request-table";
import { KanbanBoard } from "./kanban-board";
import { CalendarView } from "./calendar-view";
import { downloadCsv } from "@/lib/export";
import { supabaseBrowser } from "@/lib/supabase/client";

type View = "list" | "kanban" | "calendar";

export function RequestsWorkspace({ title, subtitle, scope = "all", defaultView = "list" }: {
  title: string; subtitle?: string; scope?: "all" | "mine"; defaultView?: View;
}) {
  const { me, company } = useApp();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const [view, setView] = useState<View>((params.get("view") as View) ?? defaultView);
  const [filters, setFilters] = useState<RequestFilterState>(() => filtersFromParams(new URLSearchParams(params.toString())));

  useEffect(() => {
    const p = new URLSearchParams();
    if (view !== defaultView) p.set("view", view);
    if (filters.quick !== "all") p.set("filter", filters.quick);
    if (filters.search) p.set("q", filters.search);
    if (filters.brand) p.set("brand", filters.brand);
    if (filters.priority) p.set("priority", filters.priority);
    if (filters.status) p.set("status", filters.status);
    if (filters.archived) p.set("archived", "1");
    if (filters.sort !== "urgency") p.set("sort", filters.sort);
    const qs = p.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  }, [view, filters, pathname, router, defaultView]);

  // honour the user's preferred default view on the main list
  useEffect(() => {
    if (scope !== "all" || defaultView !== "list" || params.get("view")) return;
    supabaseBrowser().from("user_preferences").select("default_view").eq("user_id", me.id).maybeSingle()
      .then(({ data }) => { if (data?.default_view && data.default_view !== "list") setView(data.default_view as View); });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const { data, loading, reload } = useQuery(() => loadOverview(), []);
  const cal = useQuery(() => (view === "calendar" ? loadCalendarEvents() : Promise.resolve([])), [view]);
  useRealtime("requests-ws", [{ table: "printing_requests" }, { table: "request_items" }, { table: "comments" }], () => { reload(); if (view === "calendar") cal.reload(); });

  const scoped = useMemo(() => {
    const rows = data ?? [];
    if (scope === "all") return rows;
    return company === "probottlers"
      ? rows.filter((r) => r.requested_by === me.id)
      : rows.filter((r) => r.assigned_to === me.id || (me.role === "gf_admin" && !r.assigned_to && !["draft", "completed", "cancelled"].includes(r.status)));
  }, [data, scope, company, me]);

  const counts = useMemo(() => {
    const base = scoped.filter((r) => !r.is_template && !r.is_archived);
    return Object.fromEntries(QUICK_FILTERS.map((q) => [q.key, base.filter(q.test).length]));
  }, [scoped]);
  const rows = useMemo(() => applyFilters(scoped, filters), [scoped, filters]);
  const showMoney = can.viewQuotations(me.role);

  const exportCsv = () => downloadCsv(`printing-requests-${new Date().toISOString().slice(0, 10)}.csv`,
    ["Request ID", "Title", "Brand", "Campaign", "Requested By", "Date Requested", "Required By", "Priority", "Status", "Qty Requested", "Qty Accepted", "Outstanding", "Production %", "Delivery %", ...(showMoney ? ["Approved Cost", "Currency"] : [])],
    rows.map((r: RequestOverview) => [r.request_number, r.title, r.brand_name, r.campaign, r.requester_name, fmtDate(r.requested_at), fmtDate(r.required_by),
      r.priority, STATUS[r.status].label, r.qty_required, r.qty_accepted, r.qty_outstanding, r.production_pct, r.delivery_pct,
      ...(showMoney ? [r.approved_total ?? "", r.approved_currency ?? ""] : [])]));

  return (
    <div>
      <PageHeader title={title} subtitle={subtitle} actions={<>
        <Segmented value={view} onChange={setView} options={[
          { value: "list", label: <><List className="h-3.5 w-3.5" />List</> },
          { value: "kanban", label: <><KanbanSquare className="h-3.5 w-3.5" />Kanban</> },
          { value: "calendar", label: <><CalendarDays className="h-3.5 w-3.5" />Calendar</> },
        ]} />
        <Button variant="outline" size="sm" onClick={exportCsv}><Download className="h-3.5 w-3.5" />CSV</Button>
        {can.createRequest(me.role) && <Link href="/requests/new"><Button size="sm"><Plus className="h-4 w-4" />New request</Button></Link>}
      </>} />

      {view !== "calendar" && <div className="mb-4"><FiltersBar value={filters} onChange={setFilters} counts={counts} /></div>}

      {loading ? (
        <Card className="space-y-3 p-5">{Array.from({ length: 6 }).map((_, i) => <Skeleton key={i} className="h-14" />)}</Card>
      ) : view === "kanban" ? (
        <KanbanBoard rows={rows.filter((r) => r.status !== "draft" && r.status !== "cancelled" && r.status !== "on_hold")} onChanged={reload} />
      ) : view === "calendar" ? (
        <CalendarView events={(cal.data ?? []).filter((e) => scope === "all" || scoped.some((r) => e.href.includes(r.id)))} />
      ) : rows.length === 0 ? (
        <Card><EmptyState icon={ClipboardList} title="No printing requests match" body="Try a different filter, or create a new printing request."
          action={can.createRequest(me.role) ? <Link href="/requests/new"><Button><Plus className="h-4 w-4" />New request</Button></Link> : undefined} /></Card>
      ) : (
        <Card className="overflow-hidden"><RequestTable rows={rows} showMoney={showMoney} /></Card>
      )}
    </div>
  );
}
