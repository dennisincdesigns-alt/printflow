/**
 * PrintFlow demonstration data.
 *
 *   npm run seed:demo
 *
 * Creates clearly-labelled DEMO users (…@demo.printflow.test) and DEMO requests by
 * signing in as each user and calling the same workflow functions the app uses, so
 * every permission rule is exercised. Safe to re-run: existing demo users are reused,
 * and requests are only created when no "[DEMO]" requests exist yet.
 *
 * Requires .env.local with NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY,
 * SUPABASE_SERVICE_ROLE_KEY. Optional DEMO_PASSWORD (default below).
 */
import { config } from "dotenv";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

config({ path: ".env.local" });
config();

const URL = process.env.NEXT_PUBLIC_SUPABASE_URL!;
const ANON = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
const SERVICE = process.env.SUPABASE_SERVICE_ROLE_KEY!;
const PASSWORD = process.env.DEMO_PASSWORD ?? "PrintFlow-Demo-2026!";
if (!URL || !ANON || !SERVICE) throw new Error("Set NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY");

const admin = createClient(URL, SERVICE, { auth: { persistSession: false, autoRefreshToken: false } });

const USERS = [
  { key: "pbAdmin", email: "admin@demo.printflow.test", name: "Tariro Moyo (Demo)", role: "pb_admin", company: "probottlers" },
  { key: "pbReq", email: "marketing@demo.printflow.test", name: "Rudo Chikore (Demo)", role: "pb_requester", company: "probottlers" },
  { key: "pbFin", email: "finance@demo.printflow.test", name: "Farai Ndlovu (Demo)", role: "pb_finance", company: "probottlers" },
  { key: "gfAdmin", email: "giraffe.admin@demo.printflow.test", name: "Gugu Sibanda (Demo)", role: "gf_admin", company: "giraffe" },
  { key: "gfProd", email: "production@demo.printflow.test", name: "Peter Banda (Demo)", role: "gf_production", company: "giraffe" },
] as const;
type Key = (typeof USERS)[number]["key"];

function must<T>(r: { data: T; error: unknown }, label: string): T {
  if (r.error) throw new Error(`${label}: ${(r.error as { message: string }).message}`);
  return r.data;
}
const day = (n: number) => { const d = new Date(Date.now() + n * 86400000); return d.toISOString().slice(0, 10); };

async function ensureUsers() {
  const { data: companies } = await admin.from("companies").select("id, kind");
  const companyId = Object.fromEntries((companies ?? []).map((c) => [c.kind, c.id]));
  for (const u of USERS) {
    const { data: existing } = await admin.from("profiles").select("id").eq("email", u.email).maybeSingle();
    if (existing) continue;
    await admin.from("invitations").insert({ email: u.email, full_name: u.name, role: u.role, company_id: companyId[u.company] });
    must(await admin.auth.admin.createUser({ email: u.email, password: PASSWORD, email_confirm: true, user_metadata: { full_name: u.name } }), `create ${u.email}`);
    console.log("  user", u.email);
  }
}

async function signIn(): Promise<Record<Key, SupabaseClient & { uid: string }>> {
  const out = {} as Record<Key, SupabaseClient & { uid: string }>;
  for (const u of USERS) {
    const c = createClient(URL, ANON, { auth: { persistSession: false, autoRefreshToken: false } });
    const { data, error } = await c.auth.signInWithPassword({ email: u.email, password: PASSWORD });
    if (error) throw new Error(`sign in ${u.email}: ${error.message}`);
    out[u.key] = Object.assign(c, { uid: data.user!.id });
  }
  return out;
}

const SVG_PROOF = (title: string, color: string) => `<svg xmlns="http://www.w3.org/2000/svg" width="1200" height="800" viewBox="0 0 1200 800">
<rect width="1200" height="800" fill="#F8FAFC"/><rect x="60" y="60" width="1080" height="680" rx="32" fill="${color}"/>
<circle cx="930" cy="400" r="210" fill="#ffffff" opacity="0.18"/><text x="120" y="220" font-family="Arial" font-size="40" fill="#ffffff" opacity="0.8">DEMO PRINT PROOF</text>
<text x="120" y="330" font-family="Arial" font-weight="bold" font-size="84" fill="#ffffff">${title}</text>
<text x="120" y="640" font-family="Arial" font-size="30" fill="#ffffff" opacity="0.85">A2 · 420 × 594 mm · CMYK · 170gsm gloss</text></svg>`;

