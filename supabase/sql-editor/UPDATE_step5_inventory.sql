-- PrintFlow UPDATE step 5 of 5: Inventory management. Run after step 4.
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
