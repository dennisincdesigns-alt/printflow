-- End-to-end workflow test. Run with: ./tests/run_tests.sh
-- Every business step runs as `authenticated` with a JWT subject, so RLS,
-- guard triggers and RPC permission checks are all exercised.
\set ON_ERROR_STOP 1
\pset pager off
set client_min_messages = warning;

create schema if not exists t;
grant usage on schema t to authenticated;
create or replace function t.expect_error(p_sql text, p_pattern text) returns void language plpgsql as $$
begin
  begin execute p_sql;
  exception when others then
    if sqlerrm !~* p_pattern then raise exception 'expected error matching "%" but got "%" for: %', p_pattern, sqlerrm, p_sql; end if;
    raise notice 'ok (blocked): %', left(sqlerrm, 90);
    return;
  end;
  raise exception 'expected an error matching "%" but statement succeeded: %', p_pattern, p_sql;
end $$;
create or replace function t.eq(a anyelement, b anyelement, label text) returns void language plpgsql as $$
begin
  if a is distinct from b then raise exception 'ASSERT % : got % expected %', label, a, b; end if;
  raise notice 'ok: % = %', label, a;
end $$;
grant execute on all functions in schema t to authenticated;
set client_min_messages = notice;

-- ---------------------------------------------------------------- users
insert into invitations (email, full_name, role, company_id) values
 ('admin@probottlers.test', 'Tariro Admin', 'pb_admin', (select id from companies where kind='probottlers')),
 ('req@probottlers.test', 'Rudo Requester', 'pb_requester', (select id from companies where kind='probottlers')),
 ('req2@probottlers.test', 'Other Requester', 'pb_requester', (select id from companies where kind='probottlers')),
 ('finance@probottlers.test', 'Farai Finance', 'pb_finance', (select id from companies where kind='probottlers')),
 ('admin@giraffe.test', 'Gugu Giraffe', 'gf_admin', (select id from companies where kind='giraffe')),
 ('prod@giraffe.test', 'Peter Production', 'gf_production', (select id from companies where kind='giraffe'));
insert into auth.users (email) values ('admin@probottlers.test'), ('req@probottlers.test'), ('req2@probottlers.test'),
  ('finance@probottlers.test'), ('admin@giraffe.test'), ('prod@giraffe.test'), ('stranger@evil.test');

select id as pbadmin from auth.users where email='admin@probottlers.test' \gset
select id as req from auth.users where email='req@probottlers.test' \gset
select id as req2 from auth.users where email='req2@probottlers.test' \gset
select id as fin from auth.users where email='finance@probottlers.test' \gset
select id as gfadmin from auth.users where email='admin@giraffe.test' \gset
select id as prod from auth.users where email='prod@giraffe.test' \gset
select id as stranger from auth.users where email='stranger@evil.test' \gset
select id as fizzi from brands where name='Fizzi' \gset
select id as posters from print_categories where name='Posters' \gset
select id as labels from print_categories where name='Bottle Labels' \gset

select t.eq((select count(*) from profiles where is_active), 6::bigint, 'invited users active');
select t.eq((select is_active from profiles where email='stranger@evil.test'), false, 'uninvited user inactive');

-- ---------------------------------------------------------------- stranger sees nothing
select set_config('request.jwt.claim.sub', :'stranger', false); set role authenticated;
select t.eq((select count(*) from brands), 0::bigint, 'stranger sees no brands');
select t.expect_error($$insert into printing_requests (title, requested_by) values ('x', auth.uid())$$, 'row-level security|Probottlers');
reset role;

