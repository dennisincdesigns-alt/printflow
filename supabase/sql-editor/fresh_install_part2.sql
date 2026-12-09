-- PrintFlow FRESH INSTALL, part 2 of 2 (run after part 1).

-- ===== migrations/20261203000007_simplified_workflow.sql =====
-- =====================================================================
-- PrintFlow 0007: simplified workflow
--   * Print proofs are no longer used: nothing waits for proof approval.
--   * Branding jobs (e.g. Vehicle Branding): no quantities. Stages are
--     Ready for Branding -> Branding in Progress -> Branding Completed,
--     then Probottlers signs the job off (instead of delivery & receipt).
-- Run AFTER 0006 has been run on its own.
-- =====================================================================

-- ---------------------------------------------------------------- columns
alter table print_categories
  add column if not exists job_type text not null default 'print' check (job_type in ('print','branding'));

update print_categories set job_type = 'branding' where name in ('Vehicle Branding');

alter table request_items
  add column if not exists job_type text not null default 'print' check (job_type in ('print','branding')),
  add column if not exists vehicle_registration text,
  add column if not exists vehicle_description text,
  add column if not exists branding_site text,
  add column if not exists scheduled_for date,
  add column if not exists signed_off_at timestamptz,
  add column if not exists signed_off_by uuid references profiles(id),
  add column if not exists sign_off_note text;

alter table request_items alter column proof_required set default false;

-- ---------------------------------------------------------------- item type trigger
-- Fires before the guard trigger (name sorts first). Derives the job type from the
-- category, keeps branding jobs at "1 job", and maps generic stages to branding stages.
create or replace function public.item_job_type() returns trigger
language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' or new.category_id is distinct from old.category_id then
    new.job_type := coalesce((select job_type from print_categories where id = new.category_id), 'print');
  end if;
  new.proof_required := false;
  if new.job_type = 'branding' then
    if tg_op = 'INSERT' or new.qty_delivered = 0 then
      new.quantity_required := 1;
    end if;
    new.uom := 'job';
    if new.production_stage = 'ready_for_production' then new.production_stage := 'ready_for_branding'; end if;
  elsif new.production_stage in ('ready_for_branding','branding_in_progress','branding_completed') then
    raise exception 'Branding stages only apply to branding jobs';
  end if;
  return new;
end $$;

drop trigger if exists t_items_0_jobtype on request_items;
create trigger t_items_0_jobtype before insert or update on request_items
for each row execute function item_job_type();

-- ---------------------------------------------------------------- remove proofs from live data
-- 1) items that are branding by category become branding jobs (only if nothing was delivered yet)
update request_items i set
  job_type = 'branding',
  production_stage = case
    when i.production_stage in ('ready_for_production','awaiting_proof_approval') then 'ready_for_branding'::request_status
    when i.production_stage in ('printing_in_progress','finishing','quality_control') then 'branding_in_progress'::request_status
    when i.production_stage = 'ready_for_dispatch' then 'branding_completed'::request_status
    else i.production_stage end,
  qty_printed = case when i.production_stage = 'ready_for_dispatch' then 1 else 0 end,
  qty_qc_passed = case when i.production_stage = 'ready_for_dispatch' then 1 else 0 end,
  qty_rejected = 0,
  qty_ready_dispatch = case when i.production_stage = 'ready_for_dispatch' then 1 else 0 end
from print_categories c
where c.id = i.category_id and c.job_type = 'branding' and i.job_type = 'print'
  and i.qty_delivered = 0 and i.qty_accepted = 0 and i.qty_closed = 0 and i.status <> 'completed';

-- 2) nothing waits for a proof any more
update request_items set proof_required = false where proof_required;
update request_items set production_stage = 'ready_for_production'
 where production_stage = 'awaiting_proof_approval' and job_type = 'print';
update request_items set production_stage = 'ready_for_branding'
 where production_stage = 'awaiting_proof_approval' and job_type = 'branding';
update proof_versions set status = 'superseded' where status = 'pending';

alter table request_items drop constraint if exists request_items_no_proofs;
alter table request_items add constraint request_items_no_proofs check (proof_required = false);

-- ---------------------------------------------------------------- revised functions
create or replace function public.record_production_progress(
  p_item uuid, p_stage request_status,
  p_printed numeric, p_qc_passed numeric, p_rejected numeric, p_ready numeric,
  p_note text default null, p_is_challenge boolean default false
) returns uuid language plpgsql security definer set search_path = public as $$
declare it request_items%rowtype; req printing_requests%rowtype; uid uuid;
begin
  perform require(public.has_role('gf_admin','gf_production'), 'Only Giraffe can record production progress');
  select * into it from request_items where id = p_item for update;
  perform require(found, 'Item not found');
  select * into req from printing_requests where id = it.request_id;
  perform require(req.status not in ('on_hold','cancelled','completed'), 'This request is on hold or closed');
  perform require(not it.is_cancelled, 'This item was cancelled');
  perform require(it.job_type = 'print', 'This is a branding job. Use the branding steps instead of print quantities.');
  perform require(has_live_approved_quote(it.request_id), 'Production cannot start before the quotation is approved');
  perform require(p_stage in ('ready_for_production','printing_in_progress','finishing','quality_control','ready_for_dispatch'),
    'Choose a production stage');
  p_printed := coalesce(p_printed, it.qty_printed); p_qc_passed := coalesce(p_qc_passed, it.qty_qc_passed);
  p_rejected := coalesce(p_rejected, it.qty_rejected); p_ready := coalesce(p_ready, it.qty_ready_dispatch);
  perform require(least(p_printed, p_qc_passed, p_rejected, p_ready) >= 0, 'Quantities cannot be negative');
  perform require(p_qc_passed + p_rejected <= p_printed, 'Passed + rejected cannot exceed the printed quantity');
  perform require(p_ready <= p_qc_passed, 'Ready for dispatch cannot exceed the quantity that passed quality control');
  perform require(p_ready >= it.qty_delivered, 'Ready for dispatch cannot be less than the quantity already delivered');
  perform require(p_stage <> 'ready_for_dispatch' or p_ready > 0, 'Record the quantity ready for dispatch');

  update request_items set production_stage = p_stage, qty_printed = p_printed, qty_qc_passed = p_qc_passed,
    qty_rejected = p_rejected, qty_ready_dispatch = p_ready
  where id = p_item;

  insert into production_updates (request_id, item_id, stage, qty_printed, qty_qc_passed, qty_rejected, qty_ready_dispatch, note, is_challenge, author_id)
  values (it.request_id, p_item, p_stage, p_printed, p_qc_passed, p_rejected, p_ready, p_note, p_is_challenge, auth.uid())
  returning id into uid;

  perform log_activity(it.request_id, 'production', uid, case when p_is_challenge then 'production_challenge' else 'production_update' end,
    it.production_stage::text, p_stage::text,
    jsonb_build_object('item', it.name, 'printed', p_printed, 'qc_passed', p_qc_passed, 'rejected', p_rejected, 'ready', p_ready, 'note', p_note),
    'shared', p_item);
  perform recompute_item_status(p_item);
  perform recompute_request_status(it.request_id);
  perform notify(request_pb_people(it.request_id), case when p_is_challenge then 'production_challenge' else 'production_update' end,
    format('%s: %s — %s', it.name, initcap(replace(p_stage::text, '_', ' ')),
           case when p_is_challenge then 'production issue reported' else trim(to_char(p_qc_passed, 'FM999,999,990.##')) || ' passed QC' end),
    coalesce(p_note, request_label(it.request_id)), it.request_id);
  return uid;
