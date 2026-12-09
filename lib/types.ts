// Domain types mirroring the Supabase schema (supabase/migrations).
export type CompanyKind = "probottlers" | "giraffe";
export type AppRole = "pb_admin" | "pb_requester" | "pb_finance" | "pb_inventory" | "gf_admin" | "gf_production";
export type Priority = "urgent" | "high" | "medium" | "low";
export type Visibility = "shared" | "probottlers_internal" | "giraffe_internal";
export type RequestStatus =
  | "draft" | "request_submitted" | "awaiting_quotation" | "quotation_submitted" | "awaiting_cost_approval"
  | "quotation_approved" | "awaiting_proof_approval" | "ready_for_production" | "ready_for_branding" | "printing_in_progress"
  | "branding_in_progress" | "finishing" | "quality_control" | "ready_for_dispatch" | "partially_delivered" | "delivered"
  | "branding_completed" | "completed" | "on_hold" | "cancelled";
export type JobType = "print" | "branding";
export type QuotationStatus = "draft" | "submitted" | "approved" | "partially_approved" | "rejected" | "revision_requested" | "superseded";
export type ProofStatus = "pending" | "approved" | "rejected" | "changes_requested" | "superseded";
export type ProofType = "digital_proof" | "sample_photo" | "material_sample" | "colour_proof" | "production_mockup";
export type ChargeType = "transportation" | "installation" | "artwork_setup" | "printing_setup" | "finishing" | "other";
export type AttachmentKind =
  | "artwork" | "reference" | "quotation_pdf" | "invoice" | "delivery_note" | "delivery_photo"
  | "production_photo" | "payment_proof" | "comment_attachment" | "brand_logo" | "avatar" | "other";

export interface Company { id: string; kind: CompanyKind; name: string; logo_path: string | null }

export interface Profile {
  id: string; company_id: string | null; role: AppRole | null; full_name: string; email: string;
  job_title: string | null; phone: string | null; avatar_path: string | null; is_active: boolean; created_at: string;
  company?: Company | null;
}

export interface Brand { id: string; name: string; color: string; logo_path: string | null; is_active: boolean; sort_order: number }
export interface Category { id: string; name: string; is_active: boolean; sort_order: number; job_type: JobType }
export interface Currency { code: string; name: string; symbol: string; decimals: number; is_active: boolean }
export interface TaxRate { id: string; name: string; rate: number; currency: string | null; is_default: boolean; is_active: boolean }

export interface PrintingRequest {
  id: string; request_number: string; title: string; brand_id: string | null; department: string | null;
  requested_by: string; requested_at: string; required_by: string | null; priority: Priority; campaign: string | null;
  delivery_location: string | null; instructions: string | null; status: RequestStatus; assigned_to: string | null;
  quoted_currency: string | null; is_archived: boolean; is_template: boolean; template_name: string | null;
  recurrence: string | null; close_reason: string | null; submitted_at: string | null; completed_at: string | null;
  created_at: string; updated_at: string; hold_from_status: RequestStatus | null;
}

export interface RequestOverview extends Omit<PrintingRequest, "instructions" | "quoted_currency" | "recurrence" | "close_reason" | "hold_from_status"> {
  brand_name: string | null; brand_color: string | null; brand_logo: string | null;
  requester_name: string | null; assignee_name: string | null;
  item_count: number; qty_required: number; qty_printed: number; qty_qc_passed: number; qty_rejected: number;
  qty_delivered: number; qty_accepted: number; qty_outstanding: number;
  production_pct: number; delivery_pct: number; categories: string[] | null;
  approved_quotation_id: string | null; approved_total: number | null; approved_currency: string | null; quote_number: string | null;
  open_quote_status: QuotationStatus | null; open_quote_total: number | null; open_quote_currency: string | null;
  comment_count: number; unread_count: number; is_overdue: boolean; days_to_deadline: number | null;
  last_delivery_date: string | null; is_favourite: boolean; branding_count: number; print_count: number;
}

