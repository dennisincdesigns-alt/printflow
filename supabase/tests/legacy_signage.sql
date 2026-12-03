\set ON_ERROR_STOP 1
-- v1 data: a Signage job in printing, before Billboards/Signage became branding jobs
select id as req from auth.users where email='req@probottlers.test' \gset
select id as gfadmin from auth.users where email='admin@giraffe.test' \gset
select id as pbadmin from auth.users where email='admin@probottlers.test' \gset
select id as prod from auth.users where email='prod@giraffe.test' \gset
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
insert into printing_requests (title, brand_id, required_by, requested_by) values ('LIVE SIGNAGE JOB', (select id from brands limit 1), harare_today() + 3, auth.uid()) returning id as r \gset
insert into request_items (request_id, name, quantity_required, category_id, proof_required) values (:'r', 'Shop sign', 2, (select id from print_categories where name='Signage'), false) returning id as i \gset
select submit_request(:'r');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select create_quotation(:'r', 'USD') as q \gset
update quotation_lines set unit_cost = 300 where quotation_id = :'q';
select submit_quotation(:'q');
reset role;
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
select decide_quotation(:'q', 'approve', null, null);
reset role;
select set_config('request.jwt.claim.sub', :'prod', false); set role authenticated;
select record_production_progress(:'i', 'printing_in_progress', 0, 0, 0, 0, null, false);
reset role;
