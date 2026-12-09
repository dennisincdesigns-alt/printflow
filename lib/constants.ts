import type { AppRole, ChargeType, Priority, ProofStatus, ProofType, QuotationStatus, RequestStatus } from "./types";

export const APP_NAME = "PrintFlow";
export const WELCOME =
  "Welcome to PrintFlow. Manage your printing requests, track production and stay in control of your printing costs.";

export const ROLE_LABEL: Record<AppRole, string> = {
  pb_admin: "Probottlers Administrator",
  pb_requester: "Probottlers Requester",
  pb_finance: "Probottlers Finance",
  pb_inventory: "Probottlers Inventory Manager",
  gf_admin: "Giraffe Administrator",
  gf_production: "Giraffe Production Team",
};

export const PRIORITY: Record<Priority, { label: string; dot: string; chip: string; rank: number; hint: string }> = {
  urgent: { label: "Urgent", dot: "bg-urgent", chip: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30", rank: 0, hint: "Requires immediate attention" },
  high: { label: "High", dot: "bg-orange-500", chip: "bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-500/30", rank: 1, hint: "High-priority production" },
  medium: { label: "Medium", dot: "bg-electric", chip: "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-500/30", rank: 2, hint: "Standard printing request" },
  low: { label: "Low", dot: "bg-slate-400", chip: "bg-slate-100 text-slate-600 ring-slate-200 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-500/30", rank: 3, hint: "Flexible production schedule" },
};

type Tone = "slate" | "blue" | "violet" | "amber" | "cyan" | "emerald" | "red" | "orange";
export const TONE: Record<Tone, string> = {
  slate: "bg-slate-100 text-slate-700 ring-slate-200 dark:bg-slate-500/10 dark:text-slate-300 dark:ring-slate-500/30",
  blue: "bg-blue-50 text-blue-700 ring-blue-200 dark:bg-blue-500/10 dark:text-blue-300 dark:ring-blue-500/30",
  violet: "bg-violet-50 text-violet-700 ring-violet-200 dark:bg-violet-500/10 dark:text-violet-300 dark:ring-violet-500/30",
  amber: "bg-amber-50 text-amber-700 ring-amber-200 dark:bg-amber-500/10 dark:text-amber-300 dark:ring-amber-500/30",
  cyan: "bg-cyan-50 text-cyan-700 ring-cyan-200 dark:bg-cyan-500/10 dark:text-cyan-300 dark:ring-cyan-500/30",
  emerald: "bg-emerald-50 text-emerald-700 ring-emerald-200 dark:bg-emerald-500/10 dark:text-emerald-300 dark:ring-emerald-500/30",
  red: "bg-red-50 text-red-700 ring-red-200 dark:bg-red-500/10 dark:text-red-300 dark:ring-red-500/30",
  orange: "bg-orange-50 text-orange-700 ring-orange-200 dark:bg-orange-500/10 dark:text-orange-300 dark:ring-orange-500/30",
};

export const STATUS: Record<RequestStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "slate" },
  request_submitted: { label: "Request Submitted", tone: "blue" },
  awaiting_quotation: { label: "Awaiting Quotation", tone: "amber" },
  quotation_submitted: { label: "Quotation Submitted", tone: "violet" },
  awaiting_cost_approval: { label: "Awaiting Cost Approval", tone: "violet" },
  quotation_approved: { label: "Quotation Approved", tone: "emerald" },
  awaiting_proof_approval: { label: "Awaiting Proof Approval", tone: "violet" },
  ready_for_production: { label: "Ready for Production", tone: "cyan" },
  ready_for_branding: { label: "Ready for Branding", tone: "cyan" },
  branding_in_progress: { label: "Branding in Progress", tone: "violet" },
  branding_completed: { label: "Branding Done — Awaiting Sign-off", tone: "emerald" },
  printing_in_progress: { label: "Printing in Progress", tone: "blue" },
  finishing: { label: "Finishing", tone: "blue" },
  quality_control: { label: "Quality Control", tone: "cyan" },
  ready_for_dispatch: { label: "Ready for Dispatch", tone: "emerald" },
  partially_delivered: { label: "Partially Delivered", tone: "orange" },
  delivered: { label: "Delivered", tone: "emerald" },
  completed: { label: "Completed", tone: "emerald" },
  on_hold: { label: "On Hold", tone: "amber" },
  cancelled: { label: "Cancelled", tone: "red" },
};

/** Database enum order — used to place any status on a timeline */
export const STATUS_ORDER: RequestStatus[] = [
  "draft", "request_submitted", "awaiting_quotation", "quotation_submitted", "awaiting_cost_approval", "quotation_approved",
  "awaiting_proof_approval", "ready_for_production", "ready_for_branding", "printing_in_progress", "branding_in_progress",
  "finishing", "quality_control", "ready_for_dispatch", "partially_delivered", "delivered", "branding_completed", "completed",
  "on_hold", "cancelled",
];
const QUOTE_STEPS: RequestStatus[] = ["request_submitted", "awaiting_quotation", "quotation_submitted", "awaiting_cost_approval", "quotation_approved"];
export const PRINT_STEPS: RequestStatus[] = ["ready_for_production", "printing_in_progress", "finishing", "quality_control", "ready_for_dispatch", "partially_delivered", "delivered"];
export const BRANDING_STEPS: RequestStatus[] = ["ready_for_branding", "branding_in_progress", "branding_completed"];