-- ---------------------------------------------------------------- 1. requester creates & submits
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
insert into printing_requests (title, brand_id, required_by, priority, campaign, delivery_location, requested_by, status)
values ('Fizzi summer activation', :'fizzi', harare_today() + 10, 'high', 'Summer 2026', 'Harare depot', :'pbadmin', 'completed')
returning id as r1, request_number as r1num, status as r1status, requested_by as r1by \gset
select t.eq(:'r1status'::request_status, 'draft'::request_status, 'client cannot force status');
select t.eq(:'r1by'::uuid, :'req'::uuid, 'requested_by forced to caller');
select t.eq(:'r1num' ~ ('^PR-' || extract(year from now())::int || '-\d{4}$'), true, 'request number format');
insert into request_items (request_id, name, quantity_required, uom, category_id, width, height, dim_unit, proof_required, qty_printed)
values (:'r1', 'A2 Posters', 500, 'units', :'posters', 420, 594, 'mm', true, 999) returning id as i1, qty_printed as i1p \gset
select t.eq(:'i1p'::numeric, 0::numeric, 'client cannot preset quantities');
insert into request_items (request_id, name, quantity_required, uom, category_id, proof_required)
values (:'r1', 'Bottle labels 500ml', 10000, 'units', :'labels', false) returning id as i2 \gset
select submit_request(:'r1');
select t.eq((select status from printing_requests where id = :'r1'), 'request_submitted'::request_status, 'submitted');
select t.expect_error($$update printing_requests set status='completed' where id='$$ || :'r1' || $$'$$, 'Workflow fields');
reset role;

-- other requester can see submitted request but not edit it
select set_config('request.jwt.claim.sub', :'req2', false); set role authenticated;
select t.eq((select count(*) from printing_requests where id = :'r1'), 1::bigint, 'requester2 sees shared request');
update printing_requests set title = 'hacked' where id = :'r1';
reset role;
select t.eq((select title from printing_requests where id = :'r1'), 'Fizzi summer activation', 'requester2 update silently filtered by RLS');

-- ---------------------------------------------------------------- 2. Giraffe quotes
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select t.expect_error($$select create_quotation('$$ || :'r1' || $$', 'USD')$$, 'Only Giraffe administrators');
select t.eq((select count(*) from notifications), 0::bigint, 'production gets no new-request notification');
reset role;

select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select t.eq((select count(*) from notifications where type='new_request'), 1::bigint, 'gf admin notified of new request');
select create_quotation(:'r1', 'USD') as q1 \gset
select t.eq((select status from printing_requests where id = :'r1'), 'awaiting_quotation'::request_status, 'awaiting quotation');
update quotation_lines set unit_cost = 2.50, discount = 50 where quotation_id = :'q1' and request_item_id = :'i1';
update quotation_lines set unit_cost = 0.035 where quotation_id = :'q1' and request_item_id = :'i2';
insert into quotation_charges (quotation_id, charge_type, description, amount, tax_rate) values (:'q1', 'transportation', 'Delivery to Harare', 40, 0.155);
-- 500*2.5=1250-50=1200 +15.5% = 186 -> 1386 ; 10000*0.035=350 +54.25 = 404.25 ; charge 40+6.20 = 46.20
select t.eq((select grand_total from quotations where id = :'q1'), 1836.45::numeric, 'quotation grand total');
select t.eq((select items_subtotal from quotations where id = :'q1'), 1600.00::numeric, 'items subtotal');
select t.eq((select discount_total from quotations where id = :'q1'), 50.00::numeric, 'discount total');
select submit_quotation(:'q1');
select t.expect_error($$update quotation_lines set unit_cost = 1 where quotation_id='$$ || :'q1' || $$'$$, 'locked');
reset role;

select set_config('request.jwt.claim.sub', :'req2', false); set role authenticated;
select t.eq((select count(*) from quotations where request_id = :'r1'), 0::bigint, 'other requester cannot see pricing');
reset role;
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select t.eq((select count(*) from quotations), 0::bigint, 'production team cannot see pricing');
reset role;
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
select t.eq((select count(*) from quotations where request_id = :'r1'), 1::bigint, 'requester sees own quotation');
select t.expect_error($$select decide_quotation('$$ || :'q1' || $$', 'approve')$$, 'Only Probottlers administrators');
select t.expect_error($$select notify(array[auth.uid()], 'x', 'x', 'x', null)$$, 'permission denied');
select t.expect_error($$select set_request_status('$$ || :'r1' || $$', 'completed')$$, 'permission denied');
reset role;

