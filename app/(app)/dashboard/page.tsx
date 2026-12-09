"use client";
import { useMemo } from "react";
import Link from "next/link";
import {
  AlertOctagon, CheckCircle2, ClipboardList, Clock, CircleDollarSign, Factory, FileClock, Hourglass, PackageOpen, Paintbrush, ThumbsUp, Truck, Wallet,
} from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { loadOverview } from "@/lib/data";
import { useQuery, useRealtime } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { QUICK_FILTERS } from "@/lib/request-filters";
import { PRIORITY } from "@/lib/constants";
import { fmtDate, fmtMoney, fmtNum, monthKey, monthLabel, todayHarare, addDays } from "@/lib/format";
import type { ActivityLog, FinanceSummary, Priority, RequestOverview } from "@/lib/types";
import { Card, CardHeader, EmptyState, Skeleton } from "@/components/ui/primitives";
import { StatCard } from "@/components/common/stat-card";
import { BrandDot, DeadlineChip, PriorityBadge, StatusBadge } from "@/components/common/badges";
import { ActivityFeed } from "@/components/common/activity-feed";
import { BarsChart, LinesChart, NoData } from "@/components/charts/charts";
import { useApp } from "@/components/shell/app-context";
import { NoticeBoard } from "@/components/dashboard/notice-board";

function last12Months() {
  const out: string[] = [];
  const t = todayHarare();
  const d = new Date(`${t.slice(0, 7)}-15T12:00:00Z`);
  for (let i = 11; i >= 0; i--) { const x = new Date(d); x.setUTCMonth(d.getUTCMonth() - i); out.push(x.toISOString().slice(0, 7)); }
  return out;
}

