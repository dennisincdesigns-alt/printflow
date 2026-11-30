-- =====================================================================
-- PrintFlow 0003: row-level security, function privileges, storage, realtime
-- =====================================================================

create or replace function public.can_see_visibility(v visibility_scope) returns boolean
language sql stable as $$
  select v = 'shared' or (v = 'probottlers_internal' and public.is_pb()) or (v = 'giraffe_internal' and public.is_gf())
$$;

create or replace function public.can_access_request(p_request uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from printing_requests r
    where r.id = p_request and public.auth_company() is not null and (
         (public.is_pb() and (r.status <> 'draft' or r.is_template or r.requested_by = auth.uid() or public.has_role('pb_admin')))
      or (public.is_gf() and r.status <> 'draft' and not r.is_template)))
$$;

create or replace function public.owns_request(p_request uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from printing_requests where id = p_request and requested_by = auth.uid())
$$;

-- ---------------------------------------------------------------------
-- Enable RLS everywhere
-- ---------------------------------------------------------------------
do $$ declare t text; begin
  for t in select tablename from pg_tables where schemaname = 'public' loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- companies / profiles / invitations / preferences
create policy companies_read on companies for select to authenticated using (true);
create policy companies_update_own on companies for update to authenticated
  using (public.has_role('pb_admin','gf_admin') and id = public.auth_company_id())
  with check (id = public.auth_company_id());

create policy profiles_read on profiles for select to authenticated
  using (id = auth.uid() or (public.auth_company() is not null and is_active)
         or (public.has_role('pb_admin','gf_admin') and company_id = public.auth_company_id()));
create policy profiles_update_self on profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy invitations_admin on invitations for all to authenticated
  using (public.has_role('pb_admin','gf_admin') and company_id = public.auth_company_id())
  with check (public.has_role('pb_admin','gf_admin'));

create policy prefs_own on user_preferences for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy filters_own on saved_filters for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy favourites_own on favourites for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy reads_own on comment_reads for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());

-- reference data
create policy brands_read on brands for select to authenticated using (public.auth_company() is not null);
create policy brands_write on brands for all to authenticated using (public.has_role('pb_admin')) with check (public.has_role('pb_admin'));
create policy categories_read on print_categories for select to authenticated using (public.auth_company() is not null);
create policy categories_write on print_categories for all to authenticated using (public.has_role('pb_admin','gf_admin')) with check (public.has_role('pb_admin','gf_admin'));
create policy currencies_read on currencies for select to authenticated using (public.auth_company() is not null);
create policy currencies_write on currencies for all to authenticated using (public.has_role('pb_admin','gf_admin')) with check (public.has_role('pb_admin','gf_admin'));
create policy tax_read on tax_rates for select to authenticated using (public.auth_company() is not null);
create policy tax_write on tax_rates for all to authenticated using (public.has_role('pb_admin','gf_admin')) with check (public.has_role('pb_admin','gf_admin'));
create policy fx_read on exchange_rates for select to authenticated using (public.is_finance_viewer());
create policy fx_insert on exchange_rates for insert to authenticated
  with check (public.has_role('pb_admin','pb_finance','gf_admin') and recorded_by = auth.uid());

-- requests & items
create policy requests_read on printing_requests for select to authenticated using (
  public.auth_company() is not null and (
       (public.is_pb() and (status <> 'draft' or is_template or requested_by = auth.uid() or public.has_role('pb_admin')))
    or (public.is_gf() and status <> 'draft' and not is_template)));
create policy requests_insert on printing_requests for insert to authenticated with check (public.is_pb());
create policy requests_update on printing_requests for update to authenticated
  using (public.has_role('pb_admin','gf_admin') or (public.has_role('pb_requester') and requested_by = auth.uid()))
  with check (true);
create policy requests_delete on printing_requests for delete to authenticated
  using (status = 'draft' and (requested_by = auth.uid() or public.has_role('pb_admin')));

create policy items_read on request_items for select to authenticated using (public.can_access_request(request_id));
create policy items_write on request_items for insert to authenticated
  with check (public.has_role('pb_admin') or (public.has_role('pb_requester') and public.owns_request(request_id)));
create policy items_update on request_items for update to authenticated
  using (public.has_role('pb_admin','gf_admin') or (public.has_role('pb_requester') and public.owns_request(request_id)))
  with check (true);
create policy items_delete on request_items for delete to authenticated
  using (public.has_role('pb_admin') or (public.has_role('pb_requester') and public.owns_request(request_id)));

-- attachments
create policy attachments_read on attachments for select to authenticated using (
  public.can_see_visibility(visibility)
  and (request_id is null or public.can_access_request(request_id))
  and (kind not in ('invoice','payment_proof','quotation_pdf') or public.is_finance_viewer()
       or (kind = 'quotation_pdf' and public.owns_request(request_id))));
