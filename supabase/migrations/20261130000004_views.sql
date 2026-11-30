-- =====================================================================
-- PrintFlow 0004: reporting views (security_invoker => caller's RLS applies)
-- =====================================================================

-- One row per request with progress, money and counters for lists, boards, dashboards
create or replace view v_request_overview with (security_invoker = true) as
select
  r.id, r.request_number, r.title, r.brand_id, r.department, r.requested_by, r.requested_at, r.required_by,
  r.priority, r.campaign, r.delivery_location, r.status, r.assigned_to, r.is_archived, r.is_template,
  r.template_name, r.submitted_at, r.completed_at, r.created_at, r.updated_at,
  b.name  as brand_name, b.color as brand_color, b.logo_path as brand_logo,
  rp.full_name as requester_name, ap.full_name as assignee_name,
  coalesce(it.item_count, 0)        as item_count,
  coalesce(it.qty_required, 0)      as qty_required,
  coalesce(it.qty_printed, 0)       as qty_printed,
  coalesce(it.qty_qc_passed, 0)     as qty_qc_passed,
  coalesce(it.qty_rejected, 0)      as qty_rejected,
  coalesce(it.qty_delivered, 0)     as qty_delivered,
  coalesce(it.qty_accepted, 0)      as qty_accepted,
  coalesce(it.qty_outstanding, 0)   as qty_outstanding,
  case when coalesce(it.qty_required, 0) > 0 then round(100 * it.qty_qc_capped / it.qty_required, 1) else 0 end as production_pct,
  case when coalesce(it.qty_required, 0) > 0 then round(100 * it.qty_accepted_capped / it.qty_required, 1) else 0 end as delivery_pct,
  it.categories,
  aq.id as approved_quotation_id, aq.approved_total, aq.currency as approved_currency, aq.quote_number,
  oq.status as open_quote_status, oq.grand_total as open_quote_total, oq.currency as open_quote_currency,
  coalesce(cm.comment_count, 0) as comment_count,
  coalesce(cm.unread_count, 0)  as unread_count,
  (r.required_by is not null and r.required_by < public.harare_today()
     and r.status not in ('draft','completed','cancelled','delivered')) as is_overdue,
  (r.required_by - public.harare_today()) as days_to_deadline,
  dl.last_delivery_date,
  exists (select 1 from favourites f where f.request_id = r.id and f.user_id = auth.uid()) as is_favourite
from printing_requests r
left join brands b on b.id = r.brand_id
left join profiles rp on rp.id = r.requested_by
left join profiles ap on ap.id = r.assigned_to
left join lateral (
  select count(*) as item_count,
         sum(i.quantity_required) as qty_required,
         sum(i.qty_printed) as qty_printed,
         sum(i.qty_qc_passed) as qty_qc_passed,
         sum(least(i.qty_qc_passed, i.quantity_required)) as qty_qc_capped,
         sum(i.qty_rejected) as qty_rejected,
         sum(i.qty_delivered) as qty_delivered,
         sum(i.qty_accepted) as qty_accepted,
         sum(least(i.qty_accepted + i.qty_closed, i.quantity_required)) as qty_accepted_capped,
         sum(greatest(i.quantity_required - i.qty_accepted - i.qty_closed, 0)) as qty_outstanding,
         array_remove(array_agg(distinct c.name), null) as categories
  from request_items i left join print_categories c on c.id = i.category_id
  where i.request_id = r.id and not i.is_cancelled
) it on true
left join lateral (
  select q.id, q.approved_total, q.currency, q.quote_number from quotations q
  where q.request_id = r.id and q.status in ('approved','partially_approved') limit 1
) aq on true
left join lateral (
  select q.status, q.grand_total, q.currency from quotations q
  where q.request_id = r.id and q.status in ('draft','submitted') limit 1
) oq on true
left join lateral (
  select count(*) as comment_count,
         count(*) filter (where c.author_id <> auth.uid() and c.created_at >
           coalesce((select last_read_at from comment_reads cr where cr.request_id = r.id and cr.user_id = auth.uid()), '-infinity')) as unread_count
  from comments c where c.request_id = r.id
) cm on true
left join lateral (
  select max(coalesce(d.actual_date, d.dispatch_date)) as last_delivery_date from deliveries d where d.request_id = r.id
) dl on true;

-- Invoice status with payments
create or replace view v_invoice_status with (security_invoker = true) as
select i.*, r.request_number, r.title as request_title, r.brand_id, b.name as brand_name,
  q.quote_number, q.approved_total as quotation_approved_total,
  p.paid,
  i.amount - p.paid as outstanding,
  case
    when i.is_void then 'Void'
    when i.is_disputed then 'Disputed'
    when i.review_status = 'rejected' then 'Rejected'
    when p.paid >= i.amount then 'Fully Paid'
    when i.due_date < public.harare_today() then 'Overdue'
    when p.paid > 0 then 'Partially Paid'
    else 'Unpaid' end as payment_status
from invoices i
join printing_requests r on r.id = i.request_id
left join brands b on b.id = r.brand_id
left join quotations q on q.id = i.quotation_id
cross join lateral (
  select coalesce(sum(a.amount), 0) as paid from payment_allocations a join payments pm on pm.id = a.payment_id
  where a.invoice_id = i.id and not pm.is_void) p;

-- Request-level money, from the live approved quotation and its invoices (counted once)
create or replace view v_request_finance with (security_invoker = true) as
select r.id as request_id, q.id as quotation_id, q.currency, q.approved_total, q.quote_number, q.version_no,
  q.decided_at as approved_at,
  coalesce(inv.invoiced, 0) as invoiced, coalesce(inv.paid, 0) as paid,
  coalesce(inv.invoiced, 0) - coalesce(inv.paid, 0) as outstanding,
  greatest(q.approved_total - coalesce(inv.invoiced, 0), 0) as approved_not_invoiced,
  inv.invoice_numbers, inv.po_numbers,
  case
    when coalesce(inv.n, 0) = 0 then 'Not Invoiced'
    when inv.any_disputed then 'Disputed'
    when inv.paid >= inv.invoiced then 'Fully Paid'
    when inv.any_overdue then 'Overdue'
    when inv.paid > 0 then 'Partially Paid'
    else 'Unpaid' end as payment_status
from printing_requests r
join quotations q on q.request_id = r.id and q.status in ('approved','partially_approved')
left join lateral (
  select count(*) as n, sum(v.amount) as invoiced, sum(v.paid) as paid,
         string_agg(v.invoice_number, ', ' order by v.invoice_date) as invoice_numbers,
         string_agg(distinct v.po_number, ', ') as po_numbers,
         bool_or(v.is_disputed) as any_disputed,
         bool_or(v.payment_status = 'Overdue') as any_overdue
  from v_invoice_status v
  where v.request_id = r.id and not v.is_void and v.review_status <> 'rejected'
) inv on true;

-- Consolidated cost sheet: one row per APPROVED quotation line of the live quotation.
-- Additional charges and request-level invoiced/paid amounts are spread across the
-- request's lines pro-rata to approved cost; the last line absorbs rounding, so every
-- column sums exactly to the request totals (no double counting).
create or replace view v_cost_sheet with (security_invoker = true) as
with lines as (
  select l.*, q.request_id, q.currency, q.quote_number, q.version_no,
         (q.charges_subtotal + q.charges_tax_total) as charges_total,
         sum(l.final_cost) over (partition by q.id) as lines_total,
         row_number() over (partition by q.id order by l.line_no desc) as rn_desc
  from quotation_lines l
  join quotations q on q.id = l.quotation_id and q.status in ('approved','partially_approved')
  where l.decision = 'approved'
), charged as (
  select ln.*,
    case when ln.rn_desc = 1
      then ln.charges_total - coalesce(sum(round(ln.charges_total * ln.final_cost / nullif(ln.lines_total, 0), 2))
                 over (partition by ln.quotation_id order by ln.line_no rows between unbounded preceding and 1 preceding), 0)
      else round(ln.charges_total * ln.final_cost / nullif(ln.lines_total, 0), 2) end as charge_share
  from lines ln
), money as (
  select c.*, c.final_cost + coalesce(c.charge_share, 0) as row_approved, f.approved_total, f.invoiced, f.paid,
         f.invoice_numbers, f.po_numbers, f.payment_status
  from charged c join v_request_finance f on f.request_id = c.request_id
), spread as (
  select m.*,
    case when m.rn_desc = 1
      then m.invoiced - coalesce(sum(round(m.invoiced * m.row_approved / nullif(m.approved_total, 0), 2))
             over (partition by m.quotation_id order by m.line_no rows between unbounded preceding and 1 preceding), 0)
      else round(m.invoiced * m.row_approved / nullif(m.approved_total, 0), 2) end as row_invoiced,
    case when m.rn_desc = 1
      then m.paid - coalesce(sum(round(m.paid * m.row_approved / nullif(m.approved_total, 0), 2))
             over (partition by m.quotation_id order by m.line_no rows between unbounded preceding and 1 preceding), 0)
      else round(m.paid * m.row_approved / nullif(m.approved_total, 0), 2) end as row_paid
  from money m
)
select
  s.id as quotation_line_id, s.quotation_id, r.id as request_id, r.request_number, r.requested_at as date_requested,
  r.brand_id, coalesce(ib.name, b.name) as brand_name, r.campaign, r.requested_by, rp.full_name as requester_name,
  i.id as item_id, i.name as item_name, coalesce(i.description, i.name) as item_description,
  c.name as category_name, i.category_id,
  i.quantity_required, least(i.qty_qc_passed, i.quantity_required) as quantity_completed, i.qty_delivered as quantity_delivered,
  i.qty_accepted as quantity_accepted,
  s.unit_cost, s.total_cost, s.discount, s.tax_amount, coalesce(s.charge_share, 0) as additional_charges,
  s.row_approved as total_approved_cost,
  coalesce(s.row_invoiced, 0) as invoiced_amount, coalesce(s.row_paid, 0) as amount_paid,
  coalesce(s.row_invoiced, 0) - coalesce(s.row_paid, 0) as outstanding_balance,
  s.currency, s.quote_number || ' v' || s.version_no as quotation_number,
  s.invoice_numbers as invoice_number, s.po_numbers as po_number, s.payment_status,
  r.status as production_status,
  case when i.qty_accepted + i.qty_closed >= i.quantity_required then 'Delivered'
       when i.qty_delivered > 0 then 'Partially Delivered' else 'Not Delivered' end as delivery_status,
  s.remarks
from spread s
join request_items i on i.id = s.request_item_id
join printing_requests r on r.id = s.request_id
left join brands b on b.id = r.brand_id
left join brands ib on ib.id = i.brand_id
left join print_categories c on c.id = i.category_id
left join profiles rp on rp.id = r.requested_by;

-- Summary cards per currency (never mixes currencies)
create or replace view v_finance_summary with (security_invoker = true) as
with cur as (select code from currencies),
latest as (   -- latest non-draft version per request
  select distinct on (request_id) * from quotations where status <> 'draft' order by request_id, version_no desc
)
select cur.code as currency,
  coalesce((select sum(grand_total) from latest l join printing_requests r on r.id = l.request_id
            where l.currency = cur.code and l.status <> 'superseded' and r.status <> 'cancelled'), 0) as total_quoted,
  coalesce((select sum(approved_total) from v_request_finance f where f.currency = cur.code), 0) as total_approved,
  coalesce((select sum(amount) from v_invoice_status v where v.currency = cur.code and not v.is_void and v.review_status <> 'rejected'), 0) as total_invoiced,
  coalesce((select sum(paid) from v_invoice_status v where v.currency = cur.code and not v.is_void), 0) as total_paid,
  coalesce((select sum(outstanding) from v_invoice_status v where v.currency = cur.code and not v.is_void and v.review_status <> 'rejected'), 0) as outstanding_balance,
  coalesce((select sum(grand_total) from quotations q where q.currency = cur.code and q.status = 'submitted'), 0) as pending_quotation_value,
  coalesce((select sum(approved_not_invoiced) from v_request_finance f where f.currency = cur.code), 0) as approved_not_invoiced,
  coalesce((select sum(approved_total) from v_request_finance f where f.currency = cur.code
            and date_trunc('month', f.approved_at at time zone 'Africa/Harare') = date_trunc('month', now() at time zone 'Africa/Harare')), 0) as this_month_approved
from cur;

-- Monthly approved expenditure by brand & currency (approval month, Harare time)
create or replace view v_monthly_spend with (security_invoker = true) as
select date_trunc('month', f.approved_at at time zone 'Africa/Harare')::date as month,
       f.currency, r.brand_id, b.name as brand_name, b.color as brand_color,
       sum(f.approved_total) as approved, sum(f.invoiced) as invoiced, sum(f.paid) as paid, count(*) as requests
from v_request_finance f
join printing_requests r on r.id = f.request_id
left join brands b on b.id = r.brand_id
group by 1, 2, 3, 4, 5;

-- Brand cards
create or replace view v_brand_stats with (security_invoker = true) as
select b.*,
  (select count(*) from printing_requests r where r.brand_id = b.id and r.status <> 'draft' and not r.is_template) as total_requests,
  (select count(*) from printing_requests r where r.brand_id = b.id
     and r.status not in ('draft','completed','cancelled') and not r.is_template) as active_jobs,
  (select count(*) from printing_requests r where r.brand_id = b.id and r.status = 'completed') as completed_jobs,
  (select coalesce(jsonb_object_agg(currency, total), '{}'::jsonb) from (
     select f.currency, sum(f.approved_total) as total from v_request_finance f
     join printing_requests r on r.id = f.request_id where r.brand_id = b.id group by f.currency) s) as expenditure
from brands b;

grant select on v_request_overview, v_invoice_status, v_request_finance, v_cost_sheet,
  v_finance_summary, v_monthly_spend, v_brand_stats to authenticated;
