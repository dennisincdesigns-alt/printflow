import type { RequestOverview, RequestStatus } from "./types";

export const QUICK_FILTERS: { key: string; label: string; test: (r: RequestOverview) => boolean }[] = [
  { key: "all", label: "All", test: (r) => r.status !== "draft" },
  { key: "active", label: "Active", test: (r) => !["draft", "completed", "cancelled"].includes(r.status) },
  { key: "awaiting_quotation", label: "Awaiting Quotation", test: (r) => ["request_submitted", "awaiting_quotation"].includes(r.status) },
  { key: "awaiting_approval", label: "Awaiting Approval", test: (r) => ["quotation_submitted", "awaiting_cost_approval"].includes(r.status) },
  { key: "in_progress", label: "Printing in Progress", test: (r) => ["ready_for_production", "printing_in_progress", "finishing", "quality_control"].includes(r.status) },
  { key: "branding", label: "Ready for Branding", test: (r) => r.status === "ready_for_branding" },
  { key: "branding_active", label: "Branding in Progress", test: (r) => r.status === "branding_in_progress" },
  { key: "sign_off", label: "Awaiting Sign-off", test: (r) => r.status === "branding_completed" },
  { key: "ready", label: "Ready for Delivery", test: (r) => r.status === "ready_for_dispatch" },
  { key: "partial", label: "Partially Completed", test: (r) => ["partially_delivered", "delivered"].includes(r.status) },
  { key: "completed", label: "Completed", test: (r) => r.status === "completed" },
  { key: "overdue", label: "Overdue", test: (r) => r.is_overdue },
  { key: "on_hold", label: "On Hold", test: (r) => r.status === "on_hold" },
  { key: "cancelled", label: "Cancelled", test: (r) => r.status === "cancelled" },
  { key: "drafts", label: "Drafts", test: (r) => r.status === "draft" && !r.is_template },
  { key: "favourites", label: "Favourites", test: (r) => r.is_favourite },
];

export interface RequestFilterState {
  quick: string; search: string; brand: string; priority: string; status: RequestStatus | ""; archived: boolean;
  sort: "urgency" | "deadline" | "newest" | "number";
}

export const DEFAULT_FILTERS: RequestFilterState = { quick: "all", search: "", brand: "", priority: "", status: "", archived: false, sort: "urgency" };

const PRI_RANK = { urgent: 0, high: 1, medium: 2, low: 3 } as const;

export function applyFilters(rows: RequestOverview[], f: RequestFilterState) {
  const quick = QUICK_FILTERS.find((q) => q.key === f.quick) ?? QUICK_FILTERS[0]!;
  const s = f.search.trim().toLowerCase();
  const out = rows.filter((r) =>
    !r.is_template &&
    (f.archived ? r.is_archived : !r.is_archived || f.quick === "completed") &&
    quick.test(r) &&
    (!f.brand || r.brand_id === f.brand) &&
    (!f.priority || r.priority === f.priority) &&
    (!f.status || r.status === f.status) &&
    (!s || [r.request_number, r.title, r.campaign, r.brand_name, r.requester_name, ...(r.categories ?? [])].some((v) => v?.toLowerCase().includes(s))),
  );
  return sortRequests(out, f.sort);
}

export function sortRequests(rows: RequestOverview[], sort: RequestFilterState["sort"]) {
  const deadline = (r: RequestOverview) => (r.required_by ? Date.parse(r.required_by) : Infinity);
  return [...rows].sort((a, b) => {
    if (sort === "newest") return b.created_at.localeCompare(a.created_at);
    if (sort === "number") return b.request_number.localeCompare(a.request_number);
    if (sort === "deadline") return deadline(a) - deadline(b);
    // urgency: overdue first, then priority, then deadline
    const closedA = ["completed", "cancelled"].includes(a.status) ? 1 : 0;
    const closedB = ["completed", "cancelled"].includes(b.status) ? 1 : 0;
    return closedA - closedB || Number(b.is_overdue) - Number(a.is_overdue) || PRI_RANK[a.priority] - PRI_RANK[b.priority] || deadline(a) - deadline(b);
  });
}

export function filtersFromParams(p: URLSearchParams): RequestFilterState {
  return {
    quick: p.get("filter") ?? DEFAULT_FILTERS.quick,
    search: p.get("q") ?? "",
    brand: p.get("brand") ?? "",
    priority: p.get("priority") ?? "",
    status: (p.get("status") as RequestStatus) ?? "",
    archived: p.get("archived") === "1",
    sort: (p.get("sort") as RequestFilterState["sort"]) ?? "urgency",
  };
}
