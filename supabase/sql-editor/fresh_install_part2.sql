-- PrintFlow FRESH INSTALL, part 2 of 2 (run after part 1).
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
