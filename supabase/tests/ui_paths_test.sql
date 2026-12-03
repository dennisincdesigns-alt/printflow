\set ON_ERROR_STOP 1
set client_min_messages = notice;
select id as req from auth.users where email='req@probottlers.test' \gset
select id as gfadmin from auth.users where email='admin@giraffe.test' \gset
select id as pbadmin from auth.users where email='admin@probottlers.test' \gset
-- requester: draft with items, renumber, duplicate, then delete draft
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
insert into printing_requests (title, requested_by) values ('Temp draft', auth.uid()) returning id as d \gset
insert into request_items (request_id, name, quantity_required) values (:'d','A',1),(:'d','B',2);
update request_items set line_no = line_no + 1000 where request_id = :'d';
update request_items set line_no = line_no - 1000 where request_id = :'d';
select duplicate_request(:'d', false, null) as d2 \gset
select t.eq((select count(*) from request_items where request_id = :'d2'), 2::bigint, 'duplicate copies items');
delete from printing_requests where id = :'d';
delete from printing_requests where id = :'d2';
select t.eq((select count(*) from printing_requests where id in (:'d', :'d2')), 0::bigint, 'drafts deleted with cascades');
-- mention notification
select id as r2 from printing_requests where title like 'H2GO%' \gset
insert into comments (request_id, body, visibility, mentions) values (:'r2', 'hi @[Gugu](x)', 'shared', array[:'gfadmin'::uuid]);
reset role;
select t.eq((select count(*) from notifications where type='mention' and user_id = :'gfadmin'), 1::bigint, 'mention notification');
-- Giraffe: new draft quotation on a fresh request, then delete it
select set_config('request.jwt.claim.sub', :'pbadmin', false); set role authenticated;
insert into printing_requests (title, brand_id, required_by, requested_by) values ('Q del', (select id from brands limit 1), current_date + 5, auth.uid()) returning id as r3 \gset
insert into request_items (request_id, name, quantity_required) values (:'r3','X',5);
select submit_request(:'r3');
reset role;
select set_config('request.jwt.claim.sub', :'gfadmin', false); set role authenticated;
select create_quotation(:'r3', 'USD') as q \gset
update quotations set notes = 'n', currency = 'ZiG' where id = :'q';
delete from quotations where id = :'q';
select t.eq((select count(*) from quotations where id = :'q'), 0::bigint, 'draft quotation deleted');
select create_quotation(:'r3', 'USD') as q2 \gset
select t.eq((select count(*) from quotation_lines where quotation_id = :'q2'), 1::bigint, 'recreated after delete');
-- views readable
select count(*) as overview_rows from v_request_overview;
select count(*) as cost_rows from v_cost_sheet;
select currency, total_approved from v_finance_summary;
reset role;
select set_config('request.jwt.claim.sub', :'req', false); set role authenticated;
select t.eq((select count(*) from v_cost_sheet where requested_by <> auth.uid()), 0::bigint, 'requester sees only own-request costs');
select t.eq((select count(*) from v_invoice_status), 0::bigint, 'requester has no invoice access');