-- ---------------------------------------------------------------- 3. revision requested, revised, approved
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select t.expect_error($$select decide_quotation('$$ || :'q1' || $$', 'request_revision')$$, 'Explain');
select decide_quotation(:'q1', 'request_revision', null, 'Posters too expensive');
select t.eq((select status from printing_requests where id = :'r1'), 'awaiting_quotation'::request_status, 'back to awaiting quotation');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select create_quotation_revision(:'q1') as q2 \gset
select t.eq((select version_no from quotations where id = :'q2'), 2, 'version 2');
update quotation_lines set unit_cost = 2.20, discount = 0 where quotation_id = :'q2' and request_item_id = :'i1';
select submit_quotation(:'q2');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select decide_quotation(:'q2', 'approve', null, 'Approved');
-- 500*2.2 = 1100 + 170.50 = 1270.50 ; + 404.25 + 46.20 = 1720.95
select t.eq((select approved_total from quotations where id = :'q2'), 1720.95::numeric, 'approved total v2');
select t.eq((select status from request_items where id = :'i1'), 'awaiting_proof_approval'::request_status, 'item1 awaits proof');
select t.eq((select status from request_items where id = :'i2'), 'ready_for_production'::request_status, 'item2 no proof needed');
select t.eq((select status from printing_requests where id = :'r1'), 'awaiting_proof_approval'::request_status, 'request rolls up to least advanced');
reset role;

select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select t.expect_error($$update quotation_lines set unit_cost = 9 where quotation_id='$$ || :'q2' || $$'$$, 'locked');
select t.expect_error($$update quotations set grand_total = 1 where id='$$ || :'q2' || $$'$$, 'locked');
reset role;

-- ---------------------------------------------------------------- 4. proofs
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select t.expect_error($$select record_production_progress('$$ || :'i1' || $$', 'printing_in_progress', 10, 0, 0, 0)$$, 'approved print proof');
insert into proof_versions (request_id, item_id, storage_path, file_name, proof_type) values (:'r1', :'i1', 'requests/' || :'r1' || '/p/v1.pdf', 'v1.pdf', 'digital_proof') returning id as pf1 \gset
reset role;
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
insert into pinned_feedback (proof_version_id, x_pct, y_pct, body) values (:'pf1', 40, 22.5, 'Please adjust the blue colour to match the approved brand guidelines.');
select t.expect_error($$select decide_proof('$$ || :'pf1' || $$', 'approved')$$, 'Only Probottlers administrators');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select decide_proof(:'pf1', 'rejected', 'Blue is off-brand');
reset role;
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
insert into proof_versions (request_id, item_id, storage_path, file_name) values (:'r1', :'i1', 'requests/' || :'r1' || '/p/v2.pdf', 'v2.pdf') returning id as pf2, version_no as pf2v \gset
select t.eq(:'pf2v'::int, 2, 'proof version 2');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select decide_proof(:'pf2', 'approved', null);
select t.eq((select status from request_items where id = :'i1'), 'ready_for_production'::request_status, 'item1 ready after proof');
select t.eq((select status from printing_requests where id = :'r1'), 'ready_for_production'::request_status, 'request ready for production');
reset role;

-- ---------------------------------------------------------------- 5. production progress
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select t.expect_error($$select record_production_progress('$$ || :'i1' || $$', 'quality_control', 100, 90, 20, 0)$$, 'cannot exceed the printed');
select record_production_progress(:'i1', 'printing_in_progress', 300, 0, 0, 0, 'Run 1 started');
select record_production_progress(:'i2', 'printing_in_progress', 10000, 0, 0, 0);
select t.eq((select status from printing_requests where id = :'r1'), 'printing_in_progress'::request_status, 'printing in progress');
select record_production_progress(:'i1', 'quality_control', 520, 480, 40, 0, 'QC done, 40 rejected for colour banding');
select record_production_progress(:'i1', 'ready_for_dispatch', 520, 480, 40, 300);
select record_production_progress(:'i2', 'ready_for_dispatch', 10000, 10000, 0, 10000);
select t.eq((select production_pct from v_request_overview where id = :'r1'), round(100 * (480 + 10000) / 10500.0, 1), 'production % excludes rejects');
select t.eq((select status from printing_requests where id = :'r1'), 'ready_for_dispatch'::request_status, 'ready for dispatch');
update request_items set qty_printed = 5 where id = :'i1';
select t.eq((select qty_printed from request_items where id = :'i1'), 520.00::numeric, 'production cannot write quantities directly');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select t.expect_error($$update request_items set qty_printed = 5 where id = '$$ || :'i1' || $$'$$, 'quantities can only change');
reset role;

