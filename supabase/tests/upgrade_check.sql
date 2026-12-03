\set ON_ERROR_STOP 1
set client_min_messages = notice;
-- after applying 0006 + 0007 on a database that already holds v1 data
select t.eq((select count(*) from request_items where proof_required), 0::bigint, 'no item requires a proof');
select t.eq((select count(*) from request_items where status = 'awaiting_proof_approval' or production_stage = 'awaiting_proof_approval'), 0::bigint, 'no item waiting on proofs');
select t.eq((select count(*) from printing_requests where status = 'awaiting_proof_approval'), 0::bigint, 'no request waiting on proofs');
select t.eq((select count(*) from proof_versions where status = 'pending'), 0::bigint, 'pending proofs retired');
select t.eq((select job_type from print_categories where name = 'Vehicle Branding'), 'branding'::text, 'vehicle branding is a branding category');
select t.eq((select status from printing_requests where title = 'Fizzi summer activation'), 'completed'::request_status, 'completed request untouched');
select t.eq((select sum(total_approved_cost) from v_cost_sheet), (select sum(approved_total) from quotations where status in ('approved','partially_approved')), 'cost sheet still reconciles');
select t.eq((select production_stage from request_items i join printing_requests r on r.id = i.request_id where r.title = 'FIZZI TRUCK REBRANDING'), 'branding_in_progress'::request_status, 'live truck job converted to branding in progress');
select t.eq((select status from printing_requests where title = 'FIZZI TRUCK REBRANDING'), 'branding_in_progress'::request_status, 'truck request status follows');
select t.eq((select status from printing_requests where title = 'Poster awaiting proof'), 'ready_for_production'::request_status, 'proof-blocked request released to production');
select t.eq((select status from printing_requests where title = 'LIVE SIGNAGE JOB'), 'branding_in_progress'::request_status, 'live signage job converted to branding in progress');
select t.eq((select quantity_required from request_items i join printing_requests r on r.id = i.request_id where r.title = 'LIVE SIGNAGE JOB'), 1.00::numeric, 'converted signage job has no quantity');
select 'UPGRADE CHECK PASSED' as result;
