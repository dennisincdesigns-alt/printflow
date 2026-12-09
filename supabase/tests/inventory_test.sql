\set ON_ERROR_STOP 1
set client_min_messages = notice;
-- Inventory Manager user (invited like everyone else)
insert into invitations (email, full_name, role, company_id) values ('stock@probottlers.test', 'Ivy Inventory', 'pb_inventory', (select id from companies where kind='probottlers'));
insert into auth.users (email) values ('stock@probottlers.test');
select id as inv from auth.users where email='stock@probottlers.test' \gset
select id as req from auth.users where email='req@probottlers.test' \gset
select id as fin from auth.users where email='finance@probottlers.test' \gset
select id as pbadmin from auth.users where email='admin@probottlers.test' \gset
select id as gfadmin from auth.users where email='admin@giraffe.test' \gset
select id as prod from auth.users where email='prod@giraffe.test' \gset
select id as fizzi from brands where name='Fizzi' \gset
select id as posters from print_categories where name='Posters' \gset
select t.eq((select role::text from profiles where id = :'inv'), 'pb_inventory', 'inventory manager role assigned');

-- access: only Probottlers admins and inventory managers
select set_config('request.jwt.claim.sub', :'inv', false); set role authenticated;
select create_inventory_item('Fizzi shelf wobblers', :'fizzi', null, 'units', 'Harare store', 50, 120, null) as wob \gset
select t.eq((select on_hand from inventory_items where id = :'wob'), 120.00::numeric, 'opening stock recorded');
select t.expect_error($$update inventory_items set on_hand = 999$$, 'Stock balances change only');
select t.expect_error($$insert into stock_movements (inventory_item_id, movement_type, quantity) select id, 'adjustment', 5 from inventory_items limit 1$$, 'only be changed through');
reset role;
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
select t.eq((select count(*) from inventory_items), 0::bigint, 'requester cannot see inventory');
select t.expect_error($$select create_inventory_item('x')$$, 'Only Probottlers administrators and inventory managers');
reset role;
select set_config('request.jwt.claim.sub', :'fin', false); set role authenticated;
select t.eq((select count(*) from v_inventory), 0::bigint, 'finance cannot see inventory');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select t.eq((select count(*) from stock_movements), 0::bigint, 'Giraffe cannot see inventory');
select t.expect_error($$select record_distribution('x', 'outlet', current_date, null, null, '[]')$$, 'Only Probottlers administrators and inventory managers');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select t.eq((select count(*) from v_inventory where id = :'wob'), 1::bigint, 'Probottlers admin sees inventory');
reset role;

-- the inventory manager places an order like a requester
select set_config('request.jwt.claim.sub', :'inv', false); set role authenticated;
insert into printing_requests (title, brand_id, required_by, requested_by) values ('A3 posters for outlets', :'fizzi', harare_today() + 7, auth.uid()) returning id as r1 \gset
insert into request_items (request_id, name, category_id, quantity_required) values (:'r1', 'A3 Posters', :'posters', 200) returning id as r1i \gset
insert into request_items (request_id, name, category_id, quantity_required, track_inventory) values (:'r1', 'Event banner (not stocked)', :'posters', 1, false) returning id as r1n \gset
select submit_request(:'r1');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select create_quotation(:'r1', 'USD') as q1 \gset
update quotation_lines set unit_cost = 1.2 where quotation_id = :'q1';
select submit_quotation(:'q1');
reset role;
select set_config('request.jwt.claim.sub', :'inv', false); set role authenticated;
select t.eq((select count(*) from quotations where id = :'q1'), 1::bigint, 'inventory manager sees quotation for own order');
select t.expect_error($$select decide_quotation('$$ || :'q1' || $$', 'approve')$$, 'Only Probottlers administrators');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select decide_quotation(:'q1', 'approve', null, null);
reset role;
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select record_production_progress(:'r1i', 'ready_for_dispatch', 200, 200, 0, 200);
select record_production_progress(:'r1n', 'ready_for_dispatch', 1, 1, 0, 1);
select create_delivery(:'r1', 'DN-INV-1', current_date, null, null, null,
  jsonb_build_array(jsonb_build_object('item_id', :'r1i', 'qty', 200), jsonb_build_object('item_id', :'r1n', 'qty', 1))) as d1 \gset