/** Timeline steps for a request: only the stages that apply to its kinds of items */
export function timelineFor(hasPrint: boolean, hasBranding: boolean): RequestStatus[] {
  const steps = [...QUOTE_STEPS, ...(hasPrint || !hasBranding ? PRINT_STEPS : []), ...(hasBranding ? BRANDING_STEPS : []), "completed" as RequestStatus];
  return steps.sort((a, b) => STATUS_ORDER.indexOf(a) - STATUS_ORDER.indexOf(b));
}
export const PRODUCTION_STAGES: RequestStatus[] = [
  "ready_for_production", "printing_in_progress", "finishing", "quality_control", "ready_for_dispatch",
];
export const ACTIVE_EXCLUDED: RequestStatus[] = ["draft", "completed", "cancelled"];

export const KANBAN_COLUMNS: { key: string; label: string; statuses: RequestStatus[]; dropTarget?: RequestStatus; accent: string }[] = [
  { key: "new", label: "New Requests", statuses: ["request_submitted"], accent: "#2563EB" },
  { key: "quote", label: "Awaiting Quotation", statuses: ["awaiting_quotation"], dropTarget: "awaiting_quotation", accent: "#F59E0B" },
  { key: "approval", label: "Awaiting Approval", statuses: ["quotation_submitted", "awaiting_cost_approval", "quotation_approved", "awaiting_proof_approval"], accent: "#F97316" },
  { key: "ready", label: "Ready for Production", statuses: ["ready_for_production"], dropTarget: "ready_for_production", accent: "#06B6D4" },
  { key: "branding", label: "Ready for Branding", statuses: ["ready_for_branding"], dropTarget: "ready_for_branding", accent: "#8B5CF6" },
  { key: "production", label: "In Production / Branding", statuses: ["printing_in_progress", "branding_in_progress", "finishing"], dropTarget: "printing_in_progress", accent: "#2563EB" },
  { key: "qc", label: "Quality Control", statuses: ["quality_control"], dropTarget: "quality_control", accent: "#0EA5E9" },
  { key: "delivery", label: "Delivery / Sign-off", statuses: ["ready_for_dispatch", "partially_delivered", "delivered", "branding_completed"], dropTarget: "ready_for_dispatch", accent: "#10B981" },
  { key: "done", label: "Completed", statuses: ["completed"], accent: "#10B981" },
];

export const QUOTE_STATUS: Record<QuotationStatus, { label: string; tone: Tone }> = {
  draft: { label: "Draft", tone: "slate" },
  submitted: { label: "Awaiting Approval", tone: "violet" },
  approved: { label: "Approved", tone: "emerald" },
  partially_approved: { label: "Partially Approved", tone: "emerald" },
  rejected: { label: "Rejected", tone: "red" },
  revision_requested: { label: "Revision Requested", tone: "amber" },
  superseded: { label: "Superseded", tone: "slate" },
};

export const PROOF_STATUS: Record<ProofStatus, { label: string; tone: Tone }> = {
  pending: { label: "Awaiting Review", tone: "violet" },
  approved: { label: "Approved", tone: "emerald" },
  rejected: { label: "Rejected", tone: "red" },
  changes_requested: { label: "Corrections Requested", tone: "amber" },
  superseded: { label: "Superseded", tone: "slate" },
};

export const PROOF_TYPE: Record<ProofType, string> = {
  digital_proof: "Digital Print Proof",
  sample_photo: "Sample Printing Photograph",
  material_sample: "Material Sample",
  colour_proof: "Colour Proof",
  production_mockup: "Production Mockup",
};

export const CHARGE_TYPE: Record<ChargeType, string> = {
  transportation: "Transportation",
  installation: "Installation",
  artwork_setup: "Artwork Setup",
  printing_setup: "Printing Setup",
  finishing: "Finishing",
  other: "Other Additional Charges",
};

export const PAYMENT_STATUS_TONE: Record<string, Tone> = {
  "Not Invoiced": "slate", Unpaid: "amber", "Partially Paid": "blue", "Fully Paid": "emerald",
  Overdue: "red", Disputed: "orange", Rejected: "red", Void: "slate",
};

export const BRANDING_STAGE_INFO: Record<"ready_for_branding" | "branding_in_progress" | "branding_completed", { label: string; hint: string }> = {
  ready_for_branding: { label: "Ready for Branding", hint: "Approved and booked — waiting for the vehicle or asset" },
  branding_in_progress: { label: "Branding in Progress", hint: "Giraffe is applying the branding" },
  branding_completed: { label: "Branding Completed", hint: "Done — waiting for Probottlers to sign off" },
};