-- ---------------------------------------------------------------- 6. partial delivery
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select t.expect_error(format($$select create_delivery(%L, 'DN-1', current_date, null, null, null, %L)$$, :'r1',
  jsonb_build_array(jsonb_build_object('item_id', :'i1', 'qty', 400))::text), 'only 300.00 ready');
select create_delivery(:'r1', 'DN-001', current_date, current_date + 1, null, 'First drop',
  jsonb_build_array(jsonb_build_object('item_id', :'i1', 'qty', 300), jsonb_build_object('item_id', :'i2', 'qty', 10000))) as d1 \gset
select t.eq((select status from printing_requests where id = :'r1'), 'partially_delivered'::request_status, 'partially delivered');
reset role;
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
select id as d1i1 from delivery_items where delivery_id = :'d1' and item_id = :'i1' \gset
select confirm_delivery_receipt(:'d1', jsonb_build_array(jsonb_build_object('delivery_item_id', :'d1i1', 'accepted', 290, 'damaged', 10, 'notes', '10 creased')), 'Mostly fine', null);
select t.eq((select qty_accepted from request_items where id = :'i1'), 290.00::numeric, 'accepted qty item1');
select t.eq((select status from request_items where id = :'i2'), 'completed'::request_status, 'labels completed');
select t.eq((select qty_outstanding from v_request_overview where id = :'r1'), 210.00::numeric, 'outstanding = requested - accepted');
select t.eq((select status from deliveries where id = :'d1'), 'disputed'::delivery_status, 'damage flags delivery');
reset role;

-- ---------------------------------------------------------------- 7. invoices
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select t.expect_error($$insert into invoices (request_id, invoice_number, invoice_date, amount, currency, created_by) values ('$$ || :'r1' || $$', 'INV-X', current_date, 10, 'ZiG', auth.uid())$$, 'must match');
insert into invoices (request_id, invoice_number, invoice_date, amount, currency, due_date, po_number, created_by)
values (:'r1', 'GIR-INV-1001', current_date, 1000.00, 'USD', current_date + 30, 'PO-77', :'gfadmin') returning id as inv1, review_status as inv1rs \gset
select t.eq(:'inv1rs'::invoice_review, 'accepted'::invoice_review, 'invoice within approval accepted');
insert into invoices (request_id, invoice_number, invoice_date, amount, currency, created_by)
values (:'r1', 'GIR-INV-1002', current_date, 800.00, 'USD', :'gfadmin') returning id as inv2, review_status as inv2rs, exceeds_approved as inv2x \gset
select t.eq(:'inv2x'::boolean, true, 'second invoice exceeds approved total');
select t.eq(:'inv2rs'::invoice_review, 'pending_review'::invoice_review, 'over-invoice needs review');
reset role;

select set_config('request.jwt.claim.sub', :'fin', false); set role authenticated;
select t.expect_error(format($$select record_payment(current_date, 100, 'USD', 'x', 'EFT', null, %L)$$,
  jsonb_build_array(jsonb_build_object('invoice_id', :'inv2', 'amount', 100))::text), 'must be accepted');
select t.expect_error(format($$select record_payment(current_date, 100, 'ZiG', 'x', 'EFT', null, %L)$$,
  jsonb_build_array(jsonb_build_object('invoice_id', :'inv1', 'amount', 100))::text), 'allocate ZiG payments only');
select t.expect_error(format($$select record_payment(current_date, 2000, 'USD', 'x', 'EFT', null, %L)$$,
  jsonb_build_array(jsonb_build_object('invoice_id', :'inv1', 'amount', 1500))::text), 'outstanding');