export interface RequestItem {
  id: string; request_id: string; line_no: number; name: string; description: string | null; brand_id: string | null;
  category_id: string | null; quantity_required: number; uom: string; width: number | null; height: number | null;
  dim_unit: "mm" | "cm" | "m" | null; material: string | null; print_method: string | null; colour_spec: string | null;
  finishing: string | null; lamination: string | null; installation: string | null; special_instructions: string | null;
  proof_required: boolean; status: RequestStatus; production_stage: RequestStatus; is_cancelled: boolean;
  assigned_to: string | null; qty_printed: number; qty_qc_passed: number; qty_rejected: number; qty_ready_dispatch: number;
  qty_delivered: number; qty_accepted: number; qty_closed: number; closed_reason: string | null;
  job_type: JobType; vehicle_registration: string | null; vehicle_description: string | null; branding_site: string | null;
  scheduled_for: string | null; signed_off_at: string | null; signed_off_by: string | null; sign_off_note: string | null;
  inventory_item_id: string | null; track_inventory: boolean;
}

export interface InventoryItem {
  id: string; sku: string; name: string; brand_id: string | null; category_id: string | null; uom: string; description: string | null;
  location: string | null; reorder_level: number; on_hand: number; is_active: boolean; created_at: string; updated_at: string;
  brand_name: string | null; brand_color: string | null; category_name: string | null; total_received: number; total_distributed: number;
  last_received_on: string | null; last_distributed_on: string | null; on_order: number; stock_status: "In stock" | "Low stock" | "Out of stock";
}

export interface StockMovement {
  id: string; inventory_item_id: string; movement_type: "opening" | "received" | "distributed" | "adjustment"; quantity: number;
  balance_after: number; request_id: string | null; request_item_id: string | null; distribution_id: string | null; reason: string | null;
  moved_on: string; recorded_by: string | null; created_at: string; item_name: string; sku: string; uom: string; brand_id: string | null;
  brand_name: string | null; distribution_number: string | null; distributed_to: string | null; destination_type: string | null;
  distribution_reference: string | null; request_number: string | null; recorded_by_name: string | null;
}

export interface Attachment {
  id: string; request_id: string | null; item_id: string | null; kind: AttachmentKind; visibility: Visibility;
  bucket: string; storage_path: string; file_name: string; mime_type: string | null; size_bytes: number | null;
  uploaded_by: string; company_id: string; created_at: string;
  comment_id: string | null; production_update_id: string | null; delivery_id: string | null; invoice_id: string | null;
  payment_id: string | null; quotation_id: string | null;
}

export interface ProofVersion {
  id: string; request_id: string; item_id: string; version_no: number; proof_type: ProofType; storage_path: string;
  file_name: string; mime_type: string | null; notes: string | null; status: ProofStatus; uploaded_by: string;
  decided_by: string | null; decided_at: string | null; decision_note: string | null; created_at: string;
}

export interface Pin {
  id: string; proof_version_id: string; x_pct: number; y_pct: number; pin_no: number; body: string;
  author_id: string; company_id: string; is_resolved: boolean; created_at: string;
}

export interface Quotation {
  id: string; request_id: string; quote_number: string; version_no: number; status: QuotationStatus; currency: string;
  notes: string | null; valid_until: string | null; items_subtotal: number; discount_total: number; items_tax_total: number;
  charges_subtotal: number; charges_tax_total: number; grand_total: number; approved_total: number;
  pdf_attachment_id: string | null; supersedes_id: string | null; created_by: string; submitted_at: string | null;
  decided_by: string | null; decided_at: string | null; decision_note: string | null; created_at: string;
}

export interface QuotationLine {
  id: string; quotation_id: string; request_item_id: string; line_no: number; quantity: number; uom: string;
  unit_cost: number; discount: number; tax_rate: number; total_cost: number; net_cost: number; tax_amount: number;
  final_cost: number; est_completion: string | null; remarks: string | null; decision: "pending" | "approved" | "rejected";
}