create policy attachments_insert on attachments for insert to authenticated
  with check (public.auth_company() is not null and (request_id is null or public.can_access_request(request_id)));
create policy attachments_delete on attachments for delete to authenticated
  using (uploaded_by = auth.uid() and kind not in ('invoice','payment_proof','quotation_pdf','delivery_note'));

-- proofs & pins
create policy proofs_read on proof_versions for select to authenticated using (public.can_access_request(request_id));
create policy proofs_insert on proof_versions for insert to authenticated
  with check (public.has_role('gf_admin','gf_production') and public.can_access_request(request_id));
create policy proofs_update on proof_versions for update to authenticated using (false);

create policy pins_read on pinned_feedback for select to authenticated
  using (exists (select 1 from proof_versions p where p.id = proof_version_id));
create policy pins_insert on pinned_feedback for insert to authenticated
  with check (exists (select 1 from proof_versions p where p.id = proof_version_id));
create policy pins_update on pinned_feedback for update to authenticated
  using (exists (select 1 from proof_versions p where p.id = proof_version_id)) with check (true);
create policy pins_delete on pinned_feedback for delete to authenticated using (author_id = auth.uid());

-- quotations (pricing is visible to Giraffe admins and Probottlers finance viewers / the requester)
create policy quotes_read on quotations for select to authenticated using (
  public.has_role('gf_admin')
  or (status <> 'draft' and (public.has_role('pb_admin','pb_finance')
       or (public.has_role('pb_requester') and public.owns_request(request_id)))));
create policy quotes_update on quotations for update to authenticated using (public.has_role('gf_admin')) with check (true);
create policy quotes_delete on quotations for delete to authenticated using (public.has_role('gf_admin'));

create policy qlines_read on quotation_lines for select to authenticated
  using (exists (select 1 from quotations q where q.id = quotation_id));
create policy qlines_write on quotation_lines for all to authenticated
  using (public.has_role('gf_admin')) with check (public.has_role('gf_admin'));
create policy qcharges_read on quotation_charges for select to authenticated
  using (exists (select 1 from quotations q where q.id = quotation_id));
create policy qcharges_write on quotation_charges for all to authenticated
  using (public.has_role('gf_admin')) with check (public.has_role('gf_admin'));
create policy qappr_read on quotation_approvals for select to authenticated
  using (exists (select 1 from quotations q where q.id = quotation_id));

-- production, deliveries
create policy prod_read on production_updates for select to authenticated using (public.can_access_request(request_id));
create policy deliveries_read on deliveries for select to authenticated using (public.can_access_request(request_id));
create policy delivery_items_read on delivery_items for select to authenticated
  using (exists (select 1 from deliveries d where d.id = delivery_id));

-- comments
create policy comments_read on comments for select to authenticated
  using (public.can_access_request(request_id) and public.can_see_visibility(visibility));
create policy comments_insert on comments for insert to authenticated
  with check (public.can_access_request(request_id) and public.can_see_visibility(visibility));
create policy comments_update on comments for update to authenticated
  using (public.can_access_request(request_id) and public.can_see_visibility(visibility)) with check (true);
create policy comments_delete on comments for delete to authenticated using (author_id = auth.uid());

-- finance
create policy invoices_read on invoices for select to authenticated using (public.is_finance_viewer());
create policy invoices_insert on invoices for insert to authenticated with check (public.has_role('gf_admin'));
create policy invoices_update on invoices for update to authenticated using (public.has_role('gf_admin')) with check (true);
create policy invoice_lines_read on invoice_lines for select to authenticated using (public.is_finance_viewer());
create policy invoice_lines_write on invoice_lines for all to authenticated
  using (public.has_role('gf_admin') and public.invoice_paid(invoice_id) = 0)
  with check (public.has_role('gf_admin'));
create policy payments_read on payments for select to authenticated using (public.is_finance_viewer());
create policy allocations_read on payment_allocations for select to authenticated using (public.is_finance_viewer());

-- notifications & activity
create policy notifications_own on notifications for select to authenticated using (user_id = auth.uid());
create policy notifications_update on notifications for update to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy notifications_delete on notifications for delete to authenticated using (user_id = auth.uid());

create policy activity_read on activity_logs for select to authenticated using (
  public.auth_company() is not null and public.can_see_visibility(visibility)
  and (request_id is null or public.can_access_request(request_id))
  and (entity not in ('invoice','payment','quotation') or public.is_finance_viewer()
       or (entity = 'quotation' and public.owns_request(request_id))));

-- doc_counters: no policies => no client access