select record_payment(current_date, 600, 'USD', 'EFT-123', 'EFT', null,
  jsonb_build_array(jsonb_build_object('invoice_id', :'inv1', 'amount', 600))) as pay1 \gset
select t.eq((select payment_status from v_invoice_status where id = :'inv1'), 'Partially Paid', 'partial payment status');
select t.eq((select outstanding from v_invoice_status where id = :'inv1'), 400.00::numeric, 'invoice outstanding');
update payments set amount = 1;
select t.eq((select amount from payments where id = :'pay1'), 600.00::numeric, 'payments immutable to clients');
reset role;

select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select t.expect_error($$update invoices set amount = 5 where id = '$$ || :'inv1' || $$'$$, 'locked|cannot be changed');
reset role;

select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select review_invoice(:'inv2', 'rejected', 'Exceeds approved quotation');
-- cost sheet integrity: line sums equal request totals
select t.eq((select sum(total_approved_cost) from v_cost_sheet where request_id = :'r1'), 1720.95::numeric, 'cost sheet approved sums to quote');
select t.eq((select sum(additional_charges) from v_cost_sheet where request_id = :'r1'), 46.20::numeric, 'charges counted once');
select t.eq((select sum(invoiced_amount) from v_cost_sheet where request_id = :'r1'), 1000.00::numeric, 'invoiced counted once (rejected excluded)');
select t.eq((select sum(amount_paid) from v_cost_sheet where request_id = :'r1'), 600.00::numeric, 'paid counted once');
select t.eq((select approved_not_invoiced from v_request_finance where request_id = :'r1'), 720.95::numeric, 'approved but not invoiced');
reset role;

-- ---------------------------------------------------------------- 8. finish delivery & close balance
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select record_production_progress(:'i1', 'ready_for_dispatch', 520, 480, 40, 480);
select create_delivery(:'r1', 'DN-002', current_date, null, null, null, jsonb_build_array(jsonb_build_object('item_id', :'i1', 'qty', 180))) as d2 \gset
reset role;
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
select confirm_delivery_receipt(:'d2', '[]'::jsonb, 'All good', null);
select t.eq((select qty_accepted from request_items where id = :'i1'), 470.00::numeric, 'item1 accepted total');
select t.eq((select status from printing_requests where id = :'r1'), 'partially_delivered'::request_status, 'not complete while 30 outstanding');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select close_item_balance(:'i1', 'Damaged units written off; 470 sufficient');
select t.eq((select status from printing_requests where id = :'r1'), 'completed'::request_status, 'request completed after formal close');
select t.expect_error($$update printing_requests set priority = 'low' where id = '$$ || :'r1' || $$'$$, 'locked');
update printing_requests set is_archived = true where id = :'r1';
reset role;