async function main() {
  console.log("PrintFlow demo seed");
  await ensureUsers();
  const u = await signIn();
  const { count } = await admin.from("printing_requests").select("id", { count: "exact", head: true }).like("title", "[DEMO]%");
  if (count) { console.log(`  ${count} demo requests already exist — skipping request creation.`); return; }

  const { data: brands } = await admin.from("brands").select("id, name");
  const { data: cats } = await admin.from("print_categories").select("id, name");
  const brand = (n: string) => brands!.find((b) => b.name === n)!.id;
  const cat = (n: string) => cats!.find((c) => c.name === n)!.id;

  async function request(who: SupabaseClient & { uid: string }, r: Record<string, unknown>, items: Record<string, unknown>[], submit = true) {
    const req = must(await who.from("printing_requests").insert({ ...r, requested_by: who.uid }).select("id, request_number").single(), "request");
    for (const it of items) must(await who.from("request_items").insert({ request_id: req.id, ...it }), "item");
    if (submit) must(await who.rpc("submit_request", { p_request: req.id }), "submit");
    console.log("  ", req.request_number, r.title);
    return req.id as string;
  }
  async function quote(reqId: string, currency: string, prices: number[], charges: { charge_type: string; amount: number; description?: string }[] = [], submit = true) {
    const qid = must(await u.gfAdmin.rpc("create_quotation", { p_request: reqId, p_currency: currency }), "create quote") as string;
    const { data: lines } = await u.gfAdmin.from("quotation_lines").select("id, line_no").eq("quotation_id", qid).order("line_no");
    for (const [i, l] of (lines ?? []).entries()) must(await u.gfAdmin.from("quotation_lines").update({ unit_cost: prices[i] ?? prices[0], est_completion: day(7 + i) }).eq("id", l.id), "price");
    for (const c of charges) must(await u.gfAdmin.from("quotation_charges").insert({ quotation_id: qid, tax_rate: 0.155, ...c }), "charge");
    if (submit) must(await u.gfAdmin.rpc("submit_quotation", { p_quote: qid }), "submit quote");
    return qid;
  }
  const approve = async (qid: string) => must(await u.pbAdmin.rpc("decide_quotation", { p_quote: qid, p_action: "approve", p_lines: null, p_note: "Approved — demo" }), "approve");
  const items = async (reqId: string) => (await admin.from("request_items").select("id, name, quantity_required, proof_required").eq("request_id", reqId).order("line_no")).data!;
  async function proof(reqId: string, itemId: string, title: string, color: string, approveIt: boolean) {
    const path = `requests/${reqId}/${crypto.randomUUID()}/demo-proof.svg`;
    must(await u.gfProd.storage.from("printflow-files").upload(path, new Blob([SVG_PROOF(title, color)], { type: "image/svg+xml" }), { contentType: "image/svg+xml" }), "upload proof");
    const pv = must(await u.gfProd.from("proof_versions").insert({ request_id: reqId, item_id: itemId, storage_path: path, file_name: "demo-proof.svg", mime_type: "image/svg+xml", notes: "Demo proof" }).select("id").single(), "proof");
    if (approveIt) must(await u.pbAdmin.rpc("decide_proof", { p_proof: pv.id, p_decision: "approved", p_note: null }), "approve proof");
    return pv.id as string;
  }
  const progress = async (itemId: string, stage: string, printed: number, qc: number, rej: number, ready: number, note?: string) =>
    must(await u.gfProd.rpc("record_production_progress", { p_item: itemId, p_stage: stage, p_printed: printed, p_qc_passed: qc, p_rejected: rej, p_ready: ready, p_note: note ?? null, p_is_challenge: false }), "progress");
  const comment = async (who: SupabaseClient, reqId: string, body: string, visibility = "shared") => must(await who.from("comments").insert({ request_id: reqId, body, visibility, author_id: (who as unknown as { uid: string }).uid, company_id: null }), "comment");

  // 1. Completed, invoiced and fully paid (USD)
  const r1 = await request(u.pbReq, { title: "[DEMO] Fizzi summer activation POS", brand_id: brand("Fizzi"), required_by: day(5), priority: "high", campaign: "Fizzi Summer 2026", delivery_location: "Harare depot", department: "Marketing" },
    [{ name: "A2 Posters", quantity_required: 500, uom: "units", category_id: cat("Posters"), width: 420, height: 594, dim_unit: "mm", material: "170gsm gloss", colour_spec: "CMYK", proof_required: true },
     { name: "Wobblers", quantity_required: 1000, uom: "units", category_id: cat("Wobblers"), material: "PVC 0.5mm", proof_required: false }]);
  await comment(u.pbReq, r1, "Please prioritise the Fizzi posters. They are required for Friday's activation.");
  await comment(u.gfAdmin, r1, "Confirmed. Printing has started, and the posters are expected to be ready on Thursday.");
  const q1 = await quote(r1, "USD", [2.2, 0.35], [{ charge_type: "transportation", amount: 40, description: "Delivery to Harare depot" }]);
  await approve(q1);
  const i1 = await items(r1);
  await proof(r1, i1[0]!.id, "FIZZI SUMMER", "#EF4444", true);
  await progress(i1[0]!.id, "ready_for_dispatch", 520, 500, 20, 500, "20 rejected for colour banding");
  await progress(i1[1]!.id, "ready_for_dispatch", 1000, 1000, 0, 1000);
  const d1 = must(await u.gfProd.rpc("create_delivery", { p_request: r1, p_note_number: "DN-DEMO-001", p_dispatch_date: day(-1), p_expected_date: day(0), p_location: null, p_remarks: "Demo delivery",
    p_items: i1.map((i) => ({ item_id: i.id, qty: i.quantity_required })) }), "delivery") as string;
  must(await u.pbReq.rpc("confirm_delivery_receipt", { p_delivery: d1, p_items: [], p_feedback: "All received in good condition", p_actual_date: day(0) }), "receipt");
  const total1 = (await admin.from("quotations").select("approved_total").eq("id", q1).single()).data!.approved_total;
  const inv1 = must(await u.gfAdmin.from("invoices").insert({ request_id: r1, invoice_number: "GIR-DEMO-1001", invoice_date: day(0), po_number: "PO-DEMO-77", amount: total1, currency: "USD", due_date: day(30), payment_terms: "30 days", created_by: u.gfAdmin.uid }).select("id").single(), "invoice");
  must(await u.pbFin.rpc("record_payment", { p_date: day(0), p_amount: total1, p_currency: "USD", p_reference: "EFT-DEMO-1", p_method: "Bank transfer", p_notes: "Demo payment", p_allocations: [{ invoice_id: inv1.id, amount: total1 }] }), "payment");

  // 2. Partially delivered, partially paid (USD)
  const r2 = await request(u.pbReq, { title: "[DEMO] St Clairs shelf strips — Q4 range", brand_id: brand("St Clairs"), required_by: day(9), priority: "medium", campaign: "Q4 Shelf Refresh", delivery_location: "Bulawayo branch" },
    [{ name: "Shelf strips 1000×40", quantity_required: 1200, uom: "units", category_id: cat("Shelf Strips"), width: 1000, height: 40, dim_unit: "mm", material: "PVC", proof_required: false }]);
  const q2 = await quote(r2, "USD", [0.85], [{ charge_type: "printing_setup", amount: 60 }]);
  await approve(q2);
  const i2 = await items(r2);
  await progress(i2[0]!.id, "ready_for_dispatch", 800, 780, 20, 600, "First run complete");
  must(await u.gfProd.rpc("create_delivery", { p_request: r2, p_note_number: "DN-DEMO-002", p_dispatch_date: day(0), p_expected_date: day(1), p_location: null, p_remarks: null, p_items: [{ item_id: i2[0]!.id, qty: 600 }] }), "delivery 2");
  const inv2 = must(await u.gfAdmin.from("invoices").insert({ request_id: r2, invoice_number: "GIR-DEMO-1002", invoice_date: day(0), amount: 500, currency: "USD", due_date: day(14), payment_terms: "14 days", created_by: u.gfAdmin.uid }).select("id").single(), "invoice 2");
  must(await u.pbFin.rpc("record_payment", { p_date: day(0), p_amount: 200, p_currency: "USD", p_reference: "EFT-DEMO-2", p_method: "RTGS", p_notes: null, p_allocations: [{ invoice_id: inv2.id, amount: 200 }] }), "payment 2");

  // 3. In production with approved proof (USD)
  const r3 = await request(u.pbAdmin, { title: "[DEMO] Juice2Go pull-up banners", brand_id: brand("Juice2Go"), required_by: day(12), priority: "medium", campaign: "Back to School", delivery_location: "Harare depot" },
    [{ name: "Pull-up banners 850×2000", quantity_required: 12, uom: "units", category_id: cat("Pull-Up Banners"), width: 850, height: 2000, dim_unit: "mm", material: "Blockout PET", proof_required: true }]);
  const q3 = await quote(r3, "USD", [95]);
  await approve(q3);
  const i3 = await items(r3);
  await proof(r3, i3[0]!.id, "JUICE2GO", "#F97316", true);
  await progress(i3[0]!.id, "printing_in_progress", 6, 0, 0, 0, "Half the run printed");

  // 4. Quotation awaiting approval (ZiG)
  const r4 = await request(u.pbReq, { title: "[DEMO] H2GO cooler box branding", brand_id: brand("H2GO"), required_by: day(20), priority: "low", campaign: "Hydration Drive", delivery_location: "Mutare outlets" },
    [{ name: "Cooler box wraps", quantity_required: 40, uom: "units", category_id: cat("Cooler Box Branding"), material: "Vinyl", installation: "Installed on site", proof_required: true }]);
  await quote(r4, "ZiG", [1450], [{ charge_type: "installation", amount: 3000, description: "On-site application" }]);

  // 5. Urgent and overdue, awaiting quotation
  await request(u.pbAdmin, { title: "[DEMO] Activ8 sports event banners", brand_id: brand("Activ8"), required_by: day(-1), priority: "urgent", campaign: "Activ8 Marathon", delivery_location: "National Sports Stadium" },
    [{ name: "PVC banners 3×1m", quantity_required: 20, uom: "units", category_id: cat("Banners"), width: 3, height: 1, dim_unit: "m", proof_required: true },
     { name: "Feather flags", quantity_required: 10, uom: "units", category_id: cat("Flags"), proof_required: true }]);

  // 6. Awaiting proof approval, with a pinned comment
  const r6 = await request(u.pbAdmin, { title: "[DEMO] Corporate business cards", brand_id: brand("Probottlers Corporate / Internal"), required_by: day(6), priority: "medium", delivery_location: "Head office" },
    [{ name: "Business cards — sales team", quantity_required: 2000, uom: "units", category_id: cat("Business Cards"), width: 90, height: 55, dim_unit: "mm", material: "350gsm matt", lamination: "Matt", proof_required: true }]);
  const q6 = await quote(r6, "USD", [0.06]);
  await approve(q6);
  const i6 = await items(r6);
  const pv6 = await proof(r6, i6[0]!.id, "PROBOTTLERS", "#0F172A", false);
  must(await u.pbReq.from("pinned_feedback").insert({ proof_version_id: pv6, x_pct: 42, y_pct: 38, body: "Please adjust the blue colour to match the approved brand guidelines." }), "pin");

  // 7. Draft
  await request(u.pbReq, { title: "[DEMO] Ballyhouse branded merchandise", brand_id: brand("Ballyhouse"), required_by: day(30), priority: "low", campaign: "Festive season" },
    [{ name: "Branded caps", quantity_required: 150, uom: "units", category_id: cat("Caps"), proof_required: true }], false);

  console.log("\nDone. Demo users (password:", PASSWORD + "):");
  USERS.forEach((x) => console.log(`  ${x.role.padEnd(14)} ${x.email}`));
}

main().catch((e) => { console.error(e); process.exit(1); });
