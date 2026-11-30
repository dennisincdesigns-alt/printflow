"use client";
import { useMemo, useState } from "react";
import { Download, FileText } from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery } from "@/lib/hooks";
import { loadOverview } from "@/lib/data";
import { can } from "@/lib/permissions";
import { daysBetween, fmtMoney, fmtNum, monthKey, monthLabel } from "@/lib/format";
import { downloadCsv, downloadPdf, downloadXlsx } from "@/lib/export";
import type { CostSheetRow } from "@/lib/types";
import { round2 } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, CardHeader, Input, PageHeader, Segmented, Skeleton } from "@/components/ui/primitives";
import { BarsChart, LinesChart, NoData } from "@/components/charts/charts";
import { StatCard } from "@/components/common/stat-card";
import { Clock, Target, AlertOctagon, CheckCircle2, ListTodo, XOctagon } from "lucide-react";
import { useApp } from "@/components/shell/app-context";

interface Fin { request_id: string; currency: string; approved_total: number; invoiced: number; paid: number; outstanding: number; approved_at: string }

export default function ReportsPage() {
  const { me } = useApp();
  const finance = can.viewFinance(me.role);
  const [section, setSection] = useState<"production" | "financial">("production");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { data, loading } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [rows, cost, fin] = await Promise.all([
      loadOverview(),
      finance ? sb.from("v_cost_sheet").select("*").limit(10000) : Promise.resolve({ data: [] }),
      finance ? sb.from("v_request_finance").select("*") : Promise.resolve({ data: [] }),
    ]);
    return { rows, cost: (cost.data ?? []) as CostSheetRow[], fin: (fin.data ?? []) as Fin[] };
  }, [finance]);

  const inRange = (d?: string | null) => !!d && (!from || d.slice(0, 10) >= from) && (!to || d.slice(0, 10) <= to);
  const rows = useMemo(() => (data?.rows ?? []).filter((r) => r.status !== "draft" && inRange(r.requested_at)), [data, from, to]); // eslint-disable-line react-hooks/exhaustive-deps
  const ids = new Set(rows.map((r) => r.id));

  const prod = useMemo(() => {
    const months = [...new Set(rows.map((r) => monthKey(r.requested_at)))].sort();
    const perMonth = months.map((m) => {
      const rs = rows.filter((r) => monthKey(r.requested_at) === m);
      return { month: monthLabel(m), requests: rs.length, completed: rs.filter((r) => r.status === "completed").length, requested: rs.reduce((a, r) => a + Number(r.qty_required), 0), delivered: rs.reduce((a, r) => a + Number(r.qty_accepted), 0) };
    });
    const completed = rows.filter((r) => r.status === "completed");
    const turnaround = completed.filter((r) => r.submitted_at && r.completed_at).map((r) => daysBetween(r.submitted_at!.slice(0, 10), r.completed_at!.slice(0, 10)));
    const delivered = completed.filter((r) => r.required_by && r.last_delivery_date);
    const onTime = delivered.filter((r) => r.last_delivery_date! <= r.required_by!).length;
    const cats: Record<string, { category: string; requests: number; requested: number; accepted: number; rejected: number; turnaround: number[] }> = {};
    rows.forEach((r) => (r.categories?.length ? r.categories : ["Uncategorised"]).forEach((c) => {
      const x = (cats[c] ||= { category: c, requests: 0, requested: 0, accepted: 0, rejected: 0, turnaround: [] });
      x.requests++; x.requested += Number(r.qty_required) / (r.categories?.length || 1); x.accepted += Number(r.qty_accepted) / (r.categories?.length || 1); x.rejected += Number(r.qty_rejected) / (r.categories?.length || 1);
      if (r.status === "completed" && r.submitted_at && r.completed_at) x.turnaround.push(daysBetween(r.submitted_at.slice(0, 10), r.completed_at.slice(0, 10)));
    }));
    return {
      perMonth, completed: completed.length,
      outstanding: rows.filter((r) => !["completed", "cancelled"].includes(r.status)).length,
      overdue: rows.filter((r) => r.is_overdue).length,
      avgTurnaround: turnaround.length ? round2(turnaround.reduce((a, b) => a + b, 0) / turnaround.length) : null,
      onTimeRate: delivered.length ? Math.round((onTime / delivered.length) * 100) : null,
      rejected: rows.reduce((a, r) => a + Number(r.qty_rejected), 0),
      categories: Object.values(cats).map((c) => ({ ...c, requested: Math.round(c.requested), accepted: Math.round(c.accepted), rejected: Math.round(c.rejected), avgTurnaround: c.turnaround.length ? round2(c.turnaround.reduce((a, b) => a + b, 0) / c.turnaround.length) : null })).sort((a, b) => b.requests - a.requests),
    };
  }, [rows]);

  const fin = useMemo(() => {
    const cost = (data?.cost ?? []).filter((c) => ids.has(c.request_id));
    const f = (data?.fin ?? []).filter((x) => ids.has(x.request_id));
    const currencies = [...new Set(f.map((x) => x.currency))];
    const sumBy = (rowsIn: CostSheetRow[], key: (r: CostSheetRow) => string) => Object.entries(rowsIn.reduce((acc, r) => { const k = key(r) || "—"; acc[k] = round2((acc[k] ?? 0) + Number(r.total_approved_cost)); return acc; }, {} as Record<string, number>)).map(([name, approved]) => ({ name, approved })).sort((a, b) => b.approved - a.approved);
    return currencies.map((cur) => {
      const fc = f.filter((x) => x.currency === cur);
      const cc = cost.filter((x) => x.currency === cur);
      const months = [...new Set(fc.map((x) => monthKey(x.approved_at)))].sort();
      const years = [...new Set(fc.map((x) => x.approved_at.slice(0, 4)))].sort();
      const approved = round2(fc.reduce((a, x) => a + Number(x.approved_total), 0));
      return {
        currency: cur, approved, invoiced: round2(fc.reduce((a, x) => a + Number(x.invoiced), 0)), paid: round2(fc.reduce((a, x) => a + Number(x.paid), 0)),
        outstanding: round2(fc.reduce((a, x) => a + Number(x.outstanding), 0)), avg: fc.length ? round2(approved / fc.length) : 0, requests: fc.length,
        monthly: months.map((m) => { const ms = fc.filter((x) => monthKey(x.approved_at) === m); return { month: monthLabel(m), approved: round2(ms.reduce((a, x) => a + Number(x.approved_total), 0)), invoiced: round2(ms.reduce((a, x) => a + Number(x.invoiced), 0)) }; }),
        annual: years.map((y) => ({ year: y, approved: round2(fc.filter((x) => x.approved_at.startsWith(y)).reduce((a, x) => a + Number(x.approved_total), 0)) })),
        byBrand: sumBy(cc, (r) => r.brand_name ?? ""), byCampaign: sumBy(cc, (r) => r.campaign ?? "No campaign").slice(0, 12), byCategory: sumBy(cc, (r) => r.category_name ?? "Uncategorised"),
        paidVsOutstanding: [{ name: "Paid", value: round2(fc.reduce((a, x) => a + Number(x.paid), 0)) }, { name: "Outstanding invoices", value: round2(fc.reduce((a, x) => a + Number(x.outstanding), 0)) }, { name: "Not yet invoiced", value: round2(fc.reduce((a, x) => a + Math.max(0, Number(x.approved_total) - Number(x.invoiced)), 0)) }],
      };
    });
  }, [data, ids]); // eslint-disable-line react-hooks/exhaustive-deps

  const stamp = new Date().toISOString().slice(0, 10);
  const exportXlsx = () => downloadXlsx(`PrintFlow-Reports-${stamp}.xlsx`, [
    { name: "Production by month", title: "Production by month", columns: [{ header: "Month", key: "month" }, { header: "Requests", key: "requests", type: "number" }, { header: "Completed", key: "completed", type: "number" }, { header: "Qty Requested", key: "requested", type: "number" }, { header: "Qty Accepted", key: "delivered", type: "number" }], rows: prod.perMonth, totals: ["requests", "completed", "requested", "delivered"] },
    { name: "By category", title: "Production performance by category", columns: [{ header: "Category", key: "category", width: 24 }, { header: "Requests", key: "requests", type: "number" }, { header: "Qty Requested", key: "requested", type: "number" }, { header: "Qty Accepted", key: "accepted", type: "number" }, { header: "Qty Rejected", key: "rejected", type: "number" }, { header: "Avg Turnaround (days)", key: "avgTurnaround", type: "number" }], rows: prod.categories.map(({ turnaround: _t, ...c }) => c) },
    ...fin.flatMap((c) => [
      { name: `Spend by brand ${c.currency}`, title: `Printing expenditure by brand (${c.currency})`, currencyKey: "currency", totals: ["approved"], columns: [{ header: "Brand", key: "name", width: 30 }, { header: "Currency", key: "currency" }, { header: "Approved", key: "approved", type: "money" as const, width: 18 }], rows: c.byBrand.map((x) => ({ ...x, currency: c.currency })) },
      { name: `Monthly ${c.currency}`, title: `Monthly expenditure (${c.currency})`, currencyKey: "currency", totals: ["approved", "invoiced"], columns: [{ header: "Month", key: "month" }, { header: "Currency", key: "currency" }, { header: "Approved", key: "approved", type: "money" as const, width: 18 }, { header: "Invoiced", key: "invoiced", type: "money" as const, width: 18 }], rows: c.monthly.map((x) => ({ ...x, currency: c.currency })) },
    ]),
  ]);
  const exportCsv = () => downloadCsv(`PrintFlow-Production-${stamp}.csv`, ["Category", "Requests", "Qty Requested", "Qty Accepted", "Qty Rejected", "Avg Turnaround (days)"], prod.categories.map((c) => [c.category, c.requests, c.requested, c.accepted, c.rejected, c.avgTurnaround]));
  const exportPdf = () => downloadPdf(`PrintFlow-Report-${stamp}.pdf`, {
    title: "PrintFlow performance report", subtitle: from || to ? `${from || "start"} → ${to || "today"}` : "All time",
    summary: [["Requests", String(rows.length)], ["Completed", String(prod.completed)], ["Outstanding", String(prod.outstanding)], ["Overdue", String(prod.overdue)],
      ["Avg turnaround", prod.avgTurnaround != null ? `${prod.avgTurnaround} days` : "—"], ["On-time delivery", prod.onTimeRate != null ? `${prod.onTimeRate}%` : "—"],
      ...fin.map((c) => [`Approved ${c.currency}`, `${fmtMoney(c.approved, c.currency)} · invoiced ${fmtMoney(c.invoiced, c.currency)} · paid ${fmtMoney(c.paid, c.currency)}`] as [string, string])],
    headers: ["Category", "Requests", "Qty requested", "Qty accepted", "Qty rejected", "Avg turnaround (days)"],
    rows: prod.categories.map((c) => [c.category, c.requests, fmtNum(c.requested), fmtNum(c.accepted), fmtNum(c.rejected), c.avgTurnaround ?? "—"]),
  });

  return (
    <div>
      <PageHeader title="Reports & Analytics" subtitle="Calculated live from PrintFlow records"
        actions={<>
          <Input type="date" className="h-9 w-40" value={from} onChange={(e) => setFrom(e.target.value)} title="From" />
          <Input type="date" className="h-9 w-40" value={to} onChange={(e) => setTo(e.target.value)} title="To" />
          <Button variant="outline" size="sm" onClick={exportXlsx}><Download className="h-3.5 w-3.5" />Excel</Button>
          <Button variant="outline" size="sm" onClick={exportCsv}>CSV</Button>
          <Button variant="outline" size="sm" onClick={exportPdf}><FileText className="h-3.5 w-3.5" />PDF</Button>
        </>} />
      {finance && <Segmented className="mb-5" value={section} onChange={setSection} options={[{ value: "production", label: "Production reports" }, { value: "financial", label: "Financial reports" }]} />}
      {loading ? <Skeleton className="h-96" /> : section === "production" || !finance ? (
        <div className="space-y-6">
          <div className="grid grid-cols-2 gap-4 md:grid-cols-3 xl:grid-cols-6">
            <StatCard label="Printing requests" value={rows.length} icon={ListTodo} accent="#2563EB" />
            <StatCard label="Completed jobs" value={prod.completed} icon={CheckCircle2} accent="#10B981" />
            <StatCard label="Outstanding jobs" value={prod.outstanding} icon={Clock} accent="#F59E0B" />
            <StatCard label="Overdue requests" value={prod.overdue} icon={AlertOctagon} accent="#EF4444" />
            <StatCard label="Avg turnaround" value={prod.avgTurnaround != null ? `${prod.avgTurnaround}d` : "—"} icon={Clock} accent="#8B5CF6" sub="Submitted → completed" />
            <StatCard label="On-time delivery rate" value={prod.onTimeRate != null ? `${prod.onTimeRate}%` : "—"} icon={Target} accent="#10B981" sub={`${fmtNum(prod.rejected)} units rejected in QC`} />
          </div>
          <div className="grid gap-6 xl:grid-cols-2">
            <Card><CardHeader title="Printing requests per month" /><div className="p-4">{prod.perMonth.length ? <LinesChart data={prod.perMonth} xKey="month" series={[{ key: "requests", name: "Requests" }, { key: "completed", name: "Completed" }]} /> : <NoData />}</div></Card>
            <Card><CardHeader title="Requested vs delivered quantities" subtitle="Accepted units by request month" /><div className="p-4">{prod.perMonth.length ? <BarsChart data={prod.perMonth} xKey="month" series={[{ key: "requested", name: "Requested" }, { key: "delivered", name: "Accepted" }]} /> : <NoData />}</div></Card>
            <Card><CardHeader title="Rejected printing quantities by category" /><div className="p-4">{prod.categories.some((c) => c.rejected) ? <BarsChart horizontal data={prod.categories.filter((c) => c.rejected)} xKey="category" series={[{ key: "rejected", name: "Rejected" }]} height={Math.max(180, prod.categories.filter((c) => c.rejected).length * 36)} /> : <NoData text="No rejected quantities" />}</div></Card>
            <Card className="overflow-hidden">
              <CardHeader title="Production performance by category" />
              <div className="max-h-[320px] overflow-auto scrollbar-thin">
                <table className="w-full text-sm">
                  <thead><tr className="table-head"><th className="px-4 py-2">Category</th><th className="px-3 py-2 text-right">Requests</th><th className="px-3 py-2 text-right">Requested</th><th className="px-3 py-2 text-right">Accepted</th><th className="px-3 py-2 text-right">Rejected</th><th className="px-3 py-2 text-right">Avg days</th></tr></thead>
                  <tbody className="divide-y">{prod.categories.map((c) => <tr key={c.category}><td className="px-4 py-2">{c.category}</td><td className="px-3 py-2 text-right tabular-nums">{c.requests}</td><td className="px-3 py-2 text-right tabular-nums">{fmtNum(c.requested)}</td><td className="px-3 py-2 text-right tabular-nums">{fmtNum(c.accepted)}</td><td className="px-3 py-2 text-right tabular-nums">{fmtNum(c.rejected)}</td><td className="px-3 py-2 text-right tabular-nums">{c.avgTurnaround ?? "—"}</td></tr>)}</tbody>
                </table>
              </div>
            </Card>
          </div>
        </div>
      ) : (
        <div className="space-y-8">
          {fin.length === 0 && <Card><NoData text="No approved printing costs in this period" /></Card>}
          {fin.map((c) => (
            <section key={c.currency} className="space-y-6">
              <h2 className="text-lg font-semibold">{c.currency} expenditure</h2>
              <div className="grid grid-cols-2 gap-4 md:grid-cols-5">
                <StatCard label="Approved" value={fmtMoney(c.approved, c.currency)} icon={CheckCircle2} accent="#2563EB" />
                <StatCard label="Invoiced" value={fmtMoney(c.invoiced, c.currency)} icon={FileText} accent="#0EA5E9" />
                <StatCard label="Paid" value={fmtMoney(c.paid, c.currency)} icon={CheckCircle2} accent="#10B981" />
                <StatCard label="Outstanding invoices" value={fmtMoney(c.outstanding, c.currency)} icon={XOctagon} accent="#EF4444" />
                <StatCard label="Average cost per request" value={fmtMoney(c.avg, c.currency)} icon={ListTodo} accent="#8B5CF6" sub={`${c.requests} approved requests`} />
              </div>
              <div className="grid gap-6 xl:grid-cols-2">
                <Card><CardHeader title="Monthly printing expenditure" subtitle="Approved vs invoiced" /><div className="p-4"><BarsChart data={c.monthly} xKey="month" series={[{ key: "approved", name: "Approved" }, { key: "invoiced", name: "Invoiced" }]} format={(v) => fmtMoney(v, c.currency).replace(".00", "")} /></div></Card>
                <Card><CardHeader title="Printing expenditure by brand" /><div className="p-4"><BarsChart horizontal data={c.byBrand} xKey="name" series={[{ key: "approved", name: "Approved" }]} format={(v) => fmtMoney(v, c.currency).replace(".00", "")} height={Math.max(200, c.byBrand.length * 36)} /></div></Card>
                <Card><CardHeader title="Printing costs by category" /><div className="p-4"><BarsChart horizontal data={c.byCategory} xKey="name" series={[{ key: "approved", name: "Approved" }]} format={(v) => fmtMoney(v, c.currency).replace(".00", "")} height={Math.max(200, c.byCategory.length * 36)} /></div></Card>
                <Card><CardHeader title="Printing costs by campaign" subtitle="Top 12" /><div className="p-4"><BarsChart horizontal data={c.byCampaign} xKey="name" series={[{ key: "approved", name: "Approved" }]} format={(v) => fmtMoney(v, c.currency).replace(".00", "")} height={Math.max(200, c.byCampaign.length * 36)} /></div></Card>
                <Card><CardHeader title="Paid vs outstanding" subtitle="Share of approved cost" /><div className="p-4"><BarsChart horizontal data={c.paidVsOutstanding} xKey="name" series={[{ key: "value", name: "Amount" }]} format={(v) => fmtMoney(v, c.currency).replace(".00", "")} height={180} /></div></Card>
                <Card><CardHeader title="Annual printing expenditure" /><div className="p-4"><BarsChart data={c.annual} xKey="year" series={[{ key: "approved", name: "Approved" }]} format={(v) => fmtMoney(v, c.currency).replace(".00", "")} height={200} /></div></Card>
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}