export interface QuotationCharge {
  id: string; quotation_id: string; charge_type: ChargeType; description: string | null; amount: number;
  tax_rate: number; tax_amount: number; final_amount: number;
}

export interface ProductionUpdate {
  id: string; request_id: string; item_id: string; stage: RequestStatus; qty_printed: number; qty_qc_passed: number;
  qty_rejected: number; qty_ready_dispatch: number; note: string | null; is_challenge: boolean; author_id: string; created_at: string;
}

export interface Comment {
  id: string; request_id: string; item_id: string | null; parent_id: string | null; author_id: string; company_id: string;
  visibility: Visibility; kind: string; body: string; mentions: string[]; is_resolved: boolean; edited_at: string | null; created_at: string;
}

export interface Delivery {
  id: string; request_id: string; delivery_note_number: string; dispatch_date: string; expected_date: string | null;
  actual_date: string | null; location: string | null; remarks: string | null; status: "dispatched" | "received" | "disputed";
  created_by: string; received_by: string | null; received_at: string | null; receipt_feedback: string | null; created_at: string;
  delivery_items?: DeliveryItem[];
}
export interface DeliveryItem {
  id: string; delivery_id: string; item_id: string; qty_delivered: number; qty_accepted: number; qty_damaged: number;
  qty_missing: number; quality_notes: string | null;
}

export interface InvoiceStatus {
  id: string; request_id: string; quotation_id: string | null; invoice_number: string; invoice_date: string;
  po_number: string | null; amount: number; currency: string; due_date: string | null; payment_terms: string | null;
  remarks: string | null; review_status: "accepted" | "pending_review" | "rejected"; exceeds_approved: boolean;
  is_disputed: boolean; dispute_reason: string | null; is_void: boolean; review_note: string | null; created_at: string;
  request_number: string; request_title: string; brand_id: string | null; brand_name: string | null; quote_number: string | null;
  quotation_approved_total: number | null; paid: number; outstanding: number; payment_status: string;
}

export interface Payment {
  id: string; payment_date: string; amount: number; currency: string; reference: string | null; method: string | null;
  notes: string | null; is_void: boolean; void_reason: string | null; recorded_by: string; created_at: string;
  payment_allocations?: { id: string; invoice_id: string; amount: number }[];
}

export interface CostSheetRow {
  quotation_line_id: string; quotation_id: string; request_id: string; request_number: string; date_requested: string;
  brand_id: string | null; brand_name: string | null; campaign: string | null; requested_by: string; requester_name: string | null;
  item_id: string; item_name: string; item_description: string; category_name: string | null; category_id: string | null;
  quantity_required: number; quantity_completed: number; quantity_delivered: number; quantity_accepted: number;
  unit_cost: number; total_cost: number; discount: number; tax_amount: number; additional_charges: number;
  total_approved_cost: number; invoiced_amount: number; amount_paid: number; outstanding_balance: number;
  currency: string; quotation_number: string; invoice_number: string | null; po_number: string | null;
  payment_status: string; production_status: RequestStatus; delivery_status: string; remarks: string | null;
}

export interface FinanceSummary {
  currency: string; total_quoted: number; total_approved: number; total_invoiced: number; total_paid: number;
  outstanding_balance: number; pending_quotation_value: number; approved_not_invoiced: number; this_month_approved: number;
}

export interface Notification {
  id: string; user_id: string; type: string; title: string; body: string | null; request_id: string | null;
  link: string | null; actor_id: string | null; read_at: string | null; created_at: string;
}

export interface ActivityLog {
  id: number; actor_id: string | null; company_id: string | null; request_id: string | null; item_id: string | null;
  entity: string; entity_id: string | null; action: string; from_status: string | null; to_status: string | null;
  details: Record<string, unknown>; visibility: Visibility; created_at: string;
}