-- ---------------------------------------------------------------------
-- Table & function privileges
-- ---------------------------------------------------------------------
revoke all on all tables in schema public from anon;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to authenticated, service_role;

revoke execute on all functions in schema public from public, anon, authenticated;
grant execute on all functions in schema public to service_role;

-- helpers used by RLS policies and invoker-rights guard triggers
grant execute on function
  public.auth_role(), public.auth_company(), public.auth_company_id(), public.has_role(app_role[]),
  public.is_pb(), public.is_gf(), public.is_finance_viewer(), public.is_trusted_context(), public.harare_today(),
  public.require(boolean, text), public.can_access_request(uuid), public.can_see_visibility(visibility_scope),
  public.owns_request(uuid), public.invoice_paid(uuid), public.assign_request_number(),
  public.role_company(app_role), public.default_tax_rate(text)
to authenticated;

-- workflow RPCs (each checks the caller's role itself)
grant execute on function
  public.submit_request(uuid), public.acknowledge_request(uuid), public.set_request_hold(uuid, boolean, text),
  public.cancel_request(uuid, text), public.duplicate_request(uuid, boolean, text),
  public.create_quotation(uuid, text), public.create_quotation_revision(uuid), public.submit_quotation(uuid),
  public.decide_quotation(uuid, text, jsonb, text), public.decide_proof(uuid, proof_status, text),
  public.record_production_progress(uuid, request_status, numeric, numeric, numeric, numeric, text, boolean),
  public.move_request_stage(uuid, request_status),
  public.create_delivery(uuid, text, date, date, text, text, jsonb),
  public.confirm_delivery_receipt(uuid, jsonb, text, date), public.close_item_balance(uuid, text),
  public.review_invoice(uuid, invoice_review, text), public.set_invoice_dispute(uuid, boolean, text),
  public.void_invoice(uuid, text),
  public.record_payment(date, numeric, text, text, text, text, jsonb), public.void_payment(uuid, text),
  public.update_member(uuid, app_role, boolean),
  public.mark_notifications_read(uuid[]), public.mark_request_read(uuid)
to authenticated;

-- ---------------------------------------------------------------------
-- Storage: one private bucket. Paths:
--   requests/<request_id>/<uuid>/<file>   brands/<uuid>/<file>
--   avatars/<user_id>/<file>              payments/<uuid>/<file>
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('printflow-files', 'printflow-files', false, 104857600)
on conflict (id) do nothing;

create or replace function public.can_read_object(p_name text, p_owner uuid) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[] := string_to_array(p_name, '/');
begin
  if public.auth_company() is null then return false; end if;
  if parts[1] in ('brands', 'avatars') then return true; end if;
  if parts[1] = 'payments' then return public.is_finance_viewer(); end if;
  if parts[1] = 'requests' then
    if not public.can_access_request(parts[2]::uuid) then return false; end if;
    if p_owner = auth.uid() then return true; end if;
    if exists (select 1 from proof_versions where storage_path = p_name) then return true; end if;
    return exists (select 1 from attachments a where a.storage_path = p_name
      and public.can_see_visibility(a.visibility)
      and (a.kind not in ('invoice','payment_proof','quotation_pdf') or public.is_finance_viewer()
           or (a.kind = 'quotation_pdf' and public.owns_request(a.request_id))));
  end if;
  return false;
exception when invalid_text_representation then return false;
end $$;

create or replace function public.can_write_object(p_name text) returns boolean
language plpgsql stable security definer set search_path = public as $$
declare parts text[] := string_to_array(p_name, '/');
begin
  if public.auth_company() is null then return false; end if;
  return case parts[1]
    when 'requests' then public.can_access_request(parts[2]::uuid)
    when 'brands'   then public.has_role('pb_admin','gf_admin')
    when 'avatars'  then parts[2] = auth.uid()::text
    when 'payments' then public.has_role('pb_admin','pb_finance')
    else false end;
exception when invalid_text_representation then return false;
end $$;

grant execute on function public.can_read_object(text, uuid), public.can_write_object(text) to authenticated;

create policy "printflow read" on storage.objects for select to authenticated
  using (bucket_id = 'printflow-files' and public.can_read_object(name, owner));
create policy "printflow upload" on storage.objects for insert to authenticated
  with check (bucket_id = 'printflow-files' and public.can_write_object(name));
create policy "printflow delete own" on storage.objects for delete to authenticated
  using (bucket_id = 'printflow-files' and owner = auth.uid());

-- ---------------------------------------------------------------------
-- Realtime (postgres_changes honours the RLS policies above)
-- ---------------------------------------------------------------------
alter publication supabase_realtime add table
  comments, notifications, printing_requests, request_items, production_updates,
  proof_versions, pinned_feedback, quotations, deliveries, invoices;