end $$;

create or replace function public.recompute_request_status(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  req printing_requests%rowtype;
  n_active int; n_completed int; n_done int; n_delivering int; n_print int;
  min_stage request_status;
  s request_status;
begin
  select * into req from printing_requests where id = p_request for update;
  if req.status in ('draft','cancelled','on_hold','completed') then return; end if;
  if not public.has_live_approved_quote(p_request) then return; end if;

  select count(*) filter (where not is_cancelled),
         count(*) filter (where not is_cancelled and status = 'completed'),
         count(*) filter (where not is_cancelled and status in ('delivered','branding_completed','completed')),
         count(*) filter (where not is_cancelled and qty_delivered > 0),
         min(status) filter (where not is_cancelled),
         count(*) filter (where not is_cancelled and job_type = 'print')
    into n_active, n_completed, n_done, n_delivering, min_stage, n_print
    from request_items where request_id = p_request;

  if n_active = 0 then return; end if;
  if n_completed = n_active then s := 'completed';
  elsif n_done = n_active then s := case when n_print > 0 then 'delivered'::request_status else 'branding_completed'::request_status end;
  elsif n_delivering > 0 then s := 'partially_delivered';
  else s := min_stage;
  end if;

  if s is distinct from req.status then
    update printing_requests set status = s,
      completed_at = case when s = 'completed' then now() else null end
    where id = p_request;
    if s = 'completed' then
      perform notify(request_pb_people(p_request) || request_gf_people(p_request), 'completed',
        'Printing request completed', request_label(p_request), p_request);
    elsif s = 'branding_completed' then
      perform notify(request_pb_people(p_request), 'branding_completed',
        'Branding completed — please sign off', request_label(p_request), p_request);
    elsif s = 'ready_for_dispatch' then
      perform notify(request_pb_people(p_request), 'ready_for_dispatch',
        'Items are ready for dispatch', request_label(p_request), p_request);
    end if;
  end if;
end $$;

create or replace function public.create_delivery(
  p_request uuid, p_note_number text, p_dispatch_date date, p_expected_date date,
  p_location text, p_remarks text, p_items jsonb      -- [{"item_id": "...", "qty": 100}]
) returns uuid language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype; did uuid; e jsonb; it request_items%rowtype; q numeric;
begin
  perform require(public.has_role('gf_admin','gf_production'), 'Only Giraffe can record deliveries');
  select * into req from printing_requests where id = p_request for update;
  perform require(req.status not in ('draft','cancelled','completed','on_hold'), 'This request cannot receive deliveries');
  perform require(coalesce(trim(p_note_number), '') <> '', 'Enter the delivery note number');
  perform require(jsonb_array_length(coalesce(p_items, '[]'::jsonb)) > 0, 'Add at least one item to the delivery');

  insert into deliveries (request_id, delivery_note_number, dispatch_date, expected_date, location, remarks, created_by)
  values (p_request, trim(p_note_number), p_dispatch_date, p_expected_date, coalesce(p_location, req.delivery_location), p_remarks, auth.uid())
  returning id into did;

  for e in select * from jsonb_array_elements(p_items) loop
    q := (e->>'qty')::numeric;
    continue when q is null or q = 0;
    select * into it from request_items where id = (e->>'item_id')::uuid and request_id = p_request for update;
    perform require(found, 'Item does not belong to this request');
    perform require(not it.is_cancelled, format('"%s" was cancelled', it.name));
    perform require(it.job_type = 'print', format('"%s" is a branding job — it is signed off, not delivered', it.name));
    perform require(q > 0, 'Delivered quantities must be positive');
    perform require(it.qty_delivered + q <= it.qty_ready_dispatch,
      format('"%s": only %s ready for dispatch (%s already delivered)', it.name, it.qty_ready_dispatch, it.qty_delivered));
    insert into delivery_items (delivery_id, item_id, qty_delivered) values (did, it.id, q);
    perform recompute_item_delivery(it.id);
  end loop;
  perform require(exists (select 1 from delivery_items where delivery_id = did), 'Add at least one item to the delivery');

  perform log_activity(p_request, 'delivery', did, 'delivery_dispatched', null, null,
    jsonb_build_object('note', p_note_number, 'items', p_items));
  perform recompute_request_status(p_request);
  perform notify(request_pb_people(p_request), 'delivery_dispatched',
    'Delivery ' || p_note_number || ' dispatched — please confirm receipt', request_label(p_request), p_request,
    '/requests/' || p_request || '?tab=deliveries');
  return did;
end $$;

create or replace function public.run_deadline_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; today date := harare_today();
begin
  for r in
    select id, required_by, request_number, title from printing_requests
    where status not in ('draft','completed','cancelled','delivered','branding_completed') and not is_template and required_by is not null
      and required_by <= today + 2
  loop
    continue when exists (select 1 from notifications where request_id = r.id and type in ('deadline_soon','overdue')
                          and (created_at at time zone 'Africa/Harare')::date = today);
    if r.required_by < today then
      perform notify(request_pb_people(r.id) || request_gf_people(r.id), 'overdue',
        format('Overdue by %s day(s)', today - r.required_by), r.request_number || ' · ' || r.title, r.id);
    else
      perform notify(request_pb_people(r.id) || request_gf_people(r.id), 'deadline_soon',
        case when r.required_by = today then 'Due today' else format('Due in %s day(s)', r.required_by - today) end,
        r.request_number || ' · ' || r.title, r.id);
    end if;
    n := n + 1;
  end loop;
  -- invoices past due
  insert into notifications (user_id, type, title, body, request_id, link)
  select u, 'payment_overdue', 'Invoice ' || i.invoice_number || ' is past due', null, i.request_id, '/invoices?invoice=' || i.id
  from invoices i cross join lateral unnest(array(select users_with_roles('pb_admin','pb_finance','gf_admin'))) u
  where not i.is_void and i.due_date < today and i.amount > invoice_paid(i.id)
    and not exists (select 1 from notifications x where x.link = '/invoices?invoice=' || i.id and x.type = 'payment_overdue'
                    and x.user_id = u and x.created_at > now() - interval '7 days');
  return n;
end $$;

-- ---------------------------------------------------------------- overview view (adds branding_count / print_count)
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
     and r.status not in ('draft','completed','cancelled','delivered','branding_completed')) as is_overdue,
  (r.required_by - public.harare_today()) as days_to_deadline,
  dl.last_delivery_date,
  exists (select 1 from favourites f where f.request_id = r.id and f.user_id = auth.uid()) as is_favourite,
  coalesce(it.branding_count, 0) as branding_count,
  coalesce(it.print_count, 0) as print_count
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
         array_remove(array_agg(distinct c.name), null) as categories,
         count(*) filter (where i.job_type = 'branding') as branding_count,
         count(*) filter (where i.job_type = 'print') as print_count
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


