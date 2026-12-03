\set ON_ERROR_STOP 1
set client_min_messages = notice;
select id as req from auth.users where email='req@probottlers.test' \gset
select id as req2 from auth.users where email='req2@probottlers.test' \gset
select id as pbadmin from auth.users where email='admin@probottlers.test' \gset
select id as gfadmin from auth.users where email='admin@giraffe.test' \gset
select id as prod from auth.users where email='prod@giraffe.test' \gset
select id as vb from print_categories where name='Vehicle Branding' \gset
select id as posters from print_categories where name='Posters' \gset
select id as fizzi from brands where name='Fizzi' \gset

-- branding-only request + a mixed request
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
insert into printing_requests (title, brand_id, required_by, requested_by) values ('Fizzi truck rebranding', :'fizzi', harare_today() + 7, auth.uid()) returning id as b1 \gset
insert into request_items (request_id, name, category_id, quantity_required, uom, vehicle_registration, vehicle_description, branding_site, proof_required)
values (:'b1', 'Delivery truck full wrap', :'vb', 5, 'units', 'AEZ 1234', 'Isuzu NPR 4-ton', 'Harare depot', true) returning id as bi, job_type as bjt, quantity_required as bq, uom as bu \gset
select t.eq(:'bjt'::text, 'branding', 'item type follows category');
select t.eq(:'bq'::numeric, 1::numeric, 'branding job has no quantity (always 1)');
select t.eq(:'bu'::text, 'job', 'branding unit is job');
select submit_request(:'b1');
insert into printing_requests (title, brand_id, required_by, requested_by) values ('Mixed launch kit', :'fizzi', harare_today() + 7, auth.uid()) returning id as m1 \gset
insert into request_items (request_id, name, category_id, quantity_required) values (:'m1', 'Posters', :'posters', 100) returning id as mp \gset
insert into request_items (request_id, name, category_id, quantity_required) values (:'m1', 'Van wrap', :'vb', 1) returning id as mb \gset
select submit_request(:'m1');
reset role;

select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select create_quotation(:'b1', 'USD') as qb \gset
update quotation_lines set unit_cost = 850 where quotation_id = :'qb';
select submit_quotation(:'qb');
select create_quotation(:'m1', 'USD') as qm \gset
update quotation_lines set unit_cost = 2 where quotation_id = :'qm';
select submit_quotation(:'qm');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select decide_quotation(:'qb', 'approve', null, null);
select decide_quotation(:'qm', 'approve', null, null);
select t.eq((select status from printing_requests where id = :'b1'), 'ready_for_branding'::request_status, 'branding request goes straight to Ready for Branding');
select t.eq((select status from request_items where id = :'mb'), 'ready_for_branding'::request_status, 'branding item in mixed request ready for branding');
select t.eq((select status from request_items where id = :'mp'), 'ready_for_production'::request_status, 'print item in mixed request ready for production');
select t.expect_error($$select sign_off_branding('$$ || :'bi' || $$')$$, 'not marked');
reset role;

select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select t.expect_error($$select record_production_progress('$$ || :'bi' || $$', 'printing_in_progress', 1, 0, 0, 0)$$, 'branding job');
select t.expect_error($$select record_branding_progress('$$ || :'mp' || $$', 'branding_in_progress')$$, 'print item');
select record_branding_progress(:'bi', 'branding_in_progress', 'Truck in the bay', harare_today() + 1);
select t.eq((select status from printing_requests where id = :'b1'), 'branding_in_progress'::request_status, 'branding in progress');
select record_branding_progress(:'bi', 'branding_completed', 'Wrap applied');
select t.eq((select status from printing_requests where id = :'b1'), 'branding_completed'::request_status, 'awaiting sign-off');
select t.eq((select production_pct from v_request_overview where id = :'b1'), 100.0, 'branding complete = 100% production');
select t.expect_error(format($$select create_delivery(%L, 'DN-X', current_date, null, null, null, %L)$$, :'b1',
  jsonb_build_array(jsonb_build_object('item_id', :'bi', 'qty', 1))::text), 'signed off, not delivered');
-- kanban move on mixed request maps each item to its own kind of stage
select move_request_stage(:'m1', 'printing_in_progress');
select t.eq((select production_stage from request_items where id = :'mb'), 'branding_in_progress'::request_status, 'kanban: branding item -> branding in progress');
select t.eq((select production_stage from request_items where id = :'mp'), 'printing_in_progress'::request_status, 'kanban: print item -> printing');
reset role;

select set_config('request.jwt.claim.sub', :'req2', false); set role authenticated;
select t.expect_error($$select sign_off_branding('$$ || :'bi' || $$')$$, 'Only the requester');
reset role;
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
select t.expect_error($$select request_branding_rework('$$ || :'bi' || $$', '')$$, 'Describe');
select request_branding_rework(:'bi', 'Logo is crooked on the passenger side');
select t.eq((select status from printing_requests where id = :'b1'), 'branding_in_progress'::request_status, 'rework sends job back');
reset role;
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select record_branding_progress(:'bi', 'branding_completed', 'Fixed');
reset role;
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
select sign_off_branding(:'bi', 'Looks great');
select t.eq((select status from printing_requests where id = :'b1'), 'completed'::request_status, 'signed off -> completed');
select t.eq((select delivery_pct from v_request_overview where id = :'b1'), 100.0, 'branding sign-off = 100% complete');
select t.eq((select qty_outstanding from v_request_overview where id = :'b1'), 0.00::numeric, 'nothing outstanding');
reset role;
-- billboards & signage are branding jobs too
select id as sg from print_categories where name='Signage' \gset
select id as bb from print_categories where name='Billboards' \gset
select t.eq((select count(*) from print_categories where name in ('Billboards','Signage') and job_type = 'branding'), 2::bigint, 'billboards & signage are branding categories');
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
insert into printing_requests (title, brand_id, required_by, requested_by) values ('Outlet signage', :'fizzi', harare_today() + 7, auth.uid()) returning id as s1 \gset
insert into request_items (request_id, name, category_id, quantity_required, branding_site) values (:'s1', 'Fascia sign', :'sg', 4, 'OK Mart, Samora Machel Ave, Harare') returning job_type as sjt, quantity_required as sq \gset
insert into request_items (request_id, name, category_id, quantity_required) values (:'s1', 'Highway billboard', :'bb', 1) returning job_type as bbjt \gset
select t.eq(:'sjt'::text, 'branding', 'signage item is a branding job');
select t.eq(:'bbjt'::text, 'branding', 'billboard item is a branding job');
select t.eq(:'sq'::numeric, 1::numeric, 'signage has no quantity');
reset role;
select 'BRANDING TESTS PASSED' as result;