reset role;
select set_config('request.jwt.claim.sub', :'inv', false); set role authenticated;
select t.eq((select count(*) from inventory_items where name = 'A3 Posters'), 0::bigint, 'nothing in stock before acceptance');
select id as d1i from delivery_items where delivery_id = :'d1' and item_id = :'r1i' \gset
select confirm_delivery_receipt(:'d1', jsonb_build_array(jsonb_build_object('delivery_item_id', :'d1i', 'accepted', 190, 'damaged', 10)), 'ok', null);
select id as stk from inventory_items where name = 'A3 Posters' \gset
select t.eq((select on_hand from inventory_items where id = :'stk'), 190.00::numeric, 'accepted delivery quantity added to stock automatically');
select t.eq((select count(*) from inventory_items where name like 'Event banner%'), 0::bigint, 'items marked "not stocked" stay out of inventory');
select t.eq((select inventory_item_id from request_items where id = :'r1i'), :'stk'::uuid, 'order line linked to its stock item');
reset role;
select t.eq((select count(*) from notifications where user_id = :'pbadmin' and type = 'stock_received' and request_id = :'r1'), 1::bigint, 'admin notified of stock received');
select set_config('request.jwt.claim.sub', :'inv', false); set role authenticated;

-- distributions
select record_distribution('OK Mart Borrowdale', 'outlet', current_date, 'DN-OUT-1', null,
  jsonb_build_array(jsonb_build_object('inventory_item_id', :'stk', 'qty', 150), jsonb_build_object('inventory_item_id', :'wob', 'qty', 80))) as dist \gset
select t.eq((select on_hand from inventory_items where id = :'stk'), 40.00::numeric, 'distribution reduces stock (190 - 150)');
select t.eq((select stock_status from v_inventory where id = :'wob'), 'Low stock', 'wobblers now low (40 <= 50)');
reset role;
select t.eq((select count(*) from notifications where user_id = :'pbadmin' and type = 'low_stock' and link = '/inventory/' || :'wob'), 1::bigint, 'low stock alert sent');
select set_config('request.jwt.claim.sub', :'inv', false); set role authenticated;
select t.expect_error(format($$select record_distribution('Shop', 'outlet', current_date, null, null, %L)$$,
  jsonb_build_array(jsonb_build_object('inventory_item_id', :'stk', 'qty', 41))::text), 'Only 40 units');
select t.eq((select on_hand from inventory_items where id = :'stk'), 40.00::numeric, 'failed distribution changes nothing');
select adjust_stock(:'stk', 38, 'Stock count: 2 torn');
select t.eq((select on_hand from inventory_items where id = :'stk'), 38.00::numeric, 'stock count adjustment');
select t.eq((select total_distributed from v_inventory where id = :'stk'), 150.00::numeric, 'distributed total');

-- reorder from inventory goes back into the SAME stock item
select create_restock_request(jsonb_build_array(jsonb_build_object('inventory_item_id', :'stk', 'qty', 300)), 'Reorder A3 posters') as r2 \gset
select t.eq((select status from printing_requests where id = :'r2'), 'draft'::request_status, 'reorder creates a draft request');
update printing_requests set required_by = harare_today() + 10 where id = :'r2';
select submit_request(:'r2');
select t.eq((select on_order from v_inventory where id = :'stk'), 310.00::numeric, 'reorder shows as on order (300 + 10 still owed on first order)');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select create_quotation(:'r2', 'USD') as q2 \gset
update quotation_lines set unit_cost = 1.1 where quotation_id = :'q2';
select submit_quotation(:'q2');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select decide_quotation(:'q2', 'approve', null, null);
reset role;
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select id as r2i from request_items where request_id = :'r2' \gset
select record_production_progress(:'r2i', 'ready_for_dispatch', 300, 300, 0, 300);
select create_delivery(:'r2', 'DN-INV-2', current_date, null, null, null, jsonb_build_array(jsonb_build_object('item_id', :'r2i', 'qty', 300))) as d2 \gset
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select confirm_delivery_receipt(:'d2', '[]', null, null);
select t.eq((select on_hand from inventory_items where id = :'stk'), 338.00::numeric, 'reorder received into same stock item (38 + 300)');
select t.eq((select count(*) from inventory_items where name = 'A3 Posters'), 1::bigint, 'no duplicate stock item');
select t.eq((select on_order from v_inventory where id = :'stk'), 10.00::numeric, 'only the 10 damaged posters still owed');
select t.eq((select balance_after from stock_movements where inventory_item_id = :'stk' order by created_at desc limit 1), 338.00::numeric, 'ledger running balance');
reset role;
select 'INVENTORY TESTS PASSED' as result;