-- ---------------------------------------------------------------- 9. second request in ZiG with partial approval
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
insert into printing_requests (title, brand_id, required_by, priority, requested_by) values ('H2GO shelf strips', (select id from brands where name='H2GO'), harare_today() - 1, 'urgent', auth.uid()) returning id as r2 \gset
insert into request_items (request_id, name, quantity_required, proof_required) values (:'r2', 'Shelf strips', 200, false) returning id as r2i1 \gset
insert into request_items (request_id, name, quantity_required, proof_required) values (:'r2', 'Wobblers', 100, false) returning id as r2i2 \gset
select submit_request(:'r2');
insert into comments (request_id, body, visibility) values (:'r2', 'Internal: budget is tight', 'probottlers_internal');
select t.expect_error($$insert into comments (request_id, body, visibility) values ('$$ || :'r2' || $$', 'x', 'giraffe_internal')$$, 'cannot post');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select t.eq((select count(*) from comments where request_id = :'r2'), 0::bigint, 'giraffe cannot read probottlers internal note');
select t.eq((select is_overdue from v_request_overview where id = :'r2'), true, 'overdue flag');
select create_quotation(:'r2', 'ZiG') as q3 \gset
update quotation_lines set unit_cost = 25 where quotation_id = :'q3';
select submit_quotation(:'q3');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select id as q3l2 from quotation_lines where quotation_id = :'q3' and request_item_id = :'r2i2' \gset
select decide_quotation(:'q3', 'approve', jsonb_build_object(:'q3l2', 'rejected'), 'Wobblers not needed');
select t.eq((select status from quotations where id = :'q3'), 'partially_approved'::quotation_status, 'partially approved');
select t.eq((select is_cancelled from request_items where id = :'r2i2'), true, 'rejected item cancelled');
-- 200*25 = 5000 + 775 = 5775
select t.eq((select approved_total from quotations where id = :'q3'), 5775.00::numeric, 'partial approved total');
select t.eq((select total_approved from v_finance_summary where currency = 'ZiG'), 5775.00::numeric, 'ZiG approved kept separate');
select t.eq((select total_approved from v_finance_summary where currency = 'USD'), 1720.95::numeric, 'USD approved kept separate');
select t.expect_error($$select move_request_stage('$$ || :'r2' || $$', 'printing_in_progress')$$, 'Only Giraffe');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select move_request_stage(:'r2', 'printing_in_progress');
select t.eq((select status from printing_requests where id = :'r2'), 'printing_in_progress'::request_status, 'kanban move by giraffe');
-- price change after approval needs a new version
select create_quotation_revision(:'q3') as q4 \gset
update quotation_lines set unit_cost = 27 where quotation_id = :'q4';
select submit_quotation(:'q4');
select t.eq((select status from printing_requests where id = :'r2'), 'printing_in_progress'::request_status, 'revision does not reset production');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select decide_quotation(:'q4', 'approve', null, null);
select t.eq((select status from quotations where id = :'q3'), 'superseded'::quotation_status, 'old approved version superseded');
select t.eq((select total_approved from v_finance_summary where currency = 'ZiG'), 6237.00::numeric, 'only live approved version counted');
select t.eq((select count(*) from activity_logs where request_id = :'r2' and entity = 'quotation'), 5::bigint, 'quotation history logged');
reset role;

select t.eq((select count(*) from notifications where user_id = :'req'), (select count(*) from notifications where user_id = :'req'), 'noop');
select type, count(*) from notifications group by 1 order by 1;

-- ---------------------------------------------------------------- live-site cases before the upgrade
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
insert into printing_requests (title, brand_id, required_by, requested_by) values ('FIZZI TRUCK REBRANDING', :'fizzi', harare_today() + 3, auth.uid()) returning id as tr \gset
insert into request_items (request_id, name, quantity_required, category_id, proof_required) values (:'tr', 'Truck wrap', 1, (select id from print_categories where name='Vehicle Branding'), false) returning id as tri \gset
insert into printing_requests (title, brand_id, required_by, requested_by) values ('Poster awaiting proof', :'fizzi', harare_today() + 3, auth.uid()) returning id as pp \gset
insert into request_items (request_id, name, quantity_required, category_id, proof_required) values (:'pp', 'Poster', 50, :'posters', true) returning id as ppi \gset
select submit_request(:'tr'); select submit_request(:'pp');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select create_quotation(:'tr', 'USD') as qtr \gset
update quotation_lines set unit_cost = 900 where quotation_id = :'qtr';
select submit_quotation(:'qtr');
select create_quotation(:'pp', 'USD') as qpp \gset
update quotation_lines set unit_cost = 3 where quotation_id = :'qpp';
select submit_quotation(:'qpp');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select decide_quotation(:'qtr', 'approve', null, null); select decide_quotation(:'qpp', 'approve', null, null);
reset role;
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select record_production_progress(:'tri', 'printing_in_progress', 0, 0, 0, 0, null, false);
insert into proof_versions (request_id, item_id, storage_path, file_name) values (:'pp', :'ppi', 'requests/x/p.png', 'p.png');
reset role;
select t.eq((select status from printing_requests where id = :'pp'), 'awaiting_proof_approval'::request_status, 'v1: poster waiting for proof');
select 'LEGACY V1 DATA CREATED' as result;