-- ---------------------------------------------------------------- branding RPCs
create or replace function public.record_branding_progress(
  p_item uuid, p_stage request_status, p_note text default null, p_scheduled_for date default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare it request_items%rowtype; req printing_requests%rowtype; uid uuid; done numeric;
begin
  perform require(public.has_role('gf_admin','gf_production'), 'Only Giraffe can update branding jobs');
  select * into it from request_items where id = p_item for update;
  perform require(found, 'Item not found');
  perform require(it.job_type = 'branding', 'This is a print item — record print quantities instead');
  select * into req from printing_requests where id = it.request_id;
  perform require(req.status not in ('on_hold','cancelled','completed'), 'This request is on hold or closed');
  perform require(not it.is_cancelled, 'This item was cancelled');
  perform require(has_live_approved_quote(it.request_id), 'Branding cannot start before the quotation is approved');
  perform require(it.signed_off_at is null, 'This branding job has already been signed off');
  perform require(p_stage in ('ready_for_branding','branding_in_progress','branding_completed'), 'Choose a branding stage');
  done := case when p_stage = 'branding_completed' then 1 else 0 end;

  update request_items set production_stage = p_stage, scheduled_for = coalesce(p_scheduled_for, scheduled_for),
    qty_printed = done, qty_qc_passed = done, qty_rejected = 0, qty_ready_dispatch = done
  where id = p_item;

  insert into production_updates (request_id, item_id, stage, qty_printed, qty_qc_passed, qty_rejected, qty_ready_dispatch, note, author_id)
  values (it.request_id, p_item, p_stage, done, done, 0, done, p_note, auth.uid())
  returning id into uid;

  perform log_activity(it.request_id, 'production', uid, 'branding_update', it.production_stage::text, p_stage::text,
    jsonb_build_object('item', it.name, 'note', p_note, 'scheduled_for', p_scheduled_for), 'shared', p_item);
  perform recompute_item_status(p_item);
  perform recompute_request_status(it.request_id);
  perform notify(request_pb_people(it.request_id), 'branding_update',
    format('%s: %s', it.name, case p_stage when 'ready_for_branding' then 'ready for branding'
                                           when 'branding_in_progress' then 'branding in progress'
                                           else 'branding completed — please sign off' end),
    coalesce(p_note, request_label(it.request_id)), it.request_id);
  return uid;
end $$;

-- Probottlers accepts a completed branding job
create or replace function public.sign_off_branding(p_item uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare it request_items%rowtype; req printing_requests%rowtype;
begin
  select * into it from request_items where id = p_item for update;
  perform require(found and it.job_type = 'branding', 'Branding job not found');
  select * into req from printing_requests where id = it.request_id;
  perform require(public.has_role('pb_admin') or (public.has_role('pb_requester') and req.requested_by = auth.uid()),
    'Only the requester or a Probottlers administrator can sign off branding');
  perform require(it.production_stage = 'branding_completed' and it.signed_off_at is null, 'Giraffe has not marked this branding job as completed yet');
  update request_items set qty_delivered = 1, qty_accepted = 1, signed_off_at = now(), signed_off_by = auth.uid(), sign_off_note = p_note
  where id = p_item;
  perform log_activity(it.request_id, 'item', it.id, 'branding_signed_off', null, null, jsonb_build_object('item', it.name, 'note', p_note), 'shared', it.id);
  perform recompute_item_status(p_item);
  perform recompute_request_status(it.request_id);
  perform notify(request_gf_people(it.request_id), 'branding_signed_off', it.name || ' signed off by Probottlers', p_note, it.request_id);
end $$;

-- Probottlers sends a completed branding job back for fixes
create or replace function public.request_branding_rework(p_item uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare it request_items%rowtype; req printing_requests%rowtype;
begin
  select * into it from request_items where id = p_item for update;
  perform require(found and it.job_type = 'branding', 'Branding job not found');
  select * into req from printing_requests where id = it.request_id;
  perform require(public.has_role('pb_admin') or (public.has_role('pb_requester') and req.requested_by = auth.uid()),
    'Only the requester or a Probottlers administrator can request rework');
  perform require(it.production_stage = 'branding_completed' and it.signed_off_at is null, 'Only completed, unsigned branding jobs can be sent back');
  perform require(coalesce(trim(p_note), '') <> '', 'Describe what needs fixing');
  update request_items set production_stage = 'branding_in_progress', qty_printed = 0, qty_qc_passed = 0, qty_ready_dispatch = 0 where id = p_item;
  perform log_activity(it.request_id, 'item', it.id, 'branding_rework', null, null, jsonb_build_object('item', it.name, 'note', p_note), 'shared', it.id);
  perform recompute_item_status(p_item);
  perform recompute_request_status(it.request_id);
  perform notify(request_gf_people(it.request_id), 'branding_rework', it.name || ': rework requested', p_note, it.request_id);
end $$;

-- Kanban moves now understand branding jobs as well as print items
create or replace function public.move_request_stage(p_request uuid, p_target request_status) returns void
language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype; it record; t request_status;
begin
  select * into req from printing_requests where id = p_request;
  perform require(found, 'Request not found');
  if p_target = req.status then return; end if;
  if p_target = 'awaiting_quotation' and req.status = 'request_submitted' then
    perform acknowledge_request(p_request); return;
  end if;
  if p_target in ('ready_for_production','ready_for_branding','printing_in_progress','branding_in_progress',
                  'finishing','quality_control','ready_for_dispatch') then
    perform require(public.has_role('gf_admin','gf_production'), 'Only Giraffe can move jobs between production stages');
    for it in select * from request_items where request_id = p_request and not is_cancelled
              and status not in ('delivered','completed','branding_completed') loop
      if it.job_type = 'branding' then
        t := case when p_target in ('ready_for_production','ready_for_branding') then 'ready_for_branding'::request_status
                  when p_target = 'ready_for_dispatch' then 'branding_completed'::request_status
                  else 'branding_in_progress'::request_status end;
        perform record_branding_progress(it.id, t, 'Moved on production board', null);
      else
        t := case when p_target = 'ready_for_branding' then 'ready_for_production'::request_status
                  when p_target = 'branding_in_progress' then 'printing_in_progress'::request_status
                  else p_target end;
        perform record_production_progress(it.id, t,
          it.qty_printed, it.qty_qc_passed, it.qty_rejected,
          case when t = 'ready_for_dispatch' and it.qty_ready_dispatch = 0 then it.qty_qc_passed else it.qty_ready_dispatch end,
          'Moved on production board', false);
      end if;
    end loop;
    return;
  end if;
  raise exception 'This move needs a specific action (quotation approval, delivery, receipt or sign-off) from the request page';
end $$;

-- ---------------------------------------------------------------- privileges
revoke execute on function public.item_job_type() from public, anon, authenticated;
grant execute on function
  public.record_branding_progress(uuid, request_status, text, date),
  public.sign_off_branding(uuid, text),
  public.request_branding_rework(uuid, text)
to authenticated;
grant execute on all functions in schema public to service_role;
grant select on v_request_overview to authenticated;

-- ---------------------------------------------------------------- bring existing requests up to date
do $$ declare r record; begin
  for r in select id from request_items loop perform public.recompute_item_status(r.id); end loop;
  for r in select id from printing_requests where status = 'awaiting_proof_approval' loop
    update printing_requests set status = coalesce(
      (select min(status) from request_items where request_id = r.id and not is_cancelled), status) where id = r.id;
  end loop;
  for r in select id from printing_requests where status not in ('draft','cancelled','on_hold','completed') loop
    perform public.recompute_request_status(r.id);
  end loop;
end $$;

-- ===== migrations/20261203000008_billboards_signage.sql =====
-- =====================================================================
-- PrintFlow 0008: Billboards and Signage become branding jobs (like Vehicle Branding):
-- no quantities; Ready for Branding -> Branding in Progress -> Completed -> sign-off.
-- Safe to run more than once. Run AFTER 0006 and 0007.
-- =====================================================================
update print_categories set job_type = 'branding' where name in ('Vehicle Branding', 'Billboards', 'Signage');

-- Convert existing items in branding categories that haven't been delivered yet
with converted as (
  update request_items i set
    job_type = 'branding',
    production_stage = case
      when i.production_stage in ('ready_for_production','awaiting_proof_approval') then 'ready_for_branding'::request_status
      when i.production_stage in ('printing_in_progress','finishing','quality_control') then 'branding_in_progress'::request_status
      when i.production_stage = 'ready_for_dispatch' then 'branding_completed'::request_status
      else i.production_stage end,
    qty_printed = case when i.production_stage = 'ready_for_dispatch' then 1 else 0 end,
    qty_qc_passed = case when i.production_stage = 'ready_for_dispatch' then 1 else 0 end,
    qty_rejected = 0,
    qty_ready_dispatch = case when i.production_stage = 'ready_for_dispatch' then 1 else 0 end
  from print_categories c
  where c.id = i.category_id and c.job_type = 'branding' and i.job_type = 'print'
    and i.qty_delivered = 0 and i.qty_accepted = 0 and i.qty_closed = 0 and i.status <> 'completed'
  returning i.id, i.request_id
)
select count(*) as converted_items from converted;

do $$ declare r record; begin
  for r in select id from request_items where job_type = 'branding' loop perform public.recompute_item_status(r.id); end loop;
  for r in select distinct request_id as id from request_items where job_type = 'branding' loop perform public.recompute_request_status(r.id); end loop;
end $$;

-- ===== migrations/20261209000010_inventory.sql =====
-- =====================================================================
-- PrintFlow 0010: Inventory management (Probottlers only)
--  * New role pb_inventory (Inventory Manager): inventory + can place
--    printing orders (requests) like a requester.
--  * Accepted delivery quantities flow into stock automatically.
--  * Inventory Manager records distributions (stock out) and stock counts.
--  * Only Probottlers Admins and Inventory Managers can see inventory.
-- Run AFTER 0009 has been run on its own.
-- =====================================================================

-- ---------------------------------------------------------------- Inventory Manager can place orders like a requester
create or replace function public.guard_request_update() returns trigger language plpgsql as $$
declare
  pre_quote boolean := old.status in ('draft','request_submitted','awaiting_quotation');
  r app_role := public.auth_role();
begin
  if public.is_trusted_context() then return new; end if;

  if new.request_number is distinct from old.request_number
     or new.status is distinct from old.status
     or new.requested_by is distinct from old.requested_by
     or new.submitted_at is distinct from old.submitted_at
     or new.completed_at is distinct from old.completed_at
     or new.cancelled_at is distinct from old.cancelled_at
     or new.hold_from_status is distinct from old.hold_from_status
     or new.quoted_currency is distinct from old.quoted_currency
     or new.close_reason is distinct from old.close_reason
     or new.duplicated_from is distinct from old.duplicated_from then
    raise exception 'Workflow fields can only change through PrintFlow actions';
  end if;

  if old.status in ('completed','cancelled') then
    if (to_jsonb(new) - 'is_archived' - 'updated_at') <> (to_jsonb(old) - 'is_archived' - 'updated_at') then
      raise exception 'Completed or cancelled requests are locked';
    end if;
    return new;
  end if;

  if r in ('gf_admin') then
    if (to_jsonb(new) - 'assigned_to' - 'updated_at') <> (to_jsonb(old) - 'assigned_to' - 'updated_at') then
      raise exception 'Giraffe can only change the production assignment of a request';
    end if;
    return new;
  end if;

  if r in ('pb_admin','pb_requester','pb_inventory') then
    if new.assigned_to is distinct from old.assigned_to then
      raise exception 'Production assignment is managed by Giraffe';
    end if;
    if not pre_quote and (
         new.title is distinct from old.title or new.brand_id is distinct from old.brand_id
      or new.department is distinct from old.department or new.campaign is distinct from old.campaign
      or new.delivery_location is distinct from old.delivery_location
      or new.instructions is distinct from old.instructions) then
      raise exception 'Request details are locked once quoting has started. Use comments to request changes.';
    end if;
    return new;
  end if;

  raise exception 'You do not have permission to edit this request';
end $$;

create or replace function public.guard_item_write() returns trigger language plpgsql as $$
declare
  req printing_requests%rowtype;
  r app_role := public.auth_role();
begin
  if public.is_trusted_context() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  select * into req from printing_requests where id = coalesce(new.request_id, old.request_id);

  if tg_op = 'INSERT' then
    perform require(r in ('pb_admin','pb_requester','pb_inventory'), 'Only Probottlers can add printing items');
    perform require(req.status in ('draft','request_submitted','awaiting_quotation'),
      'Items can only be added before quoting starts');
    if new.line_no is null then
      select coalesce(max(line_no), 0) + 1 into new.line_no from request_items where request_id = new.request_id;
    end if;
    new.status := req.status; new.production_stage := req.status;
    new.qty_printed := 0; new.qty_qc_passed := 0; new.qty_rejected := 0; new.qty_ready_dispatch := 0;
    new.qty_delivered := 0; new.qty_accepted := 0; new.qty_closed := 0; new.is_cancelled := false;
    new.assigned_to := null;
    return new;
  elsif tg_op = 'DELETE' then
    perform require(r in ('pb_admin','pb_requester','pb_inventory') and req.status in ('draft','request_submitted','awaiting_quotation'),
      'Items can only be removed before quoting starts');
    perform require(not exists (select 1 from quotation_lines where request_item_id = old.id),
      'This item already appears on a quotation');
    return old;
  end if;

  -- UPDATE
  if new.request_id is distinct from old.request_id or new.status is distinct from old.status
     or new.production_stage is distinct from old.production_stage
     or new.is_cancelled is distinct from old.is_cancelled
     or new.qty_printed is distinct from old.qty_printed or new.qty_qc_passed is distinct from old.qty_qc_passed
     or new.qty_rejected is distinct from old.qty_rejected or new.qty_ready_dispatch is distinct from old.qty_ready_dispatch
     or new.qty_delivered is distinct from old.qty_delivered or new.qty_accepted is distinct from old.qty_accepted
     or new.qty_closed is distinct from old.qty_closed or new.closed_reason is distinct from old.closed_reason then
    raise exception 'Production and delivery quantities can only change through PrintFlow actions';
  end if;

  if r = 'gf_admin' then
    if (to_jsonb(new) - 'assigned_to' - 'updated_at') <> (to_jsonb(old) - 'assigned_to' - 'updated_at') then
      raise exception 'Giraffe can only change the production assignment of an item';
    end if;
    return new;
  end if;

  perform require(r in ('pb_admin','pb_requester','pb_inventory'), 'You do not have permission to edit this item');
  perform require(new.assigned_to is not distinct from old.assigned_to, 'Production assignment is managed by Giraffe');
  perform require(req.status in ('draft','request_submitted','awaiting_quotation'),
    'Item specifications are locked once quoting has started. Use comments to request changes.');
  return new;
end $$;

create or replace function public.submit_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype;
begin
  select * into req from printing_requests where id = p_request for update;
  perform require(found, 'Request not found');
  perform require(public.has_role('pb_admin') or (public.has_role('pb_requester','pb_inventory') and req.requested_by = auth.uid()),
    'Only the requester or a Probottlers administrator can submit this request');
  perform require(req.status = 'draft', 'Only drafts can be submitted');
  perform require(req.brand_id is not null, 'Choose a brand before submitting');
  perform require(req.required_by is not null, 'Set a required delivery date before submitting');
  perform require(exists (select 1 from request_items where request_id = p_request), 'Add at least one printing item');

  update printing_requests set submitted_at = now() where id = p_request;
  perform set_request_status(p_request, 'request_submitted');
  perform notify(array(select users_with_roles('gf_admin')), 'new_request',
    'New printing request — quotation needed', request_label(p_request), p_request);
end $$;

create or replace function public.cancel_request(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype;
begin
  select * into req from printing_requests where id = p_request for update;
  perform require(found, 'Request not found');
  perform require(public.has_role('pb_admin')
    or (public.has_role('pb_requester','pb_inventory') and req.requested_by = auth.uid() and req.status in ('draft','request_submitted','awaiting_quotation')),
    'You cannot cancel this request');
  perform require(req.status not in ('completed','cancelled'), 'Request is already closed');
  perform require(not exists (select 1 from invoices where request_id = p_request and not is_void),
    'This request has invoices. Void or settle them before cancelling.');
  perform require(coalesce(trim(p_reason), '') <> '', 'Give a reason for cancelling');
  update printing_requests set status = 'cancelled', cancelled_at = now(), close_reason = p_reason where id = p_request;
  update request_items set status = 'cancelled' where request_id = p_request;
  update quotations set status = 'superseded' where request_id = p_request and status in ('draft','submitted');
  if req.status <> 'draft' then
    perform notify(request_gf_people(p_request), 'cancelled', 'Printing request cancelled', p_reason, p_request);
  end if;
end $$;

create or replace function public.duplicate_request(p_request uuid, p_as_template boolean default false, p_template_name text default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare src printing_requests%rowtype; new_id uuid;
begin
  perform require(public.has_role('pb_admin','pb_requester','pb_inventory'), 'Only Probottlers users can duplicate requests');
  select * into src from printing_requests where id = p_request;
  perform require(found, 'Request not found');
  perform require(src.status <> 'draft' or src.requested_by = auth.uid() or public.has_role('pb_admin'), 'Request not found');

  insert into printing_requests (title, brand_id, department, requested_by, priority, campaign, delivery_location,
                                 instructions, is_template, template_name, recurrence, duplicated_from, status)
  values (case when p_as_template then coalesce(p_template_name, src.title) else src.title || ' (copy)' end,
          src.brand_id, src.department, auth.uid(), src.priority, src.campaign, src.delivery_location,
          src.instructions, p_as_template, case when p_as_template then coalesce(p_template_name, src.title) end,
          src.recurrence, src.id, 'draft')
  returning id into new_id;

  insert into request_items (request_id, line_no, name, description, brand_id, category_id, quantity_required, uom,
    width, height, dim_unit, material, print_method, colour_spec, finishing, lamination, installation,
    special_instructions, proof_required, status, production_stage)
  select new_id, line_no, name, description, brand_id, category_id, quantity_required, uom, width, height, dim_unit,
    material, print_method, colour_spec, finishing, lamination, installation, special_instructions, proof_required,
    'draft', 'draft'
  from request_items where request_id = p_request and not is_cancelled;

  -- reuse artwork & reference files (same stored objects)
  insert into attachments (request_id, item_id, kind, visibility, bucket, storage_path, file_name, mime_type, size_bytes, uploaded_by, company_id)
  select new_id, ni.id, a.kind, a.visibility, a.bucket, a.storage_path, a.file_name, a.mime_type, a.size_bytes, auth.uid(), public.auth_company_id()
  from attachments a
  left join request_items oi on oi.id = a.item_id
  left join request_items ni on ni.request_id = new_id and ni.line_no = oi.line_no
  where a.request_id = p_request and a.kind in ('artwork','reference') and a.visibility <> 'giraffe_internal';

  perform log_activity(new_id, 'request', new_id, 'duplicated', null, null, jsonb_build_object('from', src.request_number));
  return new_id;
end $$;

create or replace function public.confirm_delivery_receipt(
  p_delivery uuid, p_items jsonb, p_feedback text default null, p_actual_date date default null
) returns void language plpgsql security definer set search_path = public as $$
declare d deliveries%rowtype; req printing_requests%rowtype; e jsonb; di delivery_items%rowtype; issues boolean := false;
begin
  select * into d from deliveries where id = p_delivery for update;
  perform require(found, 'Delivery not found');
  select * into req from printing_requests where id = d.request_id for update;
  perform require(public.has_role('pb_admin') or (public.has_role('pb_requester','pb_inventory') and req.requested_by = auth.uid()),
    'Only the requester or a Probottlers administrator can confirm receipt');
  perform require(d.status = 'dispatched', 'Receipt for this delivery has already been confirmed');

  for e in select * from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) loop
    select * into di from delivery_items where id = (e->>'delivery_item_id')::uuid and delivery_id = p_delivery for update;
    perform require(found, 'Delivery line not found');
    update delivery_items set
      qty_accepted = coalesce((e->>'accepted')::numeric, 0),
      qty_damaged  = coalesce((e->>'damaged')::numeric, 0),
      qty_missing  = coalesce((e->>'missing')::numeric, 0),
      quality_notes = e->>'notes'
    where id = di.id;
    if coalesce((e->>'damaged')::numeric, 0) + coalesce((e->>'missing')::numeric, 0) > 0 then issues := true; end if;
  end loop;
  -- lines not mentioned are accepted in full
  update delivery_items set qty_accepted = qty_delivered
   where delivery_id = p_delivery
     and id not in (select (x->>'delivery_item_id')::uuid from jsonb_array_elements(coalesce(p_items,'[]'::jsonb)) x);

  update deliveries set status = case when issues then 'disputed'::delivery_status else 'received'::delivery_status end,
    received_by = auth.uid(), received_at = now(), receipt_feedback = p_feedback,
    actual_date = coalesce(p_actual_date, harare_today())
  where id = p_delivery;

  perform recompute_item_delivery(item_id) from delivery_items where delivery_id = p_delivery;
  perform log_activity(d.request_id, 'delivery', d.id, case when issues then 'delivery_received_with_issues' else 'delivery_received' end,
    null, null, jsonb_build_object('note', d.delivery_note_number, 'feedback', p_feedback));
  perform recompute_request_status(d.request_id);
  perform notify(request_gf_people(d.request_id), 'delivery_received',
    'Delivery ' || d.delivery_note_number || case when issues then ' received with issues' else ' received' end,
    coalesce(p_feedback, request_label(d.request_id)), d.request_id, '/requests/' || d.request_id || '?tab=deliveries');
end $$;

create or replace function public.sign_off_branding(p_item uuid, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare it request_items%rowtype; req printing_requests%rowtype;
begin
  select * into it from request_items where id = p_item for update;
  perform require(found and it.job_type = 'branding', 'Branding job not found');
  select * into req from printing_requests where id = it.request_id;
  perform require(public.has_role('pb_admin') or (public.has_role('pb_requester','pb_inventory') and req.requested_by = auth.uid()),
    'Only the requester or a Probottlers administrator can sign off branding');
  perform require(it.production_stage = 'branding_completed' and it.signed_off_at is null, 'Giraffe has not marked this branding job as completed yet');
  update request_items set qty_delivered = 1, qty_accepted = 1, signed_off_at = now(), signed_off_by = auth.uid(), sign_off_note = p_note
  where id = p_item;
  perform log_activity(it.request_id, 'item', it.id, 'branding_signed_off', null, null, jsonb_build_object('item', it.name, 'note', p_note), 'shared', it.id);
  perform recompute_item_status(p_item);
  perform recompute_request_status(it.request_id);
  perform notify(request_gf_people(it.request_id), 'branding_signed_off', it.name || ' signed off by Probottlers', p_note, it.request_id);
end $$;

create or replace function public.request_branding_rework(p_item uuid, p_note text) returns void
language plpgsql security definer set search_path = public as $$
declare it request_items%rowtype; req printing_requests%rowtype;
begin
  select * into it from request_items where id = p_item for update;
  perform require(found and it.job_type = 'branding', 'Branding job not found');
  select * into req from printing_requests where id = it.request_id;
  perform require(public.has_role('pb_admin') or (public.has_role('pb_requester','pb_inventory') and req.requested_by = auth.uid()),
    'Only the requester or a Probottlers administrator can request rework');
  perform require(it.production_stage = 'branding_completed' and it.signed_off_at is null, 'Only completed, unsigned branding jobs can be sent back');
  perform require(coalesce(trim(p_note), '') <> '', 'Describe what needs fixing');
  update request_items set production_stage = 'branding_in_progress', qty_printed = 0, qty_qc_passed = 0, qty_ready_dispatch = 0 where id = p_item;
  perform log_activity(it.request_id, 'item', it.id, 'branding_rework', null, null, jsonb_build_object('item', it.name, 'note', p_note), 'shared', it.id);
  perform recompute_item_status(p_item);
  perform recompute_request_status(it.request_id);
  perform notify(request_gf_people(it.request_id), 'branding_rework', it.name || ': rework requested', p_note, it.request_id);
end $$;
drop policy if exists requests_update on printing_requests;
create policy requests_update on printing_requests for update to authenticated
  using (public.has_role('pb_admin','gf_admin') or (public.has_role('pb_requester','pb_inventory') and requested_by = auth.uid()))
  with check (true);
drop policy if exists items_write on request_items;
create policy items_write on request_items for insert to authenticated
  with check (public.has_role('pb_admin') or (public.has_role('pb_requester','pb_inventory') and public.owns_request(request_id)));
drop policy if exists items_update on request_items;
create policy items_update on request_items for update to authenticated
  using (public.has_role('pb_admin','gf_admin') or (public.has_role('pb_requester','pb_inventory') and public.owns_request(request_id)))
  with check (true);
drop policy if exists items_delete on request_items;
create policy items_delete on request_items for delete to authenticated
  using (public.has_role('pb_admin') or (public.has_role('pb_requester','pb_inventory') and public.owns_request(request_id)));
drop policy if exists quotes_read on quotations;
create policy quotes_read on quotations for select to authenticated using (
  public.has_role('gf_admin')
  or (status <> 'draft' and (public.has_role('pb_admin','pb_finance')
       or (public.has_role('pb_requester','pb_inventory') and public.owns_request(request_id)))));
drop policy if exists attachments_read on attachments;
create policy attachments_read on attachments for select to authenticated using (
  public.can_see_visibility(visibility)
  and (request_id is null or public.can_access_request(request_id))
  and (kind not in ('invoice','payment_proof','quotation_pdf') or public.is_finance_viewer()
       or (kind = 'quotation_pdf' and public.owns_request(request_id))));

-- ---------------------------------------------------------------- schema
create or replace function public.inventory_can() returns boolean language sql stable as $$
  select public.has_role('pb_admin','pb_inventory') $$;

create table if not exists inventory_items (
  id             uuid primary key default gen_random_uuid(),
  sku            text unique,
  name           text not null,
  brand_id       uuid references brands(id),
  category_id    uuid references print_categories(id),
  uom            text not null default 'units',
  description    text,
  location       text,                      -- store / warehouse / shelf
  reorder_level  numeric(14,2) not null default 0 check (reorder_level >= 0),
  on_hand        numeric(14,2) not null default 0 check (on_hand >= 0),   -- maintained from stock_movements
  is_active      boolean not null default true,
  created_by     uuid references profiles(id),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);
create index if not exists inventory_items_match on inventory_items (lower(name), brand_id, category_id);

alter table request_items
  add column if not exists inventory_item_id uuid references inventory_items(id),
  add column if not exists track_inventory boolean not null default true;

create table if not exists stock_distributions (
  id                  uuid primary key default gen_random_uuid(),
  distribution_number text unique not null,
  distributed_to      text not null,
  destination_type    text not null default 'outlet' check (destination_type in ('outlet','branch','depot','event','staff','customer','other')),
  distributed_on      date not null default ((now() at time zone 'Africa/Harare')::date),
  reference           text,
  notes               text,
  recorded_by         uuid not null references profiles(id),
  created_at          timestamptz not null default now()
);

create table if not exists stock_movements (
  id                 uuid primary key default gen_random_uuid(),
  inventory_item_id  uuid not null references inventory_items(id),
  movement_type      text not null check (movement_type in ('opening','received','distributed','adjustment')),
  quantity           numeric(14,2) not null check (quantity <> 0),     -- + into stock, - out of stock
  balance_after      numeric(14,2) not null default 0,
  request_id         uuid references printing_requests(id) on delete set null,
  request_item_id    uuid references request_items(id) on delete set null,
  delivery_item_id   uuid unique references delivery_items(id) on delete set null,  -- a delivery line is counted once
  distribution_id    uuid references stock_distributions(id),
  reason             text,
  moved_on           date not null default ((now() at time zone 'Africa/Harare')::date),
  recorded_by        uuid references profiles(id),
  created_at         timestamptz not null default now()
);
create index if not exists stock_movements_item on stock_movements (inventory_item_id, created_at desc);

-- ---------------------------------------------------------------- ledger mechanics
create or replace function public.before_stock_movement() returns trigger
language plpgsql security definer set search_path = public as $$
declare it inventory_items%rowtype;
begin
  select * into it from inventory_items where id = new.inventory_item_id for update;
  perform require(found, 'Stock item not found');
  perform require(it.on_hand + new.quantity >= 0,
    format('Only %s %s of "%s" in stock', trim(to_char(it.on_hand, 'FM999,999,990.##')), it.uom, it.name));
  new.balance_after := it.on_hand + new.quantity;
  if new.recorded_by is null then new.recorded_by := auth.uid(); end if;
  update inventory_items set on_hand = new.balance_after, updated_at = now() where id = it.id;
  -- low-stock alert when the balance crosses the reorder level
  if new.quantity < 0 and it.reorder_level > 0 and it.on_hand > it.reorder_level and new.balance_after <= it.reorder_level then
    perform notify(array(select users_with_roles('pb_admin','pb_inventory')), 'low_stock',
      format('Low stock: %s (%s %s left)', it.name, trim(to_char(new.balance_after, 'FM999,999,990.##')), it.uom),
      'At or below the reorder level of ' || trim(to_char(it.reorder_level, 'FM999,999,990.##')), null, '/inventory/' || it.id);
  end if;
  return new;
end $$;
drop trigger if exists t_stock_movement_before on stock_movements;
create trigger t_stock_movement_before before insert on stock_movements for each row execute function before_stock_movement();

drop trigger if exists t_stock_movements_block on stock_movements;
create trigger t_stock_movements_block before insert or update or delete on stock_movements for each row execute function block_direct_write();
drop trigger if exists t_stock_distributions_block on stock_distributions;
create trigger t_stock_distributions_block before insert or update or delete on stock_distributions for each row execute function block_direct_write();

-- item details may be edited directly by inventory users, but never the stock balance
create or replace function public.guard_inventory_item() returns trigger language plpgsql as $$
begin
  if public.is_trusted_context() then return new; end if;
  if tg_op = 'INSERT' then raise exception 'Use "Add stock item" to create stock items'; end if;
  if new.on_hand is distinct from old.on_hand or new.sku is distinct from old.sku then
    raise exception 'Stock balances change only through receipts, distributions and stock counts';
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists t_inventory_items_guard on inventory_items;
create trigger t_inventory_items_guard before insert or update on inventory_items for each row execute function guard_inventory_item();

create or replace function public.next_stock_code(p_scope text) returns text
language plpgsql security definer set search_path = public as $$
declare v int;
begin
  insert into doc_counters (scope, year, last_value) values (p_scope, 0, 1)
  on conflict (scope, year) do update set last_value = doc_counters.last_value + 1
  returning last_value into v;
  return p_scope || '-' || lpad(v::text, 4, '0');
end $$;

-- ---------------------------------------------------------------- RPCs for inventory users
create or replace function public.create_inventory_item(
  p_name text, p_brand uuid default null, p_category uuid default null, p_uom text default 'units',
  p_location text default null, p_reorder_level numeric default 0, p_opening numeric default 0,
  p_description text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare iid uuid;
begin
  perform require(inventory_can(), 'Only Probottlers administrators and inventory managers can manage inventory');
  perform require(coalesce(trim(p_name), '') <> '', 'Enter the item name');
  perform require(coalesce(p_opening, 0) >= 0, 'Opening stock cannot be negative');
  insert into inventory_items (sku, name, brand_id, category_id, uom, location, reorder_level, description, created_by)
  values (next_stock_code('STK'), trim(p_name), p_brand, p_category, coalesce(nullif(trim(p_uom), ''), 'units'), p_location,
          coalesce(p_reorder_level, 0), p_description, auth.uid())
  returning id into iid;
  if coalesce(p_opening, 0) > 0 then
    insert into stock_movements (inventory_item_id, movement_type, quantity, reason, recorded_by)
    values (iid, 'opening', p_opening, 'Opening stock', auth.uid());
  end if;
  return iid;
end $$;

-- p_lines: [{"inventory_item_id": "...", "qty": 50}, ...]
create or replace function public.record_distribution(
  p_to text, p_type text, p_date date, p_reference text, p_notes text, p_lines jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare did uuid; e jsonb; q numeric; n int := 0;
begin
  perform require(inventory_can(), 'Only Probottlers administrators and inventory managers can distribute stock');
  perform require(coalesce(trim(p_to), '') <> '', 'Say where or to whom the stock went');
  insert into stock_distributions (distribution_number, distributed_to, destination_type, distributed_on, reference, notes, recorded_by)
  values (next_stock_code('DIS'), trim(p_to), coalesce(p_type, 'outlet'), coalesce(p_date, harare_today()), p_reference, p_notes, auth.uid())
  returning id into did;
  for e in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    q := (e->>'qty')::numeric;
    continue when q is null or q = 0;
    perform require(q > 0, 'Quantities must be positive');
    insert into stock_movements (inventory_item_id, movement_type, quantity, distribution_id, reason, moved_on, recorded_by)
    values ((e->>'inventory_item_id')::uuid, 'distributed', -q, did, 'Distributed to ' || trim(p_to), coalesce(p_date, harare_today()), auth.uid());
    n := n + 1;
  end loop;
  perform require(n > 0, 'Add at least one item and quantity');
  return did;
end $$;

-- Stock count: set the balance to what was physically counted
create or replace function public.adjust_stock(p_item uuid, p_counted numeric, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare it inventory_items%rowtype;
begin
  perform require(inventory_can(), 'Only Probottlers administrators and inventory managers can adjust stock');
  perform require(p_counted is not null and p_counted >= 0, 'Enter the counted quantity (0 or more)');
  perform require(coalesce(trim(p_reason), '') <> '', 'Give a reason for the adjustment');
  select * into it from inventory_items where id = p_item;
  perform require(found, 'Stock item not found');
  perform require(p_counted <> it.on_hand, 'The count matches the current balance — nothing to adjust');
  insert into stock_movements (inventory_item_id, movement_type, quantity, reason, recorded_by)
  values (p_item, 'adjustment', p_counted - it.on_hand, p_reason, auth.uid());
end $$;

-- Reorder: creates a DRAFT printing request for the chosen stock items
-- p_lines: [{"inventory_item_id": "...", "qty": 500}, ...]
create or replace function public.create_restock_request(p_lines jsonb, p_title text default null) returns uuid
language plpgsql security definer set search_path = public as $$
declare rid uuid; e jsonb; it inventory_items%rowtype; brands uuid[]; n int := 0;
begin
  perform require(inventory_can(), 'Only Probottlers administrators and inventory managers can reorder stock');
  select array_agg(distinct brand_id) into brands from inventory_items
   where id in (select (x->>'inventory_item_id')::uuid from jsonb_array_elements(coalesce(p_lines,'[]'::jsonb)) x);
  insert into printing_requests (title, brand_id, requested_by, priority, status, instructions)
  values (coalesce(nullif(trim(p_title), ''), 'Stock reorder'), case when array_length(brands, 1) = 1 then brands[1] end,
          auth.uid(), 'medium', 'draft', 'Reorder placed from Inventory')
  returning id into rid;
  for e in select * from jsonb_array_elements(coalesce(p_lines, '[]'::jsonb)) loop
    select * into it from inventory_items where id = (e->>'inventory_item_id')::uuid;
    perform require(found, 'Stock item not found');
    perform require(coalesce((e->>'qty')::numeric, 0) > 0, format('Enter a quantity for "%s"', it.name));
    n := n + 1;
    insert into request_items (request_id, line_no, name, description, brand_id, category_id, quantity_required, uom,
                               inventory_item_id, status, production_stage)
    values (rid, n, it.name, it.description, it.brand_id, it.category_id, (e->>'qty')::numeric, it.uom, it.id, 'draft', 'draft');
  end loop;
  perform require(n > 0, 'Choose at least one stock item to reorder');
  perform log_activity(rid, 'request', rid, 'restock_created', null, null, jsonb_build_object('lines', n));
  return rid;
end $$;

-- ---------------------------------------------------------------- automatic stock-in on accepted deliveries
create or replace function public.ensure_inventory_item(p_request_item uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare ri request_items%rowtype; req printing_requests%rowtype; iid uuid; b uuid;
begin
  select * into ri from request_items where id = p_request_item;
  if ri.inventory_item_id is not null then return ri.inventory_item_id; end if;
  select * into req from printing_requests where id = ri.request_id;
  b := coalesce(ri.brand_id, req.brand_id);
  select id into iid from inventory_items
   where lower(trim(name)) = lower(trim(ri.name)) and brand_id is not distinct from b
     and category_id is not distinct from ri.category_id and lower(uom) = lower(ri.uom) and is_active
   order by created_at limit 1;
  if iid is null then
    insert into inventory_items (sku, name, brand_id, category_id, uom, description, created_by)
    values (next_stock_code('STK'), trim(ri.name), b, ri.category_id, ri.uom,
            coalesce(ri.description, nullif(concat_ws(' · ', ri.material, case when ri.width is not null and ri.height is not null then ri.width || '×' || ri.height || ' ' || ri.dim_unit end), '')),
            req.requested_by)
    returning id into iid;
  end if;
  update request_items set inventory_item_id = iid where id = ri.id;
  return iid;
end $$;

create or replace function public.receive_delivery_into_stock(p_delivery uuid) returns int
language plpgsql security definer set search_path = public as $$
declare d deliveries%rowtype; r record; iid uuid; n int := 0; req printing_requests%rowtype;
begin
  select * into d from deliveries where id = p_delivery;
  if d.status = 'dispatched' then return 0; end if;
  select * into req from printing_requests where id = d.request_id;
  for r in
    select di.id as di_id, di.qty_accepted, ri.id as ri_id, ri.name, ri.uom
    from delivery_items di join request_items ri on ri.id = di.item_id
    where di.delivery_id = p_delivery and di.qty_accepted > 0 and ri.job_type = 'print' and ri.track_inventory
      and not exists (select 1 from stock_movements m where m.delivery_item_id = di.id)
  loop
    iid := ensure_inventory_item(r.ri_id);
    insert into stock_movements (inventory_item_id, movement_type, quantity, request_id, request_item_id, delivery_item_id, reason, moved_on, recorded_by)
    values (iid, 'received', r.qty_accepted, d.request_id, r.ri_id, r.di_id,
            format('Delivery %s accepted (%s)', d.delivery_note_number, req.request_number), coalesce(d.actual_date, harare_today()), d.received_by);
    n := n + 1;
  end loop;
  if n > 0 then
    perform notify(array(select users_with_roles('pb_inventory','pb_admin')), 'stock_received',
      format('Stock received: %s line(s) from %s', n, d.delivery_note_number), request_label(d.request_id), d.request_id, '/inventory');
  end if;
  return n;
end $$;

create or replace function public.after_delivery_received() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'dispatched' and new.status in ('received','disputed') then
    perform receive_delivery_into_stock(new.id);
  end if;
  return null;
end $$;
drop trigger if exists t_deliveries_stock_in on deliveries;
create trigger t_deliveries_stock_in after update on deliveries for each row execute function after_delivery_received();

-- ---------------------------------------------------------------- views
create or replace view v_inventory with (security_invoker = true) as
select i.*, b.name as brand_name, b.color as brand_color, c.name as category_name,
  coalesce(m.received, 0) as total_received, coalesce(m.distributed, 0) as total_distributed,
  m.last_received_on, m.last_distributed_on,
  coalesce(o.on_order, 0) as on_order,
  case when i.on_hand <= 0 then 'Out of stock'
       when i.reorder_level > 0 and i.on_hand <= i.reorder_level then 'Low stock'
       else 'In stock' end as stock_status
from inventory_items i
left join brands b on b.id = i.brand_id
left join print_categories c on c.id = i.category_id
left join lateral (
  select sum(quantity) filter (where movement_type in ('received','opening')) as received,
         -sum(quantity) filter (where movement_type = 'distributed') as distributed,
         max(moved_on) filter (where movement_type = 'received') as last_received_on,
         max(moved_on) filter (where movement_type = 'distributed') as last_distributed_on
  from stock_movements sm where sm.inventory_item_id = i.id
) m on true
left join lateral (
  select sum(greatest(ri.quantity_required - ri.qty_accepted - ri.qty_closed, 0)) as on_order
  from request_items ri join printing_requests r on r.id = ri.request_id
  where ri.inventory_item_id = i.id and not ri.is_cancelled and r.status not in ('draft','completed','cancelled')
) o on true;

create or replace view v_stock_movements with (security_invoker = true) as
select m.*, i.name as item_name, i.sku, i.uom, i.brand_id, b.name as brand_name,
  d.distribution_number, d.distributed_to, d.destination_type, d.reference as distribution_reference,
  r.request_number, p.full_name as recorded_by_name
from stock_movements m
join inventory_items i on i.id = m.inventory_item_id
left join brands b on b.id = i.brand_id
left join stock_distributions d on d.id = m.distribution_id
left join printing_requests r on r.id = m.request_id
left join profiles p on p.id = m.recorded_by;

-- ---------------------------------------------------------------- security
alter table inventory_items enable row level security;
alter table stock_movements enable row level security;
alter table stock_distributions enable row level security;
drop policy if exists inventory_read on inventory_items;
create policy inventory_read on inventory_items for select to authenticated using (public.inventory_can());
drop policy if exists inventory_update on inventory_items;
create policy inventory_update on inventory_items for update to authenticated using (public.inventory_can()) with check (public.inventory_can());
drop policy if exists movements_read on stock_movements;
create policy movements_read on stock_movements for select to authenticated using (public.inventory_can());
drop policy if exists distributions_read on stock_distributions;
create policy distributions_read on stock_distributions for select to authenticated using (public.inventory_can());

grant select, insert, update, delete on inventory_items, stock_movements, stock_distributions to authenticated;
grant all on inventory_items, stock_movements, stock_distributions to service_role;
grant select on v_inventory, v_stock_movements to authenticated;

revoke execute on function public.before_stock_movement(), public.guard_inventory_item(), public.next_stock_code(text),
  public.ensure_inventory_item(uuid), public.receive_delivery_into_stock(uuid), public.after_delivery_received()
  from public, anon, authenticated;
grant execute on function public.inventory_can() to authenticated;
grant execute on function
  public.create_inventory_item(text, uuid, uuid, text, text, numeric, numeric, text),
  public.record_distribution(text, text, date, text, text, jsonb),
  public.adjust_stock(uuid, numeric, text),
  public.create_restock_request(jsonb, text)
to authenticated;
grant execute on all functions in schema public to service_role;

do $$ begin
  alter publication supabase_realtime add table inventory_items, stock_movements;
exception when duplicate_object then null; end $$;
