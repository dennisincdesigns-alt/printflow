import type { AppRole, CompanyKind, Profile } from "./types";

// UI-level permission map. The database enforces the same rules with RLS policies,
// guard triggers and role checks in every workflow function — this only decides
// what to show.
export const can = {
  createRequest: (r?: AppRole | null) => r === "pb_admin" || r === "pb_requester" || r === "pb_inventory",
  viewInventory: (r?: AppRole | null) => r === "pb_admin" || r === "pb_inventory",
  manageBrands: (r?: AppRole | null) => r === "pb_admin",
  manageCategories: (r?: AppRole | null) => r === "pb_admin" || r === "gf_admin",
  approveQuotation: (r?: AppRole | null) => r === "pb_admin",
  editPricing: (r?: AppRole | null) => r === "gf_admin",
  approveProof: (r?: AppRole | null) => r === "pb_admin",
  uploadProof: (r?: AppRole | null) => r === "gf_admin" || r === "gf_production",
  recordProduction: (r?: AppRole | null) => r === "gf_admin" || r === "gf_production",
  recordDelivery: (r?: AppRole | null) => r === "gf_admin" || r === "gf_production",
  confirmReceipt: (r: AppRole | null | undefined, isOwner: boolean) => r === "pb_admin" || ((r === "pb_requester" || r === "pb_inventory") && isOwner),
  uploadInvoice: (r?: AppRole | null) => r === "gf_admin",
  recordPayment: (r?: AppRole | null) => r === "pb_admin" || r === "pb_finance",
  reviewInvoice: (r?: AppRole | null) => r === "pb_admin",
  viewFinance: (r?: AppRole | null) => r === "pb_admin" || r === "pb_finance" || r === "gf_admin",
  viewQuotations: (r?: AppRole | null) => r === "pb_admin" || r === "pb_finance" || r === "gf_admin" || r === "pb_requester" || r === "pb_inventory",
  manageTeam: (r?: AppRole | null) => r === "pb_admin" || r === "gf_admin",
  assignProduction: (r?: AppRole | null) => r === "gf_admin",
  holdRequest: (r?: AppRole | null) => r === "pb_admin" || r === "gf_admin",
  closeBalance: (r?: AppRole | null) => r === "pb_admin",
  viewAudit: (r?: AppRole | null) => r === "pb_admin" || r === "gf_admin",
  manageSettings: (r?: AppRole | null) => r === "pb_admin" || r === "gf_admin",
};

export function companyOf(role?: AppRole | null): CompanyKind | null {
  if (!role) return null;
  return role.startsWith("pb_") ? "probottlers" : "giraffe";
}

export function isPb(p?: Pick<Profile, "role"> | null) {
  return companyOf(p?.role) === "probottlers";
}
export function isGf(p?: Pick<Profile, "role"> | null) {
  return companyOf(p?.role) === "giraffe";
}

export const ROLES_BY_COMPANY: Record<CompanyKind, AppRole[]> = {
  probottlers: ["pb_admin", "pb_requester", "pb_finance", "pb_inventory"],
  giraffe: ["gf_admin", "gf_production"],
};
