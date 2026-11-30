"use client";
import { Fragment, useMemo, useState } from "react";
import Link from "next/link";
import {
  ArrowDownUp, Banknote, CalendarRange, CircleDollarSign, FileSpreadsheet, FileText, Hourglass, Printer, Receipt, Search, Sheet, Wallet, X,
} from "lucide-react";
import { supabaseBrowser } from "@/lib/supabase/client";
import { useQuery, useRealtime } from "@/lib/hooks";
import { can } from "@/lib/permissions";
import { STATUS } from "@/lib/constants";
import { fmtDate, fmtMoney, fmtNum, monthLabel } from "@/lib/format";
import { downloadCsv, downloadPdf, downloadXlsx, type XlsxColumn } from "@/lib/export";
import type { CostSheetRow, FinanceSummary } from "@/lib/types";
import { cn, round2 } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Card, EmptyState, Input, PageHeader, Select, Skeleton } from "@/components/ui/primitives";
import { Dropdown, MenuItem } from "@/components/ui/dropdown";
import { PaymentBadge } from "@/components/common/badges";
import { StatCard } from "@/components/common/stat-card";
import { useApp } from "@/components/shell/app-context";

type GroupKey = "" | "brand_name" | "month" | "campaign" | "request_number" | "category_name" | "payment_status";
const GROUPS: { key: GroupKey; label: string }[] = [
  { key: "", label: "No grouping" }, { key: "brand_name", label: "Brand" }, { key: "month", label: "Month" }, { key: "campaign", label: "Campaign" },
  { key: "request_number", label: "Printing request" }, { key: "category_name", label: "Printing category" }, { key: "payment_status", label: "Payment status" },
];

const MONEY_COLS = ["unit_cost", "total_cost", "discount", "tax_amount", "additional_charges", "total_approved_cost", "invoiced_amount", "amount_paid", "outstanding_balance"] as const;
const SUM_COLS = ["quantity_required", "quantity_completed", "quantity_delivered", "total_cost", "discount", "tax_amount", "additional_charges", "total_approved_cost", "invoiced_amount", "amount_paid", "outstanding_balance"] as const;

const COLUMNS: { key: keyof CostSheetRow | "month"; label: string; type?: XlsxColumn["type"]; width?: number }[] = [
  { key: "request_number", label: "Request ID", width: 14 }, { key: "date_requested", label: "Date Requested", type: "date", width: 13 },
  { key: "brand_name", label: "Brand", width: 16 }, { key: "campaign", label: "Campaign / Project", width: 20 },
  { key: "item_description", label: "Item Description", width: 30 }, { key: "category_name", label: "Printing Category", width: 18 },
  { key: "quantity_required", label: "Qty Requested", type: "number" }, { key: "quantity_completed", label: "Qty Completed", type: "number" },
  { key: "quantity_delivered", label: "Qty Delivered", type: "number" }, { key: "unit_cost", label: "Unit Cost", type: "money" },
  { key: "total_cost", label: "Total Item Cost", type: "money", width: 15 }, { key: "discount", label: "Discount", type: "money" },
  { key: "tax_amount", label: "Tax / VAT", type: "money" }, { key: "additional_charges", label: "Additional Charges", type: "money", width: 15 },
  { key: "total_approved_cost", label: "Total Approved Cost", type: "money", width: 17 }, { key: "invoiced_amount", label: "Invoiced Amount", type: "money", width: 15 },
  { key: "amount_paid", label: "Amount Paid", type: "money" }, { key: "outstanding_balance", label: "Outstanding Balance", type: "money", width: 17 },
  { key: "currency", label: "Currency", width: 9 }, { key: "quotation_number", label: "Quotation Number", width: 16 },
  { key: "invoice_number", label: "Invoice Number", width: 18 }, { key: "po_number", label: "Purchase Order Number", width: 18 },
  { key: "payment_status", label: "Payment Status", width: 14 }, { key: "production_status", label: "Production Status", width: 18 },
  { key: "delivery_status", label: "Delivery Status", width: 16 }, { key: "remarks", label: "Remarks", width: 24 },
];