/**
 * Wording for the branding-job form per category. All of them store into the same
 * columns: ref -> vehicle_registration, desc -> vehicle_description, site -> branding_site.
 */
export interface BrandingFields {
  kind: string; refLabel: string; refPlaceholder: string; descLabel: string; descPlaceholder: string;
  siteLabel: string; sitePlaceholder: string; siteRequired: boolean; dateLabel: string; photosLabel: string;
  jobPlaceholder: string; requirementsPlaceholder: string; doneNote: string;
}
const BRANDING_FIELDS: Record<string, BrandingFields> = {
  "Vehicle Branding": {
    kind: "Vehicle branding", refLabel: "Vehicle registration", refPlaceholder: "e.g. AEZ 1234",
    descLabel: "Vehicle make & model", descPlaceholder: "e.g. Isuzu NPR 4-ton, white",
    siteLabel: "Where will the branding be done?", sitePlaceholder: "e.g. Harare depot, Giraffe workshop", siteRequired: false,
    dateLabel: "Preferred branding date", photosLabel: "Photos of the vehicle", jobPlaceholder: "e.g. Delivery truck full wrap",
    requirementsPlaceholder: "Full wrap, doors and tailgate only, remove old decals…", doneNote: "e.g. Full wrap applied, vehicle released to driver",
  },
  Billboards: {
    kind: "Billboard", refLabel: "Billboard site reference / number", refPlaceholder: "e.g. HRE-BB-014",
    descLabel: "Billboard size & type", descPlaceholder: "e.g. 12m × 3m, backlit, double-sided",
    siteLabel: "Billboard location", sitePlaceholder: "e.g. Samora Machel Ave & 2nd St, Harare (facing east)", siteRequired: true,
    dateLabel: "Flighting / installation date", photosLabel: "Photos of the billboard site", jobPlaceholder: "e.g. Fizzi summer billboard flighting",
    requirementsPlaceholder: "Flighting period, lighting, removal of current skin, access arrangements…", doneNote: "e.g. Skin installed and lit, photos attached",
  },
  Signage: {
    kind: "Signage", refLabel: "Type of sign", refPlaceholder: "e.g. Shopfront fascia, pylon, wall sign, directional",
    descLabel: "Size, material & quantity of signs", descPlaceholder: "e.g. 2 × fascia 3m × 0.8m, ACM with vinyl",
    siteLabel: "Installation location (where the signage must be installed)", sitePlaceholder: "Outlet / building name, street address, town", siteRequired: true,
    dateLabel: "Preferred installation date", photosLabel: "Photos of the installation site", jobPlaceholder: "e.g. St Clairs outlet fascia signage",
    requirementsPlaceholder: "Mounting height, wall type, power for lit signs, site contact person & phone, removal of old sign…", doneNote: "e.g. Signs installed and secured, site cleaned",
  },
};
const GENERIC_BRANDING: BrandingFields = {
  kind: "Branding", refLabel: "Asset reference", refPlaceholder: "e.g. asset or site number",
  descLabel: "Asset description & size", descPlaceholder: "What is being branded",
  siteLabel: "Where will the branding be done?", sitePlaceholder: "Site, depot or address", siteRequired: false,
  dateLabel: "Preferred branding date", photosLabel: "Photos of the asset / site", jobPlaceholder: "e.g. Branding job",
  requirementsPlaceholder: "What needs to be done…", doneNote: "e.g. Branding completed, photos attached",
};
export function brandingFields(categoryName?: string | null): BrandingFields {
  return (categoryName && BRANDING_FIELDS[categoryName]) || GENERIC_BRANDING;
}

export const MOVEMENT_LABEL: Record<string, { label: string; tone: "emerald" | "blue" | "amber" | "violet" }> = {
  opening: { label: "Opening stock", tone: "violet" },
  received: { label: "Received", tone: "emerald" },
  distributed: { label: "Distributed", tone: "blue" },
  adjustment: { label: "Stock count", tone: "amber" },
};
export const DESTINATION_TYPES = [
  { value: "outlet", label: "Outlet / retailer" }, { value: "branch", label: "Probottlers branch" }, { value: "depot", label: "Depot / warehouse" },
  { value: "event", label: "Event / activation" }, { value: "staff", label: "Staff member / rep" }, { value: "customer", label: "Customer" },
  { value: "other", label: "Other" },
];

export const UNITS = ["units", "sheets", "rolls", "sets", "metres", "sqm", "packs", "boxes", "pairs"];
export const DIM_UNITS = ["mm", "cm", "m"] as const;

export const ACCEPTED_FILES =
  ".pdf,.png,.jpg,.jpeg,.webp,.gif,.tif,.tiff,.ai,.eps,.psd,.svg,.indd,.cdr,.zip,.xlsx,.xls,.csv,.docx,.doc";