export default function Dashboard() {
  const { me, company } = useApp();
  const finance = can.viewFinance(me.role);
  const stock = can.viewInventory(me.role);
  const { data, loading, reload } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [rows, summary, monthly, activity, alerts] = await Promise.all([
      loadOverview(),
      finance ? sb.from("v_finance_summary").select("*") : Promise.resolve({ data: [] }),
      finance ? sb.from("v_monthly_spend").select("*") : Promise.resolve({ data: [] }),
      sb.from("activity_logs").select("*").not("request_id", "is", null).order("created_at", { ascending: false }).limit(12),
      stock ? sb.from("v_inventory").select("id, name, sku, on_hand, uom, reorder_level, stock_status, on_order").eq("is_active", true).neq("stock_status", "In stock").order("on_hand").limit(8) : Promise.resolve({ data: [] }),
    ]);
    return {
      rows: rows.filter((r) => !r.is_archived || r.status === "completed"),
      summary: (summary.data ?? []) as FinanceSummary[],
      monthly: (monthly.data ?? []) as { month: string; currency: string; brand_name: string; approved: number }[],
      activity: (activity.data ?? []) as ActivityLog[],
      alerts: (alerts.data ?? []) as { id: string; name: string; sku: string; on_hand: number; uom: string; reorder_level: number; stock_status: string; on_order: number }[],
    };
  }, [finance, stock]);
  useRealtime("dashboard", [{ table: "printing_requests" }, { table: "quotations" }, { table: "invoices" }], () => reload());

  const rows = data?.rows ?? [];
  const live = rows.filter((r) => r.status !== "draft");
  const count = (k: string) => live.filter(QUICK_FILTERS.find((q) => q.key === k)!.test).length;
  const currencies = (data?.summary ?? []).filter((s) => Number(s.total_approved) || Number(s.total_quoted) || Number(s.total_invoiced));
  const moneyLine = (pick: (s: FinanceSummary) => number) => currencies.length ? currencies.map((s) => fmtMoney(pick(s), s.currency)).join(" · ") : fmtMoney(0);
  const months = useMemo(last12Months, []);

  const charts = useMemo(() => {
    const byBrand: Record<string, { brand: string; requests: number; requested: number; completed: number }> = {};
    live.forEach((r) => {
      const k = r.brand_name ?? "No brand";
      byBrand[k] ||= { brand: k, requests: 0, requested: 0, completed: 0 };
      byBrand[k].requests++;
      byBrand[k].requested += Number(r.qty_required);
      byBrand[k].completed += Number(r.qty_accepted);
    });
    const brands = Object.values(byBrand).sort((a, b) => b.requests - a.requests);
    const trend = months.map((m) => ({
      month: monthLabel(m),
      submitted: live.filter((r) => r.submitted_at && monthKey(r.submitted_at) === m).length,
      completed: live.filter((r) => r.completed_at && monthKey(r.completed_at) === m).length,
    }));
    const prio = (Object.keys(PRIORITY) as Priority[]).map((p) => ({
      priority: PRIORITY[p].label, count: live.filter((r) => r.priority === p && !["completed", "cancelled"].includes(r.status)).length,
    }));
    const spendCurrencies = [...new Set((data?.monthly ?? []).map((m) => m.currency))];
    const spend = spendCurrencies.map((cur) => ({
      currency: cur,
      monthly: months.map((m) => ({ month: monthLabel(m), approved: (data?.monthly ?? []).filter((x) => x.currency === cur && x.month.slice(0, 7) === m).reduce((a, x) => a + Number(x.approved), 0) })),
      byBrand: Object.entries((data?.monthly ?? []).filter((x) => x.currency === cur).reduce((acc, x) => { acc[x.brand_name ?? "No brand"] = (acc[x.brand_name ?? "No brand"] ?? 0) + Number(x.approved); return acc; }, {} as Record<string, number>))
        .map(([brand, approved]) => ({ brand, approved })).sort((a, b) => b.approved - a.approved),
    }));
    return { brands, trend, prio, spend };
  }, [live, months, data?.monthly]);

  const today = todayHarare();
  const upcoming = live.filter((r) => r.required_by && !["completed", "cancelled", "delivered", "branding_completed"].includes(r.status) && r.required_by <= addDays(today, 14))
    .sort((a, b) => a.required_by!.localeCompare(b.required_by!)).slice(0, 7);
  const pendingQuotes = live.filter((r) => r.open_quote_status === "submitted");
  const requestNumbers = Object.fromEntries(rows.map((r) => [r.id, { number: r.request_number }]));

  return (
    <div className="space-y-6">
      <NoticeBoard rows={data?.rows ?? []} loading={loading} />

      {loading ? <div className="grid grid-cols-2 gap-4 md:grid-cols-5">{Array.from({ length: 12 }).map((_, i) => <Skeleton key={i} className="h-32" />)}</div> : (
        <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
          <StatCard index={0} label="Total Printing Requests" value={fmtNum(live.length)} icon={ClipboardList} href="/requests" accent="#2563EB" />
          <StatCard index={1} label="Awaiting Quotation" value={count("awaiting_quotation")} icon={FileClock} href="/requests?filter=awaiting_quotation" accent="#F59E0B" />
          <StatCard index={2} label="Awaiting Approval" value={count("awaiting_approval")} icon={Hourglass} href="/requests?filter=awaiting_approval" accent="#8B5CF6" />
          <StatCard index={3} label="Printing in Progress" value={count("in_progress")} icon={Factory} href="/requests?filter=in_progress" accent="#0EA5E9" />
          <StatCard index={4} label="Ready for Branding" value={count("branding")} icon={Paintbrush} href="/requests?filter=branding" accent="#8B5CF6" sub={count("branding_active") ? `${count("branding_active")} being branded` : undefined} />
          <StatCard index={4} label="Ready for Delivery" value={count("ready")} icon={Truck} href="/requests?filter=ready" accent="#10B981" />
          <StatCard index={5} label="Branding Awaiting Sign-off" value={count("sign_off")} icon={ThumbsUp} href="/requests?filter=sign_off" accent="#10B981" />
          <StatCard index={5} label="Partially Completed" value={count("partial")} icon={PackageOpen} href="/requests?filter=partial" accent="#F97316" />
          <StatCard index={6} label="Completed Requests" value={count("completed")} icon={CheckCircle2} href="/requests?filter=completed" accent="#10B981" />
          <StatCard index={7} label="Overdue Requests" value={count("overdue")} icon={AlertOctagon} href="/requests?filter=overdue" accent="#EF4444" sub={count("overdue") ? "Needs attention" : "All on schedule"} />
          {finance ? <>
            <StatCard index={8} label="Total Approved Printing Costs" value={<span className="text-lg">{moneyLine((s) => Number(s.total_approved))}</span>} icon={CircleDollarSign} href="/cost-sheet" accent="#2563EB" />
            <StatCard index={9} label="Outstanding Printing Costs" value={<span className="text-lg">{moneyLine((s) => Number(s.outstanding_balance) + Number(s.approved_not_invoiced))}</span>} icon={Wallet} href="/invoices" accent="#EF4444"
              sub="Unpaid invoices + approved but not yet invoiced" />
          </> : <>
            <StatCard index={8} label="Items Outstanding" value={fmtNum(live.filter((r) => !["completed", "cancelled"].includes(r.status)).reduce((a, r) => a + Number(r.qty_outstanding), 0))} icon={PackageOpen} accent="#F59E0B" />
            <StatCard index={9} label="Due in 7 days" value={live.filter((r) => r.required_by && r.required_by >= today && r.required_by <= addDays(today, 7) && !["completed", "cancelled", "delivered"].includes(r.status)).length} icon={Clock} href="/calendar" accent="#8B5CF6" />
          </>}
        </div>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        {finance && charts.spend.length > 0 ? charts.spend.map((s) => (
          <Card key={s.currency} className="xl:col-span-2">
            <CardHeader title={`Monthly printing expenditure · ${s.currency}`} subtitle="Approved quotation value by approval month (Africa/Harare)" />
            <div className="p-4"><BarsChart data={s.monthly} xKey="month" series={[{ key: "approved", name: "Approved" }]} format={(v) => fmtMoney(v, s.currency).replace(".00", "")} /></div>
          </Card>
        )) : (
          <Card className="xl:col-span-2">
            <CardHeader title="Production completion trend" subtitle="Requests submitted vs completed per month" />
            <div className="p-4">{live.length ? <LinesChart data={charts.trend} xKey="month" series={[{ key: "submitted", name: "Submitted" }, { key: "completed", name: "Completed" }]} /> : <NoData />}</div>
          </Card>
        )}
        <Card>
          <CardHeader title="Priority distribution" subtitle="Open requests" />
          <div className="space-y-3 p-5">
            {charts.prio.map((p) => {
              const total = Math.max(1, charts.prio.reduce((a, x) => a + x.count, 0));
              const key = (Object.keys(PRIORITY) as Priority[]).find((k) => PRIORITY[k].label === p.priority)!;
              return (
                <Link key={p.priority} href={`/requests?priority=${key}&filter=active`} className="block">
                  <div className="mb-1 flex justify-between text-xs"><PriorityBadge priority={key} /><span className="font-semibold tabular-nums">{p.count}</span></div>
                  <div className="h-2 overflow-hidden rounded-full bg-muted"><div className={`h-full rounded-full ${PRIORITY[key].dot}`} style={{ width: `${(p.count / total) * 100}%` }} /></div>
                </Link>
              );
            })}
          </div>
        </Card>
      </div>

      <div className="grid gap-6 xl:grid-cols-2">
        <Card>
          <CardHeader title="Printing requests by brand" />
          <div className="p-4">{charts.brands.length ? <BarsChart horizontal data={charts.brands} xKey="brand" series={[{ key: "requests", name: "Requests" }]} height={Math.max(200, charts.brands.length * 38)} /> : <NoData />}</div>
        </Card>
        <Card>
          <CardHeader title="Requested vs completed quantities" subtitle="Units accepted on delivery, by brand" />
          <div className="p-4">{charts.brands.length ? <BarsChart data={charts.brands} xKey="brand" series={[{ key: "requested", name: "Requested" }, { key: "completed", name: "Accepted" }]} /> : <NoData />}</div>
        </Card>
        {finance && charts.spend.map((s) => (
          <Card key={`b-${s.currency}`}>
            <CardHeader title={`Printing costs by brand · ${s.currency}`} subtitle="Approved quotations" />
            <div className="p-4">{s.byBrand.length ? <BarsChart horizontal data={s.byBrand} xKey="brand" series={[{ key: "approved", name: "Approved" }]} format={(v) => fmtMoney(v, s.currency).replace(".00", "")} height={Math.max(200, s.byBrand.length * 38)} /> : <NoData />}</div>
          </Card>
        ))}
        {finance && charts.spend.length > 0 && (
          <Card>
            <CardHeader title="Production completion trend" subtitle="Requests submitted vs completed per month" />
            <div className="p-4"><LinesChart data={charts.trend} xKey="month" series={[{ key: "submitted", name: "Submitted" }, { key: "completed", name: "Completed" }]} /></div>
          </Card>
        )}
      </div>

      {stock && (
        <Card>
          <CardHeader title="Stock alerts" subtitle="Items at or below their reorder level" action={<Link href="/inventory" className="text-xs text-electric">Inventory</Link>} />
          {(data?.alerts ?? []).length === 0 ? <EmptyState title="All stock above reorder levels" /> : (
            <div className="grid divide-y sm:grid-cols-2 sm:divide-y-0">
              {data!.alerts.map((a) => (
                <Link key={a.id} href={`/inventory/${a.id}`} className="flex items-center justify-between gap-3 border-b px-5 py-3 hover:bg-muted/40">
                  <div className="min-w-0"><p className="truncate text-sm font-medium">{a.name}</p><p className="text-xs text-muted-foreground">{a.sku}{Number(a.on_order) ? ` · ${fmtNum(a.on_order)} on order` : ""}</p></div>
                  <span className={`shrink-0 text-sm font-semibold tabular-nums ${a.stock_status === "Out of stock" ? "text-urgent" : "text-warning"}`}>{fmtNum(a.on_hand)} {a.uom}</span>
                </Link>
              ))}
            </div>
          )}
        </Card>
      )}

      <div className="grid gap-6 xl:grid-cols-3">
        <Card>
          <CardHeader title="Upcoming delivery deadlines" subtitle="Next 14 days, including overdue" action={<Link href="/calendar" className="text-xs text-electric">Calendar</Link>} />
          <div className="divide-y">
            {upcoming.length === 0 && <EmptyState title="Nothing due in the next two weeks" />}
            {upcoming.map((r: RequestOverview) => (
              <Link key={r.id} href={`/requests/${r.id}`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/40">
                <div className="min-w-0">
                  <p className="truncate text-sm font-medium">{r.title}</p>
                  <div className="mt-0.5 flex items-center gap-2 text-xs text-muted-foreground"><span>{r.request_number}</span><BrandDot color={r.brand_color} name={r.brand_name} /></div>
                </div>
                <div className="text-right"><p className="text-xs">{fmtDate(r.required_by)}</p><DeadlineChip date={r.required_by} days={r.days_to_deadline} overdue={r.is_overdue} /></div>
              </Link>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Pending quotation approvals" action={<Link href="/quotations" className="text-xs text-electric">All quotations</Link>} />
          <div className="divide-y">
            {pendingQuotes.length === 0 && <EmptyState title="No quotations awaiting approval" />}
            {pendingQuotes.map((r) => (
              <Link key={r.id} href={`/requests/${r.id}?tab=quotations`} className="flex items-center justify-between gap-3 px-5 py-3 hover:bg-muted/40">
                <div className="min-w-0"><p className="truncate text-sm font-medium">{r.title}</p><p className="text-xs text-muted-foreground">{r.request_number} · <StatusBadge status={r.status} /></p></div>
                <p className="text-sm font-semibold tabular-nums">{r.open_quote_total != null ? fmtMoney(r.open_quote_total, r.open_quote_currency ?? "USD") : ""}</p>
              </Link>
            ))}
          </div>
        </Card>
        <Card>
          <CardHeader title="Recent activity" subtitle={company === "probottlers" ? "Across all printing requests" : "Across all printing jobs"} />
          <div className="max-h-[420px] overflow-y-auto p-5 pl-10 scrollbar-thin"><ActivityFeed logs={data?.activity ?? []} showRequest={requestNumbers} /></div>
        </Card>
      </div>
    </div>
  );
}