interface Filters { search: string; from: string; to: string; month: string; year: string; brand: string; campaign: string; category: string; requester: string; currency: string; production: string; payment: string; invoice: string }
const EMPTY: Filters = { search: "", from: "", to: "", month: "", year: "", brand: "", campaign: "", category: "", requester: "", currency: "", production: "", payment: "", invoice: "" };

type Row = CostSheetRow & { month: string };

function totalsByCurrency(rows: Row[]) {
  const out: Record<string, Record<string, number>> = {};
  for (const r of rows) {
    const t = (out[r.currency] ||= Object.fromEntries(SUM_COLS.map((c) => [c, 0])));
    SUM_COLS.forEach((c) => { t[c] = round2(t[c]! + Number(r[c] ?? 0)); });
  }
  return out;
}

export default function CostSheetPage() {
  const { me, brands, categories, people } = useApp();
  const [f, setF] = useState<Filters>(EMPTY);
  const [group, setGroup] = useState<GroupKey>("");
  const [sort, setSort] = useState<{ key: string; dir: 1 | -1 }>({ key: "date_requested", dir: -1 });
  const set = (p: Partial<Filters>) => setF((x) => ({ ...x, ...p }));

  const { data, loading, reload } = useQuery(async () => {
    const sb = supabaseBrowser();
    const [rows, summary] = await Promise.all([
      sb.from("v_cost_sheet").select("*").order("date_requested", { ascending: false }).limit(10000),
      sb.from("v_finance_summary").select("*"),
    ]);
    if (rows.error) throw rows.error;
    return {
      rows: ((rows.data ?? []) as CostSheetRow[]).map((r) => ({ ...r, month: r.date_requested.slice(0, 7) })) as Row[],
      summary: (summary.data ?? []) as FinanceSummary[],
    };
  }, []);
  useRealtime("cost-sheet", [{ table: "quotations" }, { table: "invoices" }, { table: "request_items" }], () => reload());

  const all = data?.rows ?? [];
  const opts = useMemo(() => ({
    campaigns: [...new Set(all.map((r) => r.campaign).filter(Boolean))] as string[],
    years: [...new Set(all.map((r) => r.date_requested.slice(0, 4)))].sort().reverse(),
    months: [...new Set(all.map((r) => r.month))].sort().reverse(),
    requesters: [...new Set(all.map((r) => r.requested_by))],
    currencies: [...new Set(all.map((r) => r.currency))],
    payments: [...new Set(all.map((r) => r.payment_status))],
  }), [all]);

  const rows = useMemo(() => {
    const s = f.search.trim().toLowerCase();
    const out = all.filter((r) =>
      (!f.from || r.date_requested >= f.from) && (!f.to || r.date_requested <= f.to) &&
      (!f.month || r.month === f.month) && (!f.year || r.date_requested.startsWith(f.year)) &&
      (!f.brand || r.brand_id === f.brand) && (!f.campaign || r.campaign === f.campaign) && (!f.category || r.category_id === f.category) &&
      (!f.requester || r.requested_by === f.requester) && (!f.currency || r.currency === f.currency) &&
      (!f.production || r.production_status === f.production) && (!f.payment || r.payment_status === f.payment) &&
      (!f.invoice || (r.invoice_number ?? "").toLowerCase().includes(f.invoice.toLowerCase())) &&
      (!s || [r.request_number, r.item_description, r.brand_name, r.campaign, r.quotation_number, r.invoice_number, r.po_number].some((v) => v?.toLowerCase().includes(s))));
    return out.sort((a, b) => {
      const av = a[sort.key as keyof Row], bv = b[sort.key as keyof Row];
      const n = typeof av === "number" || MONEY_COLS.includes(sort.key as never) || SUM_COLS.includes(sort.key as never);
      return (n ? Number(av ?? 0) - Number(bv ?? 0) : String(av ?? "").localeCompare(String(bv ?? ""))) * sort.dir;
    });
  }, [all, f, sort]);

  const grouped = useMemo(() => {
    if (!group) return [{ key: "", rows }];
    const m = new Map<string, Row[]>();
    rows.forEach((r) => { const k = String(r[group as keyof Row] ?? "—"); (m.get(k) ?? m.set(k, []).get(k)!).push(r); });
    return [...m.entries()].map(([key, rows]) => ({ key, rows })).sort((a, b) => a.key.localeCompare(b.key));
  }, [rows, group]);
  const grand = useMemo(() => totalsByCurrency(rows), [rows]);
  const active = JSON.stringify(f) !== JSON.stringify(EMPTY);

  if (!can.viewFinance(me.role)) return <Card><EmptyState title="Financial information is restricted" body="The consolidated cost sheet is available to Probottlers administrators and finance, and Giraffe administrators." /></Card>;

  const summary = (data?.summary ?? []).filter((s) => Number(s.total_quoted) || Number(s.total_approved) || Number(s.total_invoiced));
  const line = (pick: (s: FinanceSummary) => number) => summary.length ? summary.map((s) => <div key={s.currency}>{fmtMoney(pick(s), s.currency)}</div>) : fmtMoney(0);

  const cell = (r: Row, key: string) => {
    const v = r[key as keyof Row];
    if (MONEY_COLS.includes(key as never)) return fmtMoney(v as number, r.currency);
    if (key === "date_requested") return fmtDate(v as string);
    if (key === "production_status") return STATUS[v as keyof typeof STATUS]?.label ?? v;
    if (["quantity_required", "quantity_completed", "quantity_delivered"].includes(key)) return fmtNum(v as number);
    return (v as string) ?? "";
  };

  // ---- exports
  const exportRows = rows.map((r) => Object.fromEntries(COLUMNS.map((c) => [c.key, c.key === "production_status" ? STATUS[r.production_status]?.label : r[c.key as keyof Row] as string | number | null])));
  const brandSummary = (() => {
    const m: Record<string, Record<string, string | number>> = {};
    rows.forEach((r) => {
      const k = `${r.brand_name ?? "No brand"}|${r.currency}`;
      const t = (m[k] ||= { brand: r.brand_name ?? "No brand", currency: r.currency, lines: 0, requests: 0, approved: 0, invoiced: 0, paid: 0, outstanding: 0 });
      t.lines = Number(t.lines) + 1;
      t.approved = round2(Number(t.approved) + Number(r.total_approved_cost));
      t.invoiced = round2(Number(t.invoiced) + Number(r.invoiced_amount));
      t.paid = round2(Number(t.paid) + Number(r.amount_paid));
      t.outstanding = round2(Number(t.outstanding) + Number(r.outstanding_balance));
    });
    Object.values(m).forEach((t) => { t.requests = new Set(rows.filter((r) => (r.brand_name ?? "No brand") === t.brand && r.currency === t.currency).map((r) => r.request_id)).size; t.not_invoiced = round2(Number(t.approved) - Number(t.invoiced)); });
    return Object.values(m).sort((a, b) => String(a.brand).localeCompare(String(b.brand)));
  })();
  const stamp = new Date().toISOString().slice(0, 10);
  const xlsx = () => downloadXlsx(`PrintFlow-Consolidated-Cost-Sheet-${stamp}.xlsx`, [
    { name: "Cost Sheet", title: "PrintFlow — Consolidated Cost Sheet", columns: COLUMNS.map((c) => ({ header: c.label, key: c.key, type: c.type, width: c.width })),
      rows: exportRows, totals: [...SUM_COLS], currencyKey: "currency" },
    { name: "Brand Expenditure", title: "Brand expenditure summary", currencyKey: "currency", totals: ["lines", "requests", "approved", "invoiced", "paid", "outstanding", "not_invoiced"],
      columns: [{ header: "Brand", key: "brand", width: 30 }, { header: "Currency", key: "currency", width: 10 }, { header: "Requests", key: "requests", type: "number" },
        { header: "Approved Lines", key: "lines", type: "number" }, { header: "Total Approved", key: "approved", type: "money", width: 18 }, { header: "Invoiced", key: "invoiced", type: "money", width: 16 },
        { header: "Paid", key: "paid", type: "money", width: 16 }, { header: "Outstanding Invoices", key: "outstanding", type: "money", width: 18 }, { header: "Approved, Not Invoiced", key: "not_invoiced", type: "money", width: 20 }],
      rows: brandSummary },
  ]);
  const csv = () => downloadCsv(`PrintFlow-Cost-Sheet-${stamp}.csv`, COLUMNS.map((c) => c.label), exportRows.map((r) => COLUMNS.map((c) => r[c.key])));
  const pdf = () => downloadPdf(`PrintFlow-Cost-Sheet-${stamp}.pdf`, {
    title: "Consolidated Cost Sheet", subtitle: `${rows.length} approved lines${active ? " (filtered)" : ""}`,
    summary: Object.entries(grand).map(([cur, t]) => [`Total approved (${cur})`, `${fmtMoney(t.total_approved_cost!, cur)} · invoiced ${fmtMoney(t.invoiced_amount!, cur)} · paid ${fmtMoney(t.amount_paid!, cur)} · outstanding ${fmtMoney(t.outstanding_balance!, cur)}`]),
    headers: ["Request", "Date", "Brand", "Item", "Qty", "Unit cost", "Discount", "Tax", "Charges", "Approved", "Invoiced", "Paid", "Outstanding", "Invoice", "Payment"],
    rows: rows.map((r) => [r.request_number, fmtDate(r.date_requested), r.brand_name, r.item_description, fmtNum(r.quantity_required), fmtMoney(r.unit_cost, r.currency),
      fmtMoney(r.discount, r.currency), fmtMoney(r.tax_amount, r.currency), fmtMoney(r.additional_charges, r.currency), fmtMoney(r.total_approved_cost, r.currency),
      fmtMoney(r.invoiced_amount, r.currency), fmtMoney(r.amount_paid, r.currency), fmtMoney(r.outstanding_balance, r.currency), r.invoice_number, r.payment_status]),
    foot: Object.entries(grand).map(([cur, t]) => [`TOTAL ${cur}`, "", "", "", fmtNum(t.quantity_required), "", fmtMoney(t.discount!, cur), fmtMoney(t.tax_amount!, cur), fmtMoney(t.additional_charges!, cur),
      fmtMoney(t.total_approved_cost!, cur), fmtMoney(t.invoiced_amount!, cur), fmtMoney(t.amount_paid!, cur), fmtMoney(t.outstanding_balance!, cur), "", ""]),
  });

  const TotalRow = ({ label, t, cur, strong }: { label: string; t: Record<string, number>; cur: string; strong?: boolean }) => (
    <tr className={cn(strong ? "bg-navy text-white dark:bg-electric/20" : "bg-muted/60 font-medium")}>
      {COLUMNS.map((c, i) => (
        <td key={c.key} className={cn("whitespace-nowrap px-3 py-2 text-xs tabular-nums", i === 0 && "sticky left-0 z-[1]", i === 0 && (strong ? "bg-navy dark:bg-[#172554]" : "bg-muted"),
          (SUM_COLS as readonly string[]).includes(c.key) && "text-right")}>
          {i === 0 ? label : c.key === "currency" ? cur : (SUM_COLS as readonly string[]).includes(c.key)
            ? (MONEY_COLS as readonly string[]).includes(c.key) ? fmtMoney(t[c.key]!, cur) : fmtNum(t[c.key]) : ""}
        </td>
      ))}
    </tr>
  );

  return (
    <div>
      <PageHeader title="Consolidated Cost Sheet" subtitle="Built automatically from approved quotation versions, invoices and payments — no manual entry. Totals never mix currencies."
        actions={<Dropdown trigger={() => <Button><FileSpreadsheet className="h-4 w-4" />Export</Button>}>
          {(close) => <>
            <MenuItem icon={Sheet} onClick={() => { close(); xlsx(); }}>Microsoft Excel (.xlsx)</MenuItem>
            <MenuItem icon={FileText} onClick={() => { close(); pdf(); }}>PDF report</MenuItem>
            <MenuItem icon={FileSpreadsheet} onClick={() => { close(); csv(); }}>CSV</MenuItem>
            <MenuItem icon={Printer} onClick={() => { close(); window.print(); }}>Print-friendly report</MenuItem>
          </>}
        </Dropdown>} />

      <div className="mb-6 grid grid-cols-2 gap-4 lg:grid-cols-4">
        <StatCard index={0} label="Total Quoted Amount" value={<div className="text-lg">{line((s) => Number(s.total_quoted))}</div>} icon={Receipt} accent="#8B5CF6" />
        <StatCard index={1} label="Total Approved Printing Costs" value={<div className="text-lg">{line((s) => Number(s.total_approved))}</div>} icon={CircleDollarSign} accent="#2563EB" />
        <StatCard index={2} label="Total Invoiced Amount" value={<div className="text-lg">{line((s) => Number(s.total_invoiced))}</div>} icon={FileText} accent="#0EA5E9" />
        <StatCard index={3} label="Total Amount Paid" value={<div className="text-lg">{line((s) => Number(s.total_paid))}</div>} icon={Banknote} accent="#10B981" />
        <StatCard index={4} label="Outstanding Invoice Balance" value={<div className="text-lg">{line((s) => Number(s.outstanding_balance))}</div>} icon={Wallet} accent="#EF4444" />
        <StatCard index={5} label="Pending Quotation Value" value={<div className="text-lg">{line((s) => Number(s.pending_quotation_value))}</div>} icon={Hourglass} accent="#F59E0B" />
        <StatCard index={6} label="Approved but Not Yet Invoiced" value={<div className="text-lg">{line((s) => Number(s.approved_not_invoiced))}</div>} icon={Receipt} accent="#F97316" />
        <StatCard index={7} label="Monthly Printing Expenditure" value={<div className="text-lg">{line((s) => Number(s.this_month_approved))}</div>} icon={CalendarRange} accent="#2563EB" sub="Approved this month" />
      </div>

      <Card className="no-print mb-4 p-4">
        <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4 xl:grid-cols-7">
          <div className="relative xl:col-span-2"><Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-muted-foreground" /><Input className="pl-9" placeholder="Search request, item, quote, PO…" value={f.search} onChange={(e) => set({ search: e.target.value })} /></div>
          <Input type="date" title="From" value={f.from} onChange={(e) => set({ from: e.target.value })} />
          <Input type="date" title="To" value={f.to} onChange={(e) => set({ to: e.target.value })} />
          <Select value={f.month} onChange={(e) => set({ month: e.target.value })}><option value="">Any month</option>{opts.months.map((m) => <option key={m} value={m}>{monthLabel(m)}</option>)}</Select>
          <Select value={f.year} onChange={(e) => set({ year: e.target.value })}><option value="">Any year</option>{opts.years.map((y) => <option key={y}>{y}</option>)}</Select>
          <Select value={f.brand} onChange={(e) => set({ brand: e.target.value })}><option value="">All brands</option>{brands.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}</Select>
          <Select value={f.campaign} onChange={(e) => set({ campaign: e.target.value })}><option value="">All campaigns</option>{opts.campaigns.map((c) => <option key={c}>{c}</option>)}</Select>
          <Select value={f.category} onChange={(e) => set({ category: e.target.value })}><option value="">All categories</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</Select>
          <Select value={f.requester} onChange={(e) => set({ requester: e.target.value })}><option value="">All requesters</option>{opts.requesters.map((id) => <option key={id} value={id}>{people[id]?.full_name ?? "Unknown"}</option>)}</Select>
          <Select value={f.currency} onChange={(e) => set({ currency: e.target.value })}><option value="">All currencies</option>{opts.currencies.map((c) => <option key={c}>{c}</option>)}</Select>
          <Select value={f.production} onChange={(e) => set({ production: e.target.value })}><option value="">Any production status</option>{Object.entries(STATUS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}</Select>
          <Select value={f.payment} onChange={(e) => set({ payment: e.target.value })}><option value="">Any payment status</option>{opts.payments.map((p) => <option key={p}>{p}</option>)}</Select>
          <Input placeholder="Invoice number" value={f.invoice} onChange={(e) => set({ invoice: e.target.value })} />
          <Select value={group} onChange={(e) => setGroup(e.target.value as GroupKey)} className="font-medium">{GROUPS.map((g) => <option key={g.key} value={g.key}>{g.key ? `Group by ${g.label.toLowerCase()}` : g.label}</option>)}</Select>
        </div>
        {active && <button className="mt-3 flex items-center gap-1 text-xs text-electric" onClick={() => setF(EMPTY)}><X className="h-3 w-3" />Clear filters</button>}
      </Card>

      {loading ? <Skeleton className="h-96" /> : rows.length === 0 ? <Card><EmptyState icon={FileSpreadsheet} title="No approved costs match" body="Rows appear automatically when Probottlers approves a quotation." /></Card> : (
        <Card className="overflow-hidden">
          <div className="max-h-[70vh] overflow-auto scrollbar-thin">
            <table className="w-full text-sm">
              <thead>
                <tr className="table-head">
                  {COLUMNS.map((c, i) => (
                    <th key={c.key} className={cn("whitespace-nowrap px-3 py-2.5", i === 0 && "sticky left-0 z-20 bg-muted", c.type && c.type !== "date" && "text-right")}>
                      <button className="inline-flex items-center gap-1 uppercase" onClick={() => setSort((s) => ({ key: c.key, dir: s.key === c.key ? (s.dir === 1 ? -1 : 1) : 1 }))}>
                        {c.label}{sort.key === c.key && <ArrowDownUp className="h-3 w-3" />}
                      </button>
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody className="divide-y">
                {grouped.map((g) => (
                  <Fragment key={g.key || "all"}>
                    {group && <tr><td colSpan={COLUMNS.length} className="sticky left-0 bg-electric/5 px-3 py-2 text-xs font-semibold text-electric">{GROUPS.find((x) => x.key === group)?.label}: {group === "month" ? monthLabel(g.key) : g.key} <span className="font-normal text-muted-foreground">· {g.rows.length} line(s)</span></td></tr>}
                    {g.rows.map((r) => (
                      <tr key={r.quotation_line_id} className="hover:bg-muted/40">
                        {COLUMNS.map((c, i) => (
                          <td key={c.key} className={cn("whitespace-nowrap px-3 py-2 text-xs", i === 0 && "sticky left-0 z-[1] bg-card font-medium", c.type && c.type !== "date" && "text-right tabular-nums",
                            c.key === "outstanding_balance" && Number(r.outstanding_balance) > 0 && "font-semibold text-urgent", c.key === "item_description" && "max-w-[260px] truncate")}>
                            {i === 0 ? <Link href={`/requests/${r.request_id}?tab=quotations`} className="hover:text-electric">{r.request_number}</Link>
                              : c.key === "payment_status" ? <PaymentBadge status={r.payment_status} /> : cell(r, c.key)}
                          </td>
                        ))}
                      </tr>
                    ))}
                    {group && Object.entries(totalsByCurrency(g.rows)).map(([cur, t]) => <TotalRow key={cur} label={`Subtotal ${cur}`} t={t} cur={cur} />)}
                  </Fragment>
                ))}
                {Object.entries(grand).map(([cur, t]) => <TotalRow key={`g-${cur}`} label={`GRAND TOTAL ${cur}`} t={t} cur={cur} strong />)}
              </tbody>
            </table>
          </div>
          <p className="border-t px-4 py-2 text-[11px] text-muted-foreground">
            Additional charges and request-level invoice/payment amounts are spread across a request&apos;s approved lines in proportion to approved cost, so every column adds up exactly once. Only the live approved quotation version is counted.
          </p>
        </Card>
      )}
    </div>
  );
}
