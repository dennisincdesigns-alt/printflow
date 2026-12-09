-- PrintFlow FRESH INSTALL, part 1 of 2 (run first, on its own).

-- ===== migrations/20261130000001_schema.sql =====
-- =====================================================================
-- PrintFlow — Probottlers × Giraffe
-- 0001: Core schema
-- All money columns use numeric (exact decimal). All timestamps are
-- timestamptz (UTC in storage); the app renders them in Africa/Harare.
-- =====================================================================

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------
-- Enumerations
-- ---------------------------------------------------------------------
create type company_kind as enum ('probottlers', 'giraffe');

create type app_role as enum (
  'pb_admin',        -- Probottlers Administrator
  'pb_requester',    -- Probottlers Requester
  'pb_finance',      -- Probottlers Finance (records payments)
  'gf_admin',        -- Giraffe Administrator
  'gf_production'    -- Giraffe Production Team
);

create type priority_level as enum ('urgent', 'high', 'medium', 'low');

create type request_status as enum (
  'draft',
  'request_submitted',
  'awaiting_quotation',
  'quotation_submitted',
  'awaiting_cost_approval',
  'quotation_approved',
  'awaiting_proof_approval',
  'ready_for_production',
  'printing_in_progress',
  'finishing',
  'quality_control',
  'ready_for_dispatch',
  'partially_delivered',
  'delivered',
  'completed',
  'on_hold',
  'cancelled'
);

create type dim_unit as enum ('mm', 'cm', 'm');

create type visibility_scope as enum ('shared', 'probottlers_internal', 'giraffe_internal');

create type attachment_kind as enum (
  'artwork', 'reference', 'quotation_pdf', 'invoice', 'delivery_note',
  'delivery_photo', 'production_photo', 'payment_proof', 'comment_attachment',
  'brand_logo', 'avatar', 'other'
);

create type proof_type as enum (
  'digital_proof', 'sample_photo', 'material_sample', 'colour_proof', 'production_mockup'
);

create type proof_status as enum ('pending', 'approved', 'rejected', 'changes_requested', 'superseded');

create type quotation_status as enum (
  'draft', 'submitted', 'approved', 'partially_approved', 'rejected',
  'revision_requested', 'superseded'
);

create type line_decision as enum ('pending', 'approved', 'rejected');

create type charge_type as enum (
  'transportation', 'installation', 'artwork_setup', 'printing_setup', 'finishing', 'other'
);

create type delivery_status as enum ('dispatched', 'received', 'disputed');

create type invoice_review as enum ('accepted', 'pending_review', 'rejected');

create type comment_kind as enum ('comment', 'feedback', 'correction', 'production_update', 'challenge');

-- ---------------------------------------------------------------------
-- Organisation & users
-- ---------------------------------------------------------------------
create table companies (
  id          uuid primary key default gen_random_uuid(),
  kind        company_kind not null unique,
  name        text not null,
  logo_path   text,
  created_at  timestamptz not null default now()
);

create table profiles (
  id          uuid primary key references auth.users(id) on delete cascade,
  company_id  uuid references companies(id),
  role        app_role,
  full_name   text not null default '',
  email       text not null,
  job_title   text,
  phone       text,
  avatar_path text,
  is_active   boolean not null default false,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now(),
  constraint role_matches_company check (role is null or company_id is not null)
);

create table invitations (
  id          uuid primary key default gen_random_uuid(),
  email       text not null,
  full_name   text,
  role        app_role not null,
  company_id  uuid not null references companies(id),
  invited_by  uuid references profiles(id),
  accepted_at timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz not null default now()
);
create unique index invitations_open_email on invitations (lower(email)) where accepted_at is null and revoked_at is null;

create table user_preferences (
  user_id              uuid primary key references profiles(id) on delete cascade,
  theme                text not null default 'system' check (theme in ('light','dark','system')),
  sidebar_collapsed    boolean not null default false,
  email_notifications  boolean not null default true,
  default_view         text not null default 'list' check (default_view in ('list','kanban','calendar')),
  updated_at           timestamptz not null default now()
);

create table saved_filters (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references profiles(id) on delete cascade,
  scope      text not null check (scope in ('requests','cost_sheet','invoices')),
  name       text not null,
  filters    jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Reference data
-- ---------------------------------------------------------------------
create table brands (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  color       text not null default '#2563EB',
  logo_path   text,
  is_active   boolean not null default true,
  sort_order  int not null default 100,
  created_at  timestamptz not null default now()
);

create table print_categories (
  id          uuid primary key default gen_random_uuid(),
  name        text not null unique,
  is_active   boolean not null default true,
  sort_order  int not null default 100,
  created_at  timestamptz not null default now()
);

create table currencies (
  code        text primary key check (code ~ '^[A-Za-z]{2,5}$'),
  name        text not null,
  symbol      text not null,
  decimals    int not null default 2,
  is_active   boolean not null default true
);

create table tax_rates (
  id          uuid primary key default gen_random_uuid(),
  name        text not null,
  rate        numeric(7,4) not null check (rate >= 0 and rate < 1),   -- 0.1550 = 15.5 %
  currency    text references currencies(code),                    -- null = any currency
  is_default  boolean not null default false,
  is_active   boolean not null default true,
  created_at  timestamptz not null default now()
);

-- An explicitly recorded exchange rate: 1 unit of from_currency = rate units of to_currency
create table exchange_rates (
  id             uuid primary key default gen_random_uuid(),
  from_currency  text not null references currencies(code),
  to_currency    text not null references currencies(code),
  rate           numeric(18,8) not null check (rate > 0),
  effective_date date not null,
  source         text,
  recorded_by    uuid references profiles(id),
  created_at     timestamptz not null default now(),
  check (from_currency <> to_currency),
  unique (from_currency, to_currency, effective_date)
);

create table doc_counters (
  scope      text not null,       -- 'PR', 'Q'
  year       int  not null,
  last_value int  not null default 0,
  primary key (scope, year)
);

-- ---------------------------------------------------------------------
-- Printing requests & items
-- ---------------------------------------------------------------------
create table printing_requests (
  id                 uuid primary key default gen_random_uuid(),
  request_number     text unique,
  title              text not null,
  brand_id           uuid references brands(id),
  department         text,
  requested_by       uuid not null references profiles(id),
  requested_at       date not null default ((now() at time zone 'Africa/Harare')::date),
  required_by        date,
  priority           priority_level not null default 'medium',
  campaign           text,
  delivery_location  text,
  instructions       text,
  status             request_status not null default 'draft',
  hold_from_status   request_status,
  assigned_to        uuid references profiles(id),
  quoted_currency    text references currencies(code),
  is_archived        boolean not null default false,
  is_template        boolean not null default false,
  template_name      text,
  recurrence         text check (recurrence in ('weekly','monthly','quarterly')),
  duplicated_from    uuid references printing_requests(id) on delete set null,
  close_reason       text,
  submitted_at       timestamptz,
  completed_at       timestamptz,
  cancelled_at       timestamptz,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index on printing_requests (status);
create index on printing_requests (brand_id);
create index on printing_requests (required_by);
create index on printing_requests (requested_by);

create table request_items (
  id                    uuid primary key default gen_random_uuid(),
  request_id            uuid not null references printing_requests(id) on delete cascade,
  line_no               int not null,
  name                  text not null,
  description           text,
  brand_id              uuid references brands(id),
  category_id           uuid references print_categories(id),
  quantity_required     numeric(14,2) not null check (quantity_required > 0),
  uom                   text not null default 'units',
  width                 numeric(12,2),
  height                numeric(12,2),
  dim_unit              dim_unit default 'mm',
  material              text,
  print_method          text,
  colour_spec           text,
  finishing             text,
  lamination            text,
  installation          text,
  special_instructions  text,
  proof_required        boolean not null default true,
  status                request_status not null default 'draft',   -- derived, see recompute_item_status()
  production_stage      request_status not null default 'draft',   -- last stage recorded by Giraffe
  is_cancelled          boolean not null default false,  -- cancelled / rejected in quotation
  assigned_to           uuid references profiles(id),
  -- production quantities (maintained by Giraffe through record_production_progress)
  qty_printed           numeric(14,2) not null default 0,
  qty_qc_passed         numeric(14,2) not null default 0,
  qty_rejected          numeric(14,2) not null default 0,
  qty_ready_dispatch    numeric(14,2) not null default 0,
  -- delivery quantities (derived from delivery_items by trigger)
  qty_delivered         numeric(14,2) not null default 0,
  qty_accepted          numeric(14,2) not null default 0,
  qty_closed            numeric(14,2) not null default 0,  -- balance formally closed by Probottlers
  closed_reason         text,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now(),
  unique (request_id, line_no),
  check (qty_printed >= 0 and qty_qc_passed >= 0 and qty_rejected >= 0 and qty_ready_dispatch >= 0),
  check (qty_qc_passed + qty_rejected <= qty_printed),
  check (qty_ready_dispatch <= qty_qc_passed),
  check (qty_accepted <= qty_delivered),
  check (qty_accepted + qty_closed <= quantity_required)
);
create index on request_items (request_id);

create table attachments (
  id                   uuid primary key default gen_random_uuid(),
  request_id           uuid references printing_requests(id) on delete cascade,
  item_id              uuid references request_items(id) on delete cascade,
  kind                 attachment_kind not null,
  visibility           visibility_scope not null default 'shared',
  bucket               text not null default 'printflow-files',
  storage_path         text not null,
  file_name            text not null,
  mime_type            text,
  size_bytes           bigint,
  uploaded_by          uuid not null references profiles(id),
  company_id           uuid not null references companies(id),
  -- optional parent links
  comment_id           uuid,
  production_update_id uuid,
  delivery_id          uuid,
  invoice_id           uuid,
  payment_id           uuid,
  quotation_id         uuid,
  created_at           timestamptz not null default now()
);
create index on attachments (request_id);
create index on attachments (item_id);

-- ---------------------------------------------------------------------
-- Print proofs
-- ---------------------------------------------------------------------
create table proof_versions (
  id             uuid primary key default gen_random_uuid(),
  request_id     uuid not null references printing_requests(id) on delete cascade,
  item_id        uuid not null references request_items(id) on delete cascade,
  version_no     int not null,
  proof_type     proof_type not null default 'digital_proof',
  storage_path   text not null,
  file_name      text not null,
  mime_type      text,
  notes          text,
  status         proof_status not null default 'pending',
  uploaded_by    uuid not null references profiles(id),
  decided_by     uuid references profiles(id),
  decided_at     timestamptz,
  decision_note  text,
  created_at     timestamptz not null default now(),
  unique (item_id, version_no)
);

create table pinned_feedback (
  id               uuid primary key default gen_random_uuid(),
  proof_version_id uuid not null references proof_versions(id) on delete cascade,
  x_pct            numeric(6,3) not null check (x_pct between 0 and 100),
  y_pct            numeric(6,3) not null check (y_pct between 0 and 100),
  pin_no           int not null,
  body             text not null,
  author_id        uuid not null references profiles(id),
  company_id       uuid not null references companies(id),
  is_resolved      boolean not null default false,
  resolved_by      uuid references profiles(id),
  created_at       timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Quotations
-- ---------------------------------------------------------------------
create table quotations (
  id               uuid primary key default gen_random_uuid(),
  request_id       uuid not null references printing_requests(id) on delete cascade,
  quote_number     text not null,          -- shared by all versions, e.g. Q-2026-0001
  version_no       int not null default 1,
  status           quotation_status not null default 'draft',
  currency         text not null references currencies(code),
  notes            text,
  valid_until      date,
  -- totals maintained by trigger
  items_subtotal   numeric(16,2) not null default 0,  -- Σ quantity × unit cost
  discount_total   numeric(16,2) not null default 0,
  items_tax_total  numeric(16,2) not null default 0,
  charges_subtotal numeric(16,2) not null default 0,
  charges_tax_total numeric(16,2) not null default 0,
  grand_total      numeric(16,2) not null default 0,
  approved_total   numeric(16,2) not null default 0,  -- approved lines + charges (only once decided)
  pdf_attachment_id uuid references attachments(id),
  supersedes_id    uuid references quotations(id),
  created_by       uuid not null references profiles(id),
  submitted_by     uuid references profiles(id),
  submitted_at     timestamptz,
  decided_by       uuid references profiles(id),
  decided_at       timestamptz,
  decision_note    text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (request_id, version_no)
);
-- At most one live (non-superseded, non-rejected) approved version per request
create unique index quotations_one_approved on quotations (request_id) where status in ('approved','partially_approved');
create unique index quotations_one_open on quotations (request_id) where status in ('draft','submitted');

create table quotation_lines (
  id               uuid primary key default gen_random_uuid(),
  quotation_id     uuid not null references quotations(id) on delete cascade,
  request_item_id  uuid not null references request_items(id),
  line_no          int not null,
  quantity         numeric(14,2) not null check (quantity > 0),
  uom              text not null default 'units',
  unit_cost        numeric(16,4) not null default 0 check (unit_cost >= 0),
  discount         numeric(16,2) not null default 0 check (discount >= 0),
  tax_rate         numeric(7,4)  not null default 0 check (tax_rate >= 0 and tax_rate < 1),
  total_cost       numeric(16,2) generated always as (round(quantity * unit_cost, 2)) stored,
  net_cost         numeric(16,2) generated always as (round(quantity * unit_cost, 2) - discount) stored,
  tax_amount       numeric(16,2) generated always as (round((round(quantity * unit_cost, 2) - discount) * tax_rate, 2)) stored,
  final_cost       numeric(16,2) generated always as (
                     (round(quantity * unit_cost, 2) - discount)
                     + round((round(quantity * unit_cost, 2) - discount) * tax_rate, 2)) stored,
  est_completion   date,
  remarks          text,
  decision         line_decision not null default 'pending',
  unique (quotation_id, request_item_id),
  check (discount <= round(quantity * unit_cost, 2))
);

create table quotation_charges (
  id            uuid primary key default gen_random_uuid(),
  quotation_id  uuid not null references quotations(id) on delete cascade,
  charge_type   charge_type not null,
  description   text,
  amount        numeric(16,2) not null check (amount >= 0),
  tax_rate      numeric(7,4) not null default 0 check (tax_rate >= 0 and tax_rate < 1),
  tax_amount    numeric(16,2) generated always as (round(amount * tax_rate, 2)) stored,
  final_amount  numeric(16,2) generated always as (amount + round(amount * tax_rate, 2)) stored
);

create table quotation_approvals (
  id            uuid primary key default gen_random_uuid(),
  quotation_id  uuid not null references quotations(id) on delete cascade,
  decision      quotation_status not null,
  note          text,
  line_decisions jsonb,
  decided_by    uuid not null references profiles(id),
  decided_at    timestamptz not null default now()
);

-- ---------------------------------------------------------------------
-- Production
-- ---------------------------------------------------------------------
create table production_updates (
  id                 uuid primary key default gen_random_uuid(),
  request_id         uuid not null references printing_requests(id) on delete cascade,
  item_id            uuid not null references request_items(id) on delete cascade,
  stage              request_status not null,
  qty_printed        numeric(14,2) not null,
  qty_qc_passed      numeric(14,2) not null,
  qty_rejected       numeric(14,2) not null,
  qty_ready_dispatch numeric(14,2) not null,
  note               text,
  is_challenge       boolean not null default false,
  author_id          uuid not null references profiles(id),
  created_at         timestamptz not null default now()
);
create index on production_updates (request_id);

-- ---------------------------------------------------------------------
-- Comments
-- ---------------------------------------------------------------------
create table comments (
  id           uuid primary key default gen_random_uuid(),
  request_id   uuid not null references printing_requests(id) on delete cascade,
  item_id      uuid references request_items(id) on delete cascade,
  parent_id    uuid references comments(id) on delete cascade,
  author_id    uuid not null references profiles(id),
  company_id   uuid not null references companies(id),
  visibility   visibility_scope not null default 'shared',
  kind         comment_kind not null default 'comment',
  body         text not null check (length(body) between 1 and 10000),
  mentions     uuid[] not null default '{}',
  is_resolved  boolean not null default false,
  resolved_by  uuid references profiles(id),
  resolved_at  timestamptz,
  edited_at    timestamptz,
  created_at   timestamptz not null default now()
);
create index on comments (request_id, created_at);

create table comment_reads (
  user_id      uuid not null references profiles(id) on delete cascade,
  request_id   uuid not null references printing_requests(id) on delete cascade,
  last_read_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

create table favourites (
  user_id    uuid not null references profiles(id) on delete cascade,
  request_id uuid not null references printing_requests(id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (user_id, request_id)
);

-- ---------------------------------------------------------------------
-- Deliveries
-- ---------------------------------------------------------------------
create table deliveries (
  id                   uuid primary key default gen_random_uuid(),
  request_id           uuid not null references printing_requests(id) on delete cascade,
  delivery_note_number text not null,
  dispatch_date        date not null,
  expected_date        date,
  actual_date          date,
  location             text,
  remarks              text,
  status               delivery_status not null default 'dispatched',
  created_by           uuid not null references profiles(id),
  received_by          uuid references profiles(id),
  received_at          timestamptz,
  receipt_feedback     text,
  created_at           timestamptz not null default now(),
  unique (request_id, delivery_note_number)
);

create table delivery_items (
  id              uuid primary key default gen_random_uuid(),
  delivery_id     uuid not null references deliveries(id) on delete cascade,
  item_id         uuid not null references request_items(id),
  qty_delivered   numeric(14,2) not null check (qty_delivered > 0),
  qty_accepted    numeric(14,2) not null default 0 check (qty_accepted >= 0),
  qty_damaged     numeric(14,2) not null default 0 check (qty_damaged >= 0),
  qty_missing     numeric(14,2) not null default 0 check (qty_missing >= 0),
  quality_notes   text,
  unique (delivery_id, item_id),
  check (qty_accepted + qty_damaged + qty_missing <= qty_delivered)
);

-- ---------------------------------------------------------------------
-- Invoices & payments
-- ---------------------------------------------------------------------
create table invoices (
  id              uuid primary key default gen_random_uuid(),
  request_id      uuid not null references printing_requests(id),
  quotation_id    uuid references quotations(id),
  invoice_number  text not null unique,
  invoice_date    date not null,
  po_number       text,
  amount          numeric(16,2) not null check (amount > 0),
  currency        text not null references currencies(code),
  due_date        date,
  payment_terms   text,
  remarks         text,
  review_status   invoice_review not null default 'accepted',
  exceeds_approved boolean not null default false,
  is_disputed     boolean not null default false,
  dispute_reason  text,
  is_void         boolean not null default false,
  reviewed_by     uuid references profiles(id),
  reviewed_at     timestamptz,
  review_note     text,
  created_by      uuid not null references profiles(id),
  created_at      timestamptz not null default now(),
  updated_at      timestamptz not null default now()
);

create table invoice_lines (
  id              uuid primary key default gen_random_uuid(),
  invoice_id      uuid not null references invoices(id) on delete cascade,
  request_item_id uuid references request_items(id),
  quotation_line_id uuid references quotation_lines(id),
  description     text not null,
  amount          numeric(16,2) not null check (amount >= 0)
);

create table payments (
  id            uuid primary key default gen_random_uuid(),
  payment_date  date not null,
  amount        numeric(16,2) not null check (amount > 0),
  currency      text not null references currencies(code),
  reference     text,
  method        text,
  notes         text,
  is_void       boolean not null default false,
  void_reason   text,
  recorded_by   uuid not null references profiles(id),
  created_at    timestamptz not null default now()
);

create table payment_allocations (
  id          uuid primary key default gen_random_uuid(),
  payment_id  uuid not null references payments(id) on delete cascade,
  invoice_id  uuid not null references invoices(id),
  amount      numeric(16,2) not null check (amount > 0),
  created_at  timestamptz not null default now(),
  unique (payment_id, invoice_id)
);

-- ---------------------------------------------------------------------
-- Notifications & activity
-- ---------------------------------------------------------------------
create table notifications (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references profiles(id) on delete cascade,
  type        text not null,
  title       text not null,
  body        text,
  request_id  uuid references printing_requests(id) on delete cascade,
  link        text,
  actor_id    uuid references profiles(id),
  read_at     timestamptz,
  emailed_at  timestamptz,
  created_at  timestamptz not null default now()
);
create index on notifications (user_id, read_at, created_at desc);

create table activity_logs (
  id          bigint generated always as identity primary key,
  actor_id    uuid references profiles(id),
  company_id  uuid references companies(id),
  request_id  uuid references printing_requests(id) on delete set null,
  item_id     uuid,
  entity      text not null,
  entity_id   uuid,
  action      text not null,
  from_status text,
  to_status   text,
  details     jsonb not null default '{}'::jsonb,
  visibility  visibility_scope not null default 'shared',
  created_at  timestamptz not null default now()
);
create index on activity_logs (request_id, created_at desc);
create index on activity_logs (created_at desc);

-- deferred FKs on attachments
alter table attachments
  add foreign key (comment_id) references comments(id) on delete cascade,
  add foreign key (production_update_id) references production_updates(id) on delete cascade,
  add foreign key (delivery_id) references deliveries(id) on delete cascade,
  add foreign key (invoice_id) references invoices(id) on delete cascade,
  add foreign key (payment_id) references payments(id) on delete cascade,
  add foreign key (quotation_id) references quotations(id) on delete cascade;

-- ===== migrations/20261130000002_functions.sql =====
-- =====================================================================
-- PrintFlow 0002: helpers, guards, workflow RPCs, notifications, audit
--
-- Design rule: anything that changes workflow state, money or quantities
-- goes through a SECURITY DEFINER function below which checks the caller's
-- role. Guard triggers stop the `authenticated` role from changing those
-- protected columns directly, so hiding a button is never the only control.
-- =====================================================================

-- ---------------------------------------------------------------------
-- Identity helpers
-- ---------------------------------------------------------------------
create or replace function public.auth_role() returns app_role
language sql stable security definer set search_path = public as $$
  select role from profiles where id = auth.uid() and is_active
$$;

create or replace function public.auth_company() returns company_kind
language sql stable security definer set search_path = public as $$
  select c.kind from profiles p join companies c on c.id = p.company_id
  where p.id = auth.uid() and p.is_active
$$;

create or replace function public.auth_company_id() returns uuid
language sql stable security definer set search_path = public as $$
  select company_id from profiles where id = auth.uid() and is_active
$$;

create or replace function public.has_role(variadic roles app_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce(public.auth_role() = any(roles), false)
$$;

create or replace function public.is_pb() returns boolean language sql stable as $$
  select coalesce(public.auth_company() = 'probottlers', false) $$;
create or replace function public.is_gf() returns boolean language sql stable as $$
  select coalesce(public.auth_company() = 'giraffe', false) $$;

create or replace function public.is_finance_viewer() returns boolean language sql stable as $$
  select public.has_role('pb_admin','pb_finance','gf_admin') $$;

-- true when the statement is running inside one of our SECURITY DEFINER
-- functions (or as service_role), i.e. not a direct client write.
create or replace function public.is_trusted_context() returns boolean language sql stable as $$
  select current_user not in ('authenticated', 'anon')
$$;

create or replace function public.harare_today() returns date language sql stable as $$
  select (now() at time zone 'Africa/Harare')::date $$;

create or replace function public.require(cond boolean, msg text) returns void
language plpgsql immutable as $$
begin
  if cond is not true then raise exception '%', msg using errcode = 'P0001'; end if;
end $$;

-- ---------------------------------------------------------------------
-- Document numbering: PR-2026-0001, Q-2026-0001
-- ---------------------------------------------------------------------
create or replace function public.next_doc_number(p_scope text) returns text
language plpgsql security definer set search_path = public as $$
declare
  y int := extract(year from (now() at time zone 'Africa/Harare'))::int;
  v int;
begin
  insert into doc_counters (scope, year, last_value) values (p_scope, y, 1)
  on conflict (scope, year) do update set last_value = doc_counters.last_value + 1
  returning last_value into v;
  return format('%s-%s-%s', p_scope, y, lpad(v::text, 4, '0'));
end $$;

-- Callable only from the request insert trigger (prevents burning numbers via RPC)
create or replace function public.assign_request_number() returns text
language plpgsql security definer set search_path = public as $$
begin
  if pg_trigger_depth() = 0 then raise exception 'Request numbers are assigned automatically'; end if;
  return public.next_doc_number('PR');
end $$;

-- ---------------------------------------------------------------------
-- Activity log & notifications
-- ---------------------------------------------------------------------
create or replace function public.log_activity(
  p_request uuid, p_entity text, p_entity_id uuid, p_action text,
  p_from text default null, p_to text default null, p_details jsonb default '{}'::jsonb,
  p_visibility visibility_scope default 'shared', p_item uuid default null
) returns void language plpgsql security definer set search_path = public as $$
begin
  insert into activity_logs (actor_id, company_id, request_id, item_id, entity, entity_id, action,
                             from_status, to_status, details, visibility)
  values (auth.uid(), public.auth_company_id(), p_request, p_item, p_entity, p_entity_id, p_action,
          p_from, p_to, coalesce(p_details, '{}'::jsonb), p_visibility);
end $$;

-- Users holding any of the roles (active only)
create or replace function public.users_with_roles(variadic roles app_role[]) returns setof uuid
language sql stable security definer set search_path = public as $$
  select id from profiles where is_active and role = any(roles)
$$;

create or replace function public.notify(
  p_users uuid[], p_type text, p_title text, p_body text, p_request uuid, p_link text default null
) returns void language plpgsql security definer set search_path = public as $$
declare v_link text;
begin
  v_link := coalesce(p_link, case when p_request is not null then '/requests/' || p_request end);
  insert into notifications (user_id, type, title, body, request_id, link, actor_id)
  select distinct u, p_type, p_title, p_body, p_request, v_link, auth.uid()
  from unnest(p_users) u
  join profiles p on p.id = u and p.is_active
  where u is not null and u is distinct from auth.uid();
end $$;

create or replace function public.request_label(p_request uuid) returns text
language sql stable security definer set search_path = public as $$
  select request_number || ' · ' || title from printing_requests where id = p_request
$$;

-- People following a request on each side
create or replace function public.request_pb_people(p_request uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select array(
    select requested_by from printing_requests where id = p_request
    union select id from profiles where is_active and role = 'pb_admin')
$$;
create or replace function public.request_gf_people(p_request uuid) returns uuid[]
language sql stable security definer set search_path = public as $$
  select array(
    select assigned_to from printing_requests where id = p_request and assigned_to is not null
    union select assigned_to from request_items where request_id = p_request and assigned_to is not null
    union select id from profiles where is_active and role = 'gf_admin')
$$;

-- ---------------------------------------------------------------------
-- New auth user -> profile (role comes ONLY from an admin invitation)
-- ---------------------------------------------------------------------
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
declare inv invitations%rowtype;
begin
  select * into inv from invitations
   where lower(email) = lower(new.email) and accepted_at is null and revoked_at is null
   order by created_at desc limit 1;

  insert into profiles (id, email, full_name, company_id, role, is_active)
  values (new.id, new.email,
          coalesce(inv.full_name, new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
          inv.company_id, inv.role, inv.id is not null)
  on conflict (id) do nothing;

  insert into user_preferences (user_id) values (new.id) on conflict do nothing;

  if inv.id is not null then
    update invitations set accepted_at = now() where id = inv.id;
  end if;
  return new;
end $$;

create trigger on_auth_user_created after insert on auth.users
for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------
-- Generic updated_at
-- ---------------------------------------------------------------------
create or replace function public.touch_updated_at() returns trigger language plpgsql as $$
begin new.updated_at := now(); return new; end $$;

create trigger t_profiles_touch before update on profiles for each row execute function touch_updated_at();
create trigger t_requests_touch before update on printing_requests for each row execute function touch_updated_at();
create trigger t_items_touch before update on request_items for each row execute function touch_updated_at();
create trigger t_quotes_touch before update on quotations for each row execute function touch_updated_at();
create trigger t_invoices_touch before update on invoices for each row execute function touch_updated_at();

-- Profiles: users may edit their own name/title/phone/avatar but never role/company/active
create or replace function public.guard_profiles() returns trigger language plpgsql as $$
begin
  if public.is_trusted_context() then return new; end if;
  if new.role is distinct from old.role or new.company_id is distinct from old.company_id
     or new.is_active is distinct from old.is_active or new.email is distinct from old.email then
    raise exception 'Role, company and status can only be changed by an administrator from the Team page';
  end if;
  return new;
end $$;
create trigger t_profiles_guard before update on profiles for each row execute function guard_profiles();

-- ---------------------------------------------------------------------
-- Printing requests: numbering + column guards
-- ---------------------------------------------------------------------
create or replace function public.before_request_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_trusted_context() then
    perform require(public.is_pb(), 'Only Probottlers users can create printing requests');
    new.requested_by := auth.uid();
    new.status := 'draft';
    new.submitted_at := null; new.completed_at := null; new.cancelled_at := null;
    new.assigned_to := null; new.quoted_currency := null; new.hold_from_status := null;
  end if;
  if new.request_number is null then
    new.request_number := public.assign_request_number();
  end if;
  return new;
end $$;
create trigger t_requests_before_insert before insert on printing_requests
for each row execute function before_request_insert();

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

  if r in ('pb_admin','pb_requester') then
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
create trigger t_requests_guard before update on printing_requests
for each row execute function guard_request_update();

create or replace function public.after_request_update() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    perform log_activity(new.id, 'request', new.id, 'status_changed', old.status::text, new.status::text);
  end if;
  if new.priority is distinct from old.priority then
    perform log_activity(new.id, 'request', new.id, 'priority_changed', old.priority::text, new.priority::text);
    if new.status <> 'draft' then
      perform notify(request_gf_people(new.id), 'priority_changed',
        'Priority changed to ' || initcap(new.priority::text), request_label(new.id), new.id);
    end if;
  end if;
  if new.required_by is distinct from old.required_by and new.status <> 'draft' then
    perform log_activity(new.id, 'request', new.id, 'deadline_changed', old.required_by::text, new.required_by::text);
    perform notify(request_gf_people(new.id), 'deadline_changed',
      'Deadline changed to ' || coalesce(to_char(new.required_by, 'DD Mon YYYY'), 'none'), request_label(new.id), new.id);
  end if;
  if new.assigned_to is distinct from old.assigned_to and new.assigned_to is not null then
    perform log_activity(new.id, 'request', new.id, 'assigned', null, null,
      jsonb_build_object('assigned_to', new.assigned_to), 'shared');
    perform notify(array[new.assigned_to], 'assigned', 'You were assigned a printing job', request_label(new.id), new.id);
  end if;
  return null;
end $$;
create trigger t_requests_after_update after update on printing_requests
for each row execute function after_request_update();

-- ---------------------------------------------------------------------
-- Request items guards
-- ---------------------------------------------------------------------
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
    perform require(r in ('pb_admin','pb_requester'), 'Only Probottlers can add printing items');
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
    perform require(r in ('pb_admin','pb_requester') and req.status in ('draft','request_submitted','awaiting_quotation'),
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

  perform require(r in ('pb_admin','pb_requester'), 'You do not have permission to edit this item');
  perform require(new.assigned_to is not distinct from old.assigned_to, 'Production assignment is managed by Giraffe');
  perform require(req.status in ('draft','request_submitted','awaiting_quotation'),
    'Item specifications are locked once quoting has started. Use comments to request changes.');
  return new;
end $$;
create trigger t_items_guard before insert or update or delete on request_items
for each row execute function guard_item_write();

-- ---------------------------------------------------------------------
-- Status derivation
-- ---------------------------------------------------------------------
create or replace function public.has_live_approved_quote(p_request uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from quotations where request_id = p_request and status in ('approved','partially_approved'))
$$;

create or replace function public.recompute_item_status(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  it request_items%rowtype;
  s request_status;
begin
  select * into it from request_items where id = p_item for update;
  if not found then return; end if;
  if it.is_cancelled then s := 'cancelled';
  elsif it.production_stage < 'quotation_approved' then s := it.production_stage;
  elsif it.qty_accepted + it.qty_closed >= it.quantity_required then s := 'completed';
  elsif it.qty_delivered >= it.quantity_required then s := 'delivered';
  elsif it.qty_delivered > 0 then s := 'partially_delivered';
  else s := it.production_stage;
  end if;
  if s is distinct from it.status then
    update request_items set status = s where id = p_item;
    perform log_activity(it.request_id, 'item', it.id, 'item_status_changed', it.status::text, s::text,
      jsonb_build_object('item', it.name), 'shared', it.id);
  end if;
end $$;

create or replace function public.recompute_request_status(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare
  req printing_requests%rowtype;
  n_active int; n_completed int; n_done int; n_delivering int;
  min_stage request_status;
  s request_status;
begin
  select * into req from printing_requests where id = p_request for update;
  if req.status in ('draft','cancelled','on_hold','completed') then return; end if;
  if not public.has_live_approved_quote(p_request) then return; end if;

  select count(*) filter (where not is_cancelled),
         count(*) filter (where not is_cancelled and status = 'completed'),
         count(*) filter (where not is_cancelled and status in ('delivered','completed')),
         count(*) filter (where not is_cancelled and qty_delivered > 0),
         min(status) filter (where not is_cancelled)
    into n_active, n_completed, n_done, n_delivering, min_stage
    from request_items where request_id = p_request;

  if n_active = 0 then return; end if;
  if n_completed = n_active then s := 'completed';
  elsif n_done = n_active then s := 'delivered';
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
    elsif s = 'ready_for_dispatch' then
      perform notify(request_pb_people(p_request), 'ready_for_dispatch',
        'Items are ready for dispatch', request_label(p_request), p_request);
    end if;
  end if;
end $$;

-- Pre-approval: request and every active item share one status
create or replace function public.set_request_status(p_request uuid, p_status request_status) returns void
language plpgsql security definer set search_path = public as $$
begin
  update printing_requests set status = p_status where id = p_request and status is distinct from p_status;
  update request_items set status = p_status, production_stage = p_status
   where request_id = p_request and not is_cancelled and status is distinct from p_status;
end $$;

-- ---------------------------------------------------------------------
-- RPC: request lifecycle
-- ---------------------------------------------------------------------
create or replace function public.submit_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype;
begin
  select * into req from printing_requests where id = p_request for update;
  perform require(found, 'Request not found');
  perform require(public.has_role('pb_admin') or (public.has_role('pb_requester') and req.requested_by = auth.uid()),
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

create or replace function public.acknowledge_request(p_request uuid) returns void
language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype;
begin
  perform require(public.has_role('gf_admin'), 'Only Giraffe administrators can acknowledge requests');
  select * into req from printing_requests where id = p_request for update;
  perform require(req.status = 'request_submitted', 'Request is not awaiting acknowledgement');
  perform set_request_status(p_request, 'awaiting_quotation');
  perform notify(request_pb_people(p_request), 'acknowledged', 'Giraffe is preparing a quotation', request_label(p_request), p_request);
end $$;

create or replace function public.set_request_hold(p_request uuid, p_hold boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype;
begin
  perform require(public.has_role('pb_admin','gf_admin'), 'Only administrators can place requests on hold');
  select * into req from printing_requests where id = p_request for update;
  if p_hold then
    perform require(req.status not in ('draft','on_hold','completed','cancelled'), 'This request cannot be placed on hold');
    update printing_requests set hold_from_status = status, status = 'on_hold' where id = p_request;
    perform log_activity(p_request, 'request', p_request, 'put_on_hold', null, null, jsonb_build_object('reason', p_reason));
  else
    perform require(req.status = 'on_hold', 'Request is not on hold');
    update printing_requests set status = coalesce(hold_from_status, 'request_submitted'), hold_from_status = null where id = p_request;
    perform log_activity(p_request, 'request', p_request, 'resumed', null, null, jsonb_build_object('reason', p_reason));
    perform recompute_request_status(p_request);
  end if;
  perform notify(request_pb_people(p_request) || request_gf_people(p_request), 'hold',
    case when p_hold then 'Request placed on hold' else 'Request resumed' end,
    coalesce(p_reason, request_label(p_request)), p_request);
end $$;

create or replace function public.cancel_request(p_request uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype;
begin
  select * into req from printing_requests where id = p_request for update;
  perform require(found, 'Request not found');
  perform require(public.has_role('pb_admin')
    or (public.has_role('pb_requester') and req.requested_by = auth.uid() and req.status in ('draft','request_submitted','awaiting_quotation')),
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
  perform require(public.has_role('pb_admin','pb_requester'), 'Only Probottlers users can duplicate requests');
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

-- ---------------------------------------------------------------------
-- RPC: quotations
-- ---------------------------------------------------------------------
create or replace function public.recompute_quotation_totals(p_quote uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q quotations%rowtype;
  li_sub numeric; li_disc numeric; li_tax numeric; ch_sub numeric; ch_tax numeric;
  appr_lines numeric; any_approved boolean;
begin
  select * into q from quotations where id = p_quote;
  if not found then return; end if;
  select coalesce(sum(total_cost),0), coalesce(sum(discount),0), coalesce(sum(tax_amount),0),
         coalesce(sum(final_cost) filter (where decision = 'approved'),0),
         coalesce(bool_or(decision = 'approved'), false)
    into li_sub, li_disc, li_tax, appr_lines, any_approved
    from quotation_lines where quotation_id = p_quote;
  select coalesce(sum(amount),0), coalesce(sum(tax_amount),0) into ch_sub, ch_tax
    from quotation_charges where quotation_id = p_quote;

  update quotations set
    items_subtotal = li_sub, discount_total = li_disc, items_tax_total = li_tax,
    charges_subtotal = ch_sub, charges_tax_total = ch_tax,
    grand_total = (li_sub - li_disc + li_tax) + (ch_sub + ch_tax),
    -- additional charges are counted once, and only when at least one line is approved
    approved_total = case when q.status in ('approved','partially_approved','superseded') and any_approved
                          then appr_lines + ch_sub + ch_tax else 0 end
  where id = p_quote;
end $$;

-- Lines/charges can only be written while the quotation is a draft, by Giraffe admins
create or replace function public.guard_quote_children() returns trigger
language plpgsql set search_path = public as $$
declare q quotations%rowtype; qid uuid;
begin
  qid := coalesce(new.quotation_id, old.quotation_id);
  select * into q from quotations where id = qid;
  if not public.is_trusted_context() then
    perform require(public.has_role('gf_admin'), 'Only Giraffe administrators can enter or revise pricing');
    perform require(q.status = 'draft', 'This quotation is locked. Create a revision to change prices.');
    if tg_table_name = 'quotation_lines' and tg_op <> 'DELETE' then
      perform require(new.decision = 'pending', 'Line decisions are made by Probottlers');
      perform require(exists (select 1 from request_items i where i.id = new.request_item_id and i.request_id = q.request_id),
        'Item does not belong to this request');
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;
create trigger t_qlines_guard before insert or update or delete on quotation_lines for each row execute function guard_quote_children();
create trigger t_qcharges_guard before insert or update or delete on quotation_charges for each row execute function guard_quote_children();

create or replace function public.after_quote_children() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform recompute_quotation_totals(coalesce(new.quotation_id, old.quotation_id));
  return null;
end $$;
create trigger t_qlines_totals after insert or update or delete on quotation_lines for each row execute function after_quote_children();
create trigger t_qcharges_totals after insert or update or delete on quotation_charges for each row execute function after_quote_children();

create or replace function public.guard_quotation() returns trigger language plpgsql as $$
begin
  if public.is_trusted_context() then return case when tg_op='DELETE' then old else new end; end if;
  if tg_op = 'INSERT' then
    raise exception 'Use "Create quotation" to start a quotation';
  elsif tg_op = 'DELETE' then
    perform require(public.has_role('gf_admin') and old.status = 'draft', 'Only draft quotations can be deleted');
    return old;
  end if;
  perform require(public.has_role('gf_admin'), 'Only Giraffe administrators can edit quotations');
  perform require(old.status = 'draft', 'This quotation is locked. Create a revision to change it.');
  if (to_jsonb(new) - 'notes' - 'valid_until' - 'currency' - 'pdf_attachment_id' - 'updated_at')
     <> (to_jsonb(old) - 'notes' - 'valid_until' - 'currency' - 'pdf_attachment_id' - 'updated_at') then
    raise exception 'Only notes, validity, currency and the PDF can be edited directly';
  end if;
  return new;
end $$;
create trigger t_quotes_guard before insert or update or delete on quotations for each row execute function guard_quotation();

create or replace function public.after_quotation_status() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status then
    perform log_activity(new.request_id, 'quotation', new.id, 'quotation_' || new.status::text,
      old.status::text, new.status::text,
      jsonb_build_object('quote_number', new.quote_number, 'version', new.version_no, 'grand_total', new.grand_total, 'currency', new.currency),
      (case when new.status = 'draft' then 'giraffe_internal' else 'shared' end)::visibility_scope);
  end if;
  return null;
end $$;
create trigger t_quotes_after after update on quotations for each row execute function after_quotation_status();

create or replace function public.default_tax_rate(p_currency text) returns numeric
language sql stable security definer set search_path = public as $$
  select coalesce((select rate from tax_rates where is_active and is_default and (currency = p_currency or currency is null)
                   order by (currency is null) limit 1), 0)
$$;

create or replace function public.create_quotation(p_request uuid, p_currency text default 'USD') returns uuid
language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype; qid uuid; num text; tax numeric;
begin
  perform require(public.has_role('gf_admin'), 'Only Giraffe administrators can create quotations');
  select * into req from printing_requests where id = p_request for update;
  perform require(req.status in ('request_submitted','awaiting_quotation'), 'This request is not awaiting a quotation');
  perform require(not exists (select 1 from quotations where request_id = p_request and status in ('draft','submitted')),
    'A quotation is already open for this request');
  perform require(exists (select 1 from currencies where code = p_currency and is_active), 'Unknown currency');

  if exists (select 1 from quotations where request_id = p_request) then
    -- previous version was rejected / revision requested: build the next version from it
    select id into qid from quotations where request_id = p_request order by version_no desc limit 1;
    return public.create_quotation_revision(qid);
  end if;

  num := next_doc_number('Q');
  tax := default_tax_rate(p_currency);
  insert into quotations (request_id, quote_number, version_no, status, currency, created_by, valid_until)
  values (p_request, num, 1, 'draft', p_currency, auth.uid(), harare_today() + 30)
  returning id into qid;

  insert into quotation_lines (quotation_id, request_item_id, line_no, quantity, uom, unit_cost, tax_rate, est_completion)
  select qid, id, line_no, quantity_required, uom, 0, tax, req.required_by
  from request_items where request_id = p_request and not is_cancelled order by line_no;

  if req.status = 'request_submitted' then perform set_request_status(p_request, 'awaiting_quotation'); end if;
  return qid;
end $$;

create or replace function public.create_quotation_revision(p_quote uuid) returns uuid
language plpgsql security definer set search_path = public as $$
declare q quotations%rowtype; req printing_requests%rowtype; nid uuid;
begin
  perform require(public.has_role('gf_admin'), 'Only Giraffe administrators can revise quotations');
  select * into q from quotations where id = p_quote;
  perform require(found, 'Quotation not found');
  select * into req from printing_requests where id = q.request_id for update;
  perform require(req.status not in ('completed','cancelled','draft'), 'This request is closed');
  perform require(q.status <> 'draft', 'This version is still a draft — edit it directly');
  perform require(not exists (select 1 from quotations where request_id = q.request_id and status in ('draft','submitted')),
    'A newer version is already open');

  insert into quotations (request_id, quote_number, version_no, status, currency, notes, created_by, valid_until, supersedes_id)
  values (q.request_id, q.quote_number,
          (select max(version_no) + 1 from quotations where request_id = q.request_id),
          'draft', q.currency, q.notes, auth.uid(), harare_today() + 30, q.id)
  returning id into nid;

  insert into quotation_lines (quotation_id, request_item_id, line_no, quantity, uom, unit_cost, discount, tax_rate, est_completion, remarks)
  select nid, l.request_item_id, l.line_no, l.quantity, l.uom, l.unit_cost, l.discount, l.tax_rate, l.est_completion, l.remarks
  from quotation_lines l join request_items i on i.id = l.request_item_id
  where l.quotation_id = q.id and not i.is_cancelled;

  -- items added to the request after this version (pre-approval only)
  insert into quotation_lines (quotation_id, request_item_id, line_no, quantity, uom, unit_cost, tax_rate, est_completion)
  select nid, i.id, i.line_no, i.quantity_required, i.uom, 0, default_tax_rate(q.currency), req.required_by
  from request_items i
  where i.request_id = q.request_id and not i.is_cancelled
    and not exists (select 1 from quotation_lines l where l.quotation_id = nid and l.request_item_id = i.id);

  insert into quotation_charges (quotation_id, charge_type, description, amount, tax_rate)
  select nid, charge_type, description, amount, tax_rate from quotation_charges where quotation_id = q.id;

  if req.status = 'request_submitted' then perform set_request_status(q.request_id, 'awaiting_quotation'); end if;
  return nid;
end $$;

create or replace function public.submit_quotation(p_quote uuid) returns void
language plpgsql security definer set search_path = public as $$
declare q quotations%rowtype; req printing_requests%rowtype;
begin
  perform require(public.has_role('gf_admin'), 'Only Giraffe administrators can submit quotations');
  select * into q from quotations where id = p_quote for update;
  perform require(q.status = 'draft', 'Only draft quotations can be submitted');
  perform require(exists (select 1 from quotation_lines where quotation_id = p_quote), 'The quotation has no items');
  perform require(not exists (select 1 from quotation_lines where quotation_id = p_quote and unit_cost <= 0),
    'Enter a unit cost for every item before submitting');
  select * into req from printing_requests where id = q.request_id for update;
  perform require(req.status not in ('cancelled','completed','on_hold'), 'This request is closed or on hold');

  update quotations set status = 'submitted', submitted_by = auth.uid(), submitted_at = now() where id = p_quote;
  if not has_live_approved_quote(q.request_id) then
    perform set_request_status(q.request_id, 'quotation_submitted');
    perform set_request_status(q.request_id, 'awaiting_cost_approval');
  end if;
  perform notify(request_pb_people(q.request_id), 'quotation_submitted',
    format('Quotation %s v%s submitted — %s %s', q.quote_number, q.version_no, q.currency,
           to_char((select grand_total from quotations where id = p_quote), 'FM999,999,999,990.00')),
    request_label(q.request_id), q.request_id);
end $$;

-- p_action: approve | reject | request_revision
-- p_lines:  optional {"<quotation_line_id>": "approved"|"rejected", ...}; omitted lines are approved
create or replace function public.decide_quotation(p_quote uuid, p_action text, p_lines jsonb default null, p_note text default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  q quotations%rowtype; req printing_requests%rowtype;
  n_approved int; n_rejected int; new_status quotation_status; prev_approved uuid;
  ln record;
begin
  perform require(public.has_role('pb_admin'), 'Only Probottlers administrators can approve or reject quotations');
  select * into q from quotations where id = p_quote for update;
  perform require(found, 'Quotation not found');
  perform require(q.status = 'submitted', 'This quotation is not awaiting a decision');
  select * into req from printing_requests where id = q.request_id for update;
  perform require(req.status not in ('cancelled','completed','on_hold'), 'This request is closed or on hold');
  select id into prev_approved from quotations where request_id = q.request_id and status in ('approved','partially_approved');

  if p_action = 'approve' then
    update quotation_lines l set decision = case
        when p_lines is not null and p_lines ? l.id::text then (p_lines->>l.id::text)::line_decision
        else 'approved' end
      where l.quotation_id = p_quote;
    select count(*) filter (where decision = 'approved'), count(*) filter (where decision = 'rejected')
      into n_approved, n_rejected from quotation_lines where quotation_id = p_quote;
    perform require(n_approved > 0, 'Approve at least one item, or reject the quotation');

    -- items already in production cannot be dropped through a revision
    for ln in select l.request_item_id, i.qty_printed, i.name from quotation_lines l join request_items i on i.id = l.request_item_id
              where l.quotation_id = p_quote and l.decision = 'rejected' loop
      perform require(ln.qty_printed = 0, format('"%s" is already in production and cannot be rejected', ln.name));
    end loop;

    new_status := case when n_rejected > 0 then 'partially_approved' else 'approved' end;
    if prev_approved is not null then
      update quotations set status = 'superseded' where id = prev_approved;
    end if;
    update quotations set status = new_status, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_quote;
    perform recompute_quotation_totals(p_quote);
    if prev_approved is not null then perform recompute_quotation_totals(prev_approved); end if;
    update printing_requests set quoted_currency = q.currency where id = q.request_id;

    -- item outcomes
    update request_items i set is_cancelled = true, status = 'cancelled'
      from quotation_lines l where l.quotation_id = p_quote and l.request_item_id = i.id and l.decision = 'rejected';

    if prev_approved is null then
      perform set_request_status(q.request_id, 'quotation_approved');
      update request_items set production_stage = case when proof_required then 'awaiting_proof_approval'::request_status
                                                       else 'ready_for_production'::request_status end
        where request_id = q.request_id and not is_cancelled;
      -- items whose proof was already approved skip straight to production readiness
      update request_items i set production_stage = 'ready_for_production'
        where i.request_id = q.request_id and not i.is_cancelled and i.production_stage = 'awaiting_proof_approval'
          and exists (select 1 from proof_versions p where p.item_id = i.id and p.status = 'approved');
      perform recompute_item_status(id) from request_items where request_id = q.request_id;
      update printing_requests set status = (select min(status) from request_items where request_id = q.request_id and not is_cancelled)
        where id = q.request_id;
    end if;
    perform recompute_request_status(q.request_id);

  elsif p_action in ('reject', 'request_revision') then
    perform require(coalesce(trim(p_note), '') <> '', 'Explain what needs to change');
    new_status := case when p_action = 'reject' then 'rejected' else 'revision_requested' end;
    update quotations set status = new_status, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_quote;
    if prev_approved is null then
      perform set_request_status(q.request_id, 'awaiting_quotation');
    end if;
  else
    raise exception 'Unknown action %', p_action;
  end if;

  insert into quotation_approvals (quotation_id, decision, note, line_decisions, decided_by)
  values (p_quote, new_status, p_note, p_lines, auth.uid());

  perform notify(request_gf_people(q.request_id), 'quotation_' || new_status::text,
    format('Quotation %s v%s %s', q.quote_number, q.version_no, replace(new_status::text, '_', ' ')),
    coalesce(p_note, request_label(q.request_id)), q.request_id);
end $$;

-- ---------------------------------------------------------------------
-- Proofs
-- ---------------------------------------------------------------------
create or replace function public.before_proof_insert() returns trigger
language plpgsql set search_path = public as $$
declare it request_items%rowtype;
begin
  select * into it from request_items where id = new.item_id;
  perform require(found and it.request_id = new.request_id, 'Item does not belong to this request');
  if not public.is_trusted_context() then
    perform require(public.has_role('gf_admin','gf_production'), 'Only Giraffe can upload print proofs');
    perform require(not it.is_cancelled and it.status not in ('completed','cancelled'), 'This item is closed');
    new.uploaded_by := auth.uid();
    new.status := 'pending'; new.decided_by := null; new.decided_at := null; new.decision_note := null;
  end if;
  select coalesce(max(version_no), 0) + 1 into new.version_no from proof_versions where item_id = new.item_id;
  return new;
end $$;
create trigger t_proofs_before_insert before insert on proof_versions for each row execute function before_proof_insert();

create or replace function public.after_proof_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  update proof_versions set status = 'superseded' where item_id = new.item_id and status = 'pending' and id <> new.id;
  perform log_activity(new.request_id, 'proof', new.id, 'proof_uploaded', null, null,
    jsonb_build_object('version', new.version_no, 'type', new.proof_type, 'file', new.file_name), 'shared', new.item_id);
  perform notify(request_pb_people(new.request_id), 'proof_submitted',
    format('Print proof v%s ready for review', new.version_no), request_label(new.request_id), new.request_id,
    '/requests/' || new.request_id || '?tab=proofs&proof=' || new.id);
  return null;
end $$;
create trigger t_proofs_after_insert after insert on proof_versions for each row execute function after_proof_insert();

create or replace function public.guard_proof_update() returns trigger language plpgsql as $$
begin
  if public.is_trusted_context() then return new; end if;
  raise exception 'Use Approve / Reject to decide on a proof';
end $$;
create trigger t_proofs_guard before update on proof_versions for each row execute function guard_proof_update();

create or replace function public.decide_proof(p_proof uuid, p_decision proof_status, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare pv proof_versions%rowtype; it request_items%rowtype;
begin
  perform require(public.has_role('pb_admin'), 'Only Probottlers administrators can approve or reject proofs');
  perform require(p_decision in ('approved','rejected','changes_requested'), 'Invalid decision');
  select * into pv from proof_versions where id = p_proof for update;
  perform require(found, 'Proof not found');
  perform require(pv.status = 'pending', 'This proof version has already been decided or superseded');
  perform require(p_decision = 'approved' or coalesce(trim(p_note), '') <> '', 'Describe the corrections needed');

  update proof_versions set status = p_decision, decided_by = auth.uid(), decided_at = now(), decision_note = p_note where id = p_proof;
  perform log_activity(pv.request_id, 'proof', pv.id, 'proof_' || p_decision::text, null, null,
    jsonb_build_object('version', pv.version_no, 'note', p_note), 'shared', pv.item_id);

  if p_decision = 'approved' then
    select * into it from request_items where id = pv.item_id for update;
    if it.production_stage = 'awaiting_proof_approval' then
      update request_items set production_stage = 'ready_for_production' where id = it.id;
      perform recompute_item_status(it.id);
      perform recompute_request_status(pv.request_id);
    end if;
  end if;

  perform notify(request_gf_people(pv.request_id), 'proof_' || p_decision::text,
    format('Proof v%s %s', pv.version_no, replace(p_decision::text, '_', ' ')),
    coalesce(p_note, request_label(pv.request_id)), pv.request_id,
    '/requests/' || pv.request_id || '?tab=proofs&proof=' || pv.id);
end $$;

create or replace function public.before_pin_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_trusted_context() then
    new.author_id := auth.uid(); new.company_id := public.auth_company_id();
    new.is_resolved := false; new.resolved_by := null;
  end if;
  select coalesce(max(pin_no), 0) + 1 into new.pin_no from pinned_feedback where proof_version_id = new.proof_version_id;
  return new;
end $$;
create trigger t_pins_before_insert before insert on pinned_feedback for each row execute function before_pin_insert();

create or replace function public.guard_pin_update() returns trigger language plpgsql as $$
begin
  if public.is_trusted_context() then return new; end if;
  if (to_jsonb(new) - 'is_resolved' - 'resolved_by') <> (to_jsonb(old) - 'is_resolved' - 'resolved_by') then
    raise exception 'Only the resolved state of a pin can be changed';
  end if;
  new.resolved_by := case when new.is_resolved then auth.uid() end;
  return new;
end $$;
create trigger t_pins_guard before update on pinned_feedback for each row execute function guard_pin_update();

-- ---------------------------------------------------------------------
-- Production progress
-- ---------------------------------------------------------------------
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
  perform require(has_live_approved_quote(it.request_id), 'Production cannot start before the quotation is approved');
  perform require(p_stage in ('ready_for_production','printing_in_progress','finishing','quality_control','ready_for_dispatch'),
    'Choose a production stage');
  perform require(p_stage = 'ready_for_production' or not it.proof_required
      or exists (select 1 from proof_versions where item_id = p_item and status = 'approved'),
    'This item needs an approved print proof before production starts');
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

-- Kanban drag-and-drop: only moves that map to a permitted action are allowed
create or replace function public.move_request_stage(p_request uuid, p_target request_status) returns void
language plpgsql security definer set search_path = public as $$
declare req printing_requests%rowtype; it record;
begin
  select * into req from printing_requests where id = p_request;
  perform require(found, 'Request not found');
  if p_target = req.status then return; end if;
  if p_target = 'awaiting_quotation' and req.status = 'request_submitted' then
    perform acknowledge_request(p_request); return;
  end if;
  if p_target in ('ready_for_production','printing_in_progress','finishing','quality_control','ready_for_dispatch') then
    perform require(public.has_role('gf_admin','gf_production'), 'Only Giraffe can move jobs between production stages');
    for it in select * from request_items where request_id = p_request and not is_cancelled and status not in ('delivered','completed') loop
      perform record_production_progress(it.id, p_target,
        it.qty_printed, it.qty_qc_passed, it.qty_rejected,
        case when p_target = 'ready_for_dispatch' and it.qty_ready_dispatch = 0 then it.qty_qc_passed else it.qty_ready_dispatch end,
        'Moved on production board', false);
    end loop;
    return;
  end if;
  raise exception 'This move needs a specific action (quotation approval, proof approval, delivery or receipt) from the request page';
end $$;

-- ---------------------------------------------------------------------
-- Deliveries
-- ---------------------------------------------------------------------
create or replace function public.recompute_item_delivery(p_item uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  update request_items i set
    qty_delivered = coalesce((select sum(di.qty_delivered) from delivery_items di where di.item_id = i.id), 0),
    qty_accepted  = coalesce((select sum(di.qty_accepted) from delivery_items di join deliveries d on d.id = di.delivery_id
                              where di.item_id = i.id and d.status <> 'dispatched'), 0)
  where i.id = p_item;
  perform recompute_item_status(p_item);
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

-- p_items: [{"delivery_item_id": "...", "accepted": 90, "damaged": 5, "missing": 5, "notes": "..."}]
create or replace function public.confirm_delivery_receipt(
  p_delivery uuid, p_items jsonb, p_feedback text default null, p_actual_date date default null
) returns void language plpgsql security definer set search_path = public as $$
declare d deliveries%rowtype; req printing_requests%rowtype; e jsonb; di delivery_items%rowtype; issues boolean := false;
begin
  select * into d from deliveries where id = p_delivery for update;
  perform require(found, 'Delivery not found');
  select * into req from printing_requests where id = d.request_id for update;
  perform require(public.has_role('pb_admin') or (public.has_role('pb_requester') and req.requested_by = auth.uid()),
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

-- Formally close an outstanding balance (e.g. reduced requirement) so the request can complete
create or replace function public.close_item_balance(p_item uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare it request_items%rowtype;
begin
  perform require(public.has_role('pb_admin'), 'Only Probottlers administrators can close outstanding balances');
  perform require(coalesce(trim(p_reason), '') <> '', 'Give a reason for closing the balance');
  select * into it from request_items where id = p_item for update;
  perform require(found and not it.is_cancelled, 'Item not found');
  perform require(has_live_approved_quote(it.request_id), 'Only approved items can be closed');
  update request_items set qty_closed = greatest(quantity_required - qty_accepted, 0), closed_reason = p_reason where id = p_item;
  perform log_activity(it.request_id, 'item', it.id, 'balance_closed', null, null,
    jsonb_build_object('item', it.name, 'closed_qty', greatest(it.quantity_required - it.qty_accepted, 0), 'reason', p_reason), 'shared', it.id);
  perform recompute_item_status(p_item);
  perform recompute_request_status(it.request_id);
end $$;

-- ---------------------------------------------------------------------
-- Comments
-- ---------------------------------------------------------------------
create or replace function public.before_comment_insert() returns trigger
language plpgsql set search_path = public as $$
declare ck company_kind;
begin
  if not public.is_trusted_context() then
    new.author_id := auth.uid(); new.company_id := public.auth_company_id();
    new.is_resolved := false; new.resolved_by := null; new.resolved_at := null; new.edited_at := null;
  end if;
  select kind into ck from companies where id = new.company_id;
  perform require(new.visibility = 'shared'
    or (new.visibility = 'probottlers_internal' and ck = 'probottlers')
    or (new.visibility = 'giraffe_internal' and ck = 'giraffe'), 'You cannot post to that channel');
  if new.parent_id is not null then
    perform require(exists (select 1 from comments c where c.id = new.parent_id and c.request_id = new.request_id
                            and c.visibility = new.visibility), 'Replies must stay in the same thread');
  end if;
  return new;
end $$;
create trigger t_comments_before_insert before insert on comments for each row execute function before_comment_insert();

create or replace function public.guard_comment_update() returns trigger language plpgsql as $$
begin
  if public.is_trusted_context() then return new; end if;
  if new.body is distinct from old.body then
    perform require(old.author_id = auth.uid(), 'You can only edit your own comments');
    new.edited_at := now();
  end if;
  if (to_jsonb(new) - 'body' - 'edited_at' - 'is_resolved' - 'resolved_by' - 'resolved_at')
     <> (to_jsonb(old) - 'body' - 'edited_at' - 'is_resolved' - 'resolved_by' - 'resolved_at') then
    raise exception 'Only the text or resolved state of a comment can change';
  end if;
  if new.is_resolved is distinct from old.is_resolved then
    new.resolved_by := case when new.is_resolved then auth.uid() end;
    new.resolved_at := case when new.is_resolved then now() end;
  end if;
  return new;
end $$;
create trigger t_comments_guard before update on comments for each row execute function guard_comment_update();

create or replace function public.after_comment_insert() returns trigger
language plpgsql security definer set search_path = public as $$
declare ck company_kind; recipients uuid[]; mentioned uuid[]; author text;
begin
  select kind into ck from companies where id = new.company_id;
  select full_name into author from profiles where id = new.author_id;

  recipients := case new.visibility
    when 'shared' then request_pb_people(new.request_id) || request_gf_people(new.request_id)
    when 'probottlers_internal' then request_pb_people(new.request_id)
    else request_gf_people(new.request_id) end;

  -- mentions, restricted to people allowed to read the channel
  select array_agg(p.id) into mentioned
  from profiles p join companies c on c.id = p.company_id
  where p.id = any(new.mentions) and p.is_active
    and (new.visibility = 'shared'
      or (new.visibility = 'probottlers_internal' and c.kind = 'probottlers')
      or (new.visibility = 'giraffe_internal' and c.kind = 'giraffe'));

  if mentioned is not null then
    perform notify(mentioned, 'mention', author || ' mentioned you', left(new.body, 180), new.request_id,
      '/requests/' || new.request_id || '?tab=comments#c-' || new.id);
  end if;
  perform notify(array(select unnest(recipients) except select unnest(coalesce(mentioned, '{}'))),
    'comment', author || ' commented on ' || (select request_number from printing_requests where id = new.request_id),
    left(new.body, 180), new.request_id, '/requests/' || new.request_id || '?tab=comments#c-' || new.id);
  return null;
end $$;
create trigger t_comments_after_insert after insert on comments for each row execute function after_comment_insert();

-- ---------------------------------------------------------------------
-- Invoices & payments
-- ---------------------------------------------------------------------
create or replace function public.invoice_paid(p_invoice uuid) returns numeric
language sql stable security definer set search_path = public as $$
  select case when auth.uid() is null or public.has_role('pb_admin','pb_finance','gf_admin') then
    (select coalesce(sum(a.amount), 0) from payment_allocations a join payments p on p.id = a.payment_id
     where a.invoice_id = p_invoice and not p.is_void) end
$$;

create or replace function public.before_invoice_write() returns trigger
language plpgsql set search_path = public as $$
declare aq quotations%rowtype; invoiced numeric;
begin
  if tg_op = 'INSERT' then
    if not public.is_trusted_context() then
      perform require(public.has_role('gf_admin'), 'Only Giraffe administrators can upload invoices');
      new.created_by := auth.uid();
      new.review_status := 'accepted'; new.is_disputed := false; new.is_void := false;
      new.reviewed_by := null; new.reviewed_at := null;
    end if;
    select * into aq from quotations where request_id = new.request_id and status in ('approved','partially_approved');
    perform require(found, 'Invoices can only be raised against a request with an approved quotation');
    perform require(new.currency = aq.currency, format('Invoice currency must match the approved quotation (%s)', aq.currency));
    new.quotation_id := aq.id;
    select coalesce(sum(amount), 0) into invoiced from invoices where request_id = new.request_id and not is_void and review_status <> 'rejected';
    if invoiced + new.amount > aq.approved_total then
      new.exceeds_approved := true;
      new.review_status := 'pending_review';
    end if;
    return new;
  end if;

  -- UPDATE
  if public.is_trusted_context() then return new; end if;
  perform require(public.has_role('gf_admin'), 'You cannot edit invoices');
  perform require(not old.is_void, 'This invoice is void');
  perform require(public.invoice_paid(old.id) = 0, 'Invoices with payments are locked');
  if (to_jsonb(new) - 'invoice_date' - 'po_number' - 'due_date' - 'payment_terms' - 'remarks' - 'updated_at')
     <> (to_jsonb(old) - 'invoice_date' - 'po_number' - 'due_date' - 'payment_terms' - 'remarks' - 'updated_at') then
    raise exception 'Amount, currency and request cannot be changed. Void the invoice and upload a corrected one.';
  end if;
  return new;
end $$;
create trigger t_invoices_before before insert or update on invoices for each row execute function before_invoice_write();

create or replace function public.after_invoice_insert() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform log_activity(new.request_id, 'invoice', new.id, 'invoice_uploaded', null, null,
    jsonb_build_object('number', new.invoice_number, 'amount', new.amount, 'currency', new.currency, 'exceeds_approved', new.exceeds_approved));
  perform notify(array(select users_with_roles('pb_admin','pb_finance')),
    case when new.exceeds_approved then 'invoice_review' else 'new_invoice' end,
    format('Invoice %s — %s %s%s', new.invoice_number, new.currency, to_char(new.amount, 'FM999,999,999,990.00'),
           case when new.exceeds_approved then ' (exceeds approved amount — review required)' else '' end),
    request_label(new.request_id), new.request_id, '/invoices?invoice=' || new.id);
  return null;
end $$;
create trigger t_invoices_after_insert after insert on invoices for each row execute function after_invoice_insert();

create or replace function public.review_invoice(p_invoice uuid, p_decision invoice_review, p_note text default null) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices%rowtype;
begin
  perform require(public.has_role('pb_admin'), 'Only Probottlers administrators can review invoices');
  perform require(p_decision in ('accepted','rejected'), 'Invalid decision');
  select * into inv from invoices where id = p_invoice for update;
  perform require(inv.review_status = 'pending_review', 'This invoice is not awaiting review');
  perform require(p_decision = 'accepted' or coalesce(trim(p_note),'') <> '', 'Give a reason for rejecting');
  update invoices set review_status = p_decision, reviewed_by = auth.uid(), reviewed_at = now(), review_note = p_note where id = p_invoice;
  perform log_activity(inv.request_id, 'invoice', inv.id, 'invoice_' || p_decision::text, null, null, jsonb_build_object('note', p_note));
  perform notify(array(select users_with_roles('gf_admin')), 'invoice_' || p_decision::text,
    'Invoice ' || inv.invoice_number || ' ' || p_decision::text, p_note, inv.request_id, '/invoices?invoice=' || inv.id);
end $$;

create or replace function public.set_invoice_dispute(p_invoice uuid, p_disputed boolean, p_reason text default null) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices%rowtype;
begin
  perform require(public.has_role('pb_admin','pb_finance'), 'Only Probottlers finance users can dispute invoices');
  select * into inv from invoices where id = p_invoice for update;
  perform require(found and not inv.is_void, 'Invoice not found');
  perform require(not p_disputed or coalesce(trim(p_reason),'') <> '', 'Give a reason for the dispute');
  update invoices set is_disputed = p_disputed, dispute_reason = case when p_disputed then p_reason end where id = p_invoice;
  perform log_activity(inv.request_id, 'invoice', inv.id, case when p_disputed then 'invoice_disputed' else 'invoice_dispute_resolved' end,
    null, null, jsonb_build_object('reason', p_reason));
  perform notify(array(select users_with_roles('gf_admin')), 'invoice_dispute',
    'Invoice ' || inv.invoice_number || case when p_disputed then ' disputed' else ' dispute resolved' end, p_reason, inv.request_id,
    '/invoices?invoice=' || inv.id);
end $$;

create or replace function public.void_invoice(p_invoice uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
declare inv invoices%rowtype;
begin
  perform require(public.has_role('gf_admin'), 'Only Giraffe administrators can void invoices');
  select * into inv from invoices where id = p_invoice for update;
  perform require(found and not inv.is_void, 'Invoice not found');
  perform require(invoice_paid(p_invoice) = 0, 'Invoices with payments cannot be voided');
  perform require(coalesce(trim(p_reason),'') <> '', 'Give a reason');
  update invoices set is_void = true, remarks = coalesce(remarks || E'\n', '') || 'VOID: ' || p_reason where id = p_invoice;
  perform log_activity(inv.request_id, 'invoice', inv.id, 'invoice_voided', null, null, jsonb_build_object('reason', p_reason));
end $$;

-- p_allocations: [{"invoice_id": "...", "amount": 100.00}]
create or replace function public.record_payment(
  p_date date, p_amount numeric, p_currency text, p_reference text, p_method text, p_notes text, p_allocations jsonb
) returns uuid language plpgsql security definer set search_path = public as $$
declare pid uuid; e jsonb; inv invoices%rowtype; amt numeric; total numeric := 0; outstanding numeric;
begin
  perform require(public.has_role('pb_admin','pb_finance'), 'Only Probottlers finance users can record payments');
  perform require(p_amount > 0, 'Payment amount must be positive');
  insert into payments (payment_date, amount, currency, reference, method, notes, recorded_by)
  values (p_date, p_amount, p_currency, p_reference, p_method, p_notes, auth.uid()) returning id into pid;

  for e in select * from jsonb_array_elements(coalesce(p_allocations, '[]'::jsonb)) loop
    amt := (e->>'amount')::numeric;
    continue when amt is null or amt = 0;
    select * into inv from invoices where id = (e->>'invoice_id')::uuid for update;
    perform require(found and not inv.is_void, 'Invoice not found');
    perform require(inv.currency = p_currency, format('Invoice %s is in %s — allocate %s payments only to %s invoices', inv.invoice_number, inv.currency, p_currency, p_currency));
    perform require(inv.review_status = 'accepted', format('Invoice %s must be accepted before it can be paid', inv.invoice_number));
    outstanding := inv.amount - invoice_paid(inv.id);
    perform require(amt > 0 and amt <= outstanding, format('Invoice %s has %s outstanding', inv.invoice_number, outstanding));
    insert into payment_allocations (payment_id, invoice_id, amount) values (pid, inv.id, amt);
    total := total + amt;
    perform log_activity(inv.request_id, 'payment', pid, 'payment_recorded', null, null,
      jsonb_build_object('invoice', inv.invoice_number, 'amount', amt, 'currency', p_currency, 'reference', p_reference));
    perform notify(array(select users_with_roles('gf_admin')), 'payment_recorded',
      format('Payment of %s %s recorded against %s', p_currency, to_char(amt, 'FM999,999,999,990.00'), inv.invoice_number),
      p_reference, inv.request_id, '/invoices?invoice=' || inv.id);
  end loop;
  perform require(total <= p_amount, 'Allocations exceed the payment amount');
  perform require(total > 0, 'Allocate the payment to at least one invoice');
  return pid;
end $$;

create or replace function public.void_payment(p_payment uuid, p_reason text) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform require(public.has_role('pb_admin'), 'Only Probottlers administrators can void payments');
  perform require(coalesce(trim(p_reason),'') <> '', 'Give a reason');
  update payments set is_void = true, void_reason = p_reason where id = p_payment and not is_void;
  perform require(found, 'Payment not found or already void');
  perform log_activity(a.request_id, 'payment', p_payment, 'payment_voided', null, null, jsonb_build_object('reason', p_reason))
  from (select distinct i.request_id from payment_allocations pa join invoices i on i.id = pa.invoice_id where pa.payment_id = p_payment) a;
end $$;

-- Payments & allocations are append-only for clients
create or replace function public.block_direct_write() returns trigger language plpgsql as $$
begin
  if public.is_trusted_context() then return case when tg_op = 'DELETE' then old else new end; end if;
  raise exception 'This record can only be changed through PrintFlow actions';
end $$;
create trigger t_payments_block before insert or update or delete on payments for each row execute function block_direct_write();
create trigger t_alloc_block before insert or update or delete on payment_allocations for each row execute function block_direct_write();
create trigger t_deliveries_block before insert or update or delete on deliveries for each row execute function block_direct_write();
create trigger t_delivery_items_block before insert or update or delete on delivery_items for each row execute function block_direct_write();
create trigger t_prod_updates_block before insert or update or delete on production_updates for each row execute function block_direct_write();
create trigger t_qapprovals_block before insert or update or delete on quotation_approvals for each row execute function block_direct_write();
create trigger t_activity_block before insert or update or delete on activity_logs for each row execute function block_direct_write();
create trigger t_invoice_delete_block before delete on invoices for each row execute function block_direct_write();

-- ---------------------------------------------------------------------
-- Attachments: stamp uploader & company
-- ---------------------------------------------------------------------
create or replace function public.before_attachment_insert() returns trigger
language plpgsql set search_path = public as $$
declare ck company_kind;
begin
  if not public.is_trusted_context() then
    new.uploaded_by := auth.uid(); new.company_id := public.auth_company_id();
    perform require(new.company_id is not null, 'Your account is not active');
    if new.kind in ('quotation_pdf','invoice','delivery_note','production_photo') then
      perform require(public.is_gf(), 'Only Giraffe can upload this kind of document');
    end if;
    if new.kind = 'payment_proof' then
      perform require(public.has_role('pb_admin','pb_finance'), 'Only Probottlers finance users can upload proof of payment');
    end if;
  end if;
  select kind into ck from companies where id = new.company_id;
  perform require(new.visibility = 'shared'
    or (new.visibility = 'probottlers_internal' and ck = 'probottlers')
    or (new.visibility = 'giraffe_internal' and ck = 'giraffe'), 'Invalid visibility for your company');
  return new;
end $$;
create trigger t_attachments_before_insert before insert on attachments for each row execute function before_attachment_insert();

-- ---------------------------------------------------------------------
-- Team management
-- ---------------------------------------------------------------------
create or replace function public.role_company(p_role app_role) returns company_kind language sql immutable as $$
  select case when p_role::text like 'pb\_%' then 'probottlers'::company_kind else 'giraffe'::company_kind end
$$;

create or replace function public.before_invitation_insert() returns trigger
language plpgsql set search_path = public as $$
begin
  if not public.is_trusted_context() then
    perform require(public.has_role('pb_admin','gf_admin'), 'Only administrators can invite users');
    perform require(role_company(new.role) = public.auth_company(), 'You can only invite users to your own company');
    new.company_id := public.auth_company_id();
    new.invited_by := auth.uid();
  end if;
  new.email := lower(trim(new.email));
  return new;
end $$;
create trigger t_invitations_before_insert before insert on invitations for each row execute function before_invitation_insert();

create or replace function public.update_member(p_user uuid, p_role app_role, p_active boolean) returns void
language plpgsql security definer set search_path = public as $$
declare target profiles%rowtype;
begin
  perform require(public.has_role('pb_admin','gf_admin'), 'Only administrators can manage users');
  select * into target from profiles where id = p_user for update;
  perform require(found, 'User not found');
  perform require(target.company_id = public.auth_company_id(), 'You can only manage users in your own company');
  perform require(role_company(p_role) = public.auth_company(), 'That role belongs to the other company');
  perform require(p_user <> auth.uid() or (p_active and p_role = target.role), 'You cannot change your own role or deactivate yourself');
  update profiles set role = p_role, is_active = p_active where id = p_user;
  perform log_activity(null, 'user', p_user, 'member_updated', target.role::text, p_role::text,
    jsonb_build_object('active', p_active, 'email', target.email),
    case when public.is_pb() then 'probottlers_internal'::visibility_scope else 'giraffe_internal'::visibility_scope end);
end $$;

-- ---------------------------------------------------------------------
-- Notifications helpers & scheduled alerts
-- ---------------------------------------------------------------------
create or replace function public.mark_notifications_read(p_ids uuid[] default null) returns void
language sql security definer set search_path = public as $$
  update notifications set read_at = now()
  where user_id = auth.uid() and read_at is null and (p_ids is null or id = any(p_ids))
$$;

create or replace function public.mark_request_read(p_request uuid) returns void
language sql security definer set search_path = public as $$
  insert into comment_reads (user_id, request_id, last_read_at) values (auth.uid(), p_request, now())
  on conflict (user_id, request_id) do update set last_read_at = now()
$$;

-- Run daily (Vercel cron → /api/cron/daily, or pg_cron). Idempotent per day.
create or replace function public.run_deadline_alerts() returns int
language plpgsql security definer set search_path = public as $$
declare r record; n int := 0; today date := harare_today();
begin
  for r in
    select id, required_by, request_number, title from printing_requests
    where status not in ('draft','completed','cancelled','delivered') and not is_template and required_by is not null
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

-- ===== migrations/20261130000003_security.sql =====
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

-- ===== migrations/20261130000004_views.sql =====
-- =====================================================================
-- PrintFlow 0004: reporting views (security_invoker => caller's RLS applies)
-- =====================================================================

-- One row per request with progress, money and counters for lists, boards, dashboards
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
     and r.status not in ('draft','completed','cancelled','delivered')) as is_overdue,
  (r.required_by - public.harare_today()) as days_to_deadline,
  dl.last_delivery_date,
  exists (select 1 from favourites f where f.request_id = r.id and f.user_id = auth.uid()) as is_favourite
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
         array_remove(array_agg(distinct c.name), null) as categories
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

-- Invoice status with payments
create or replace view v_invoice_status with (security_invoker = true) as
select i.*, r.request_number, r.title as request_title, r.brand_id, b.name as brand_name,
  q.quote_number, q.approved_total as quotation_approved_total,
  p.paid,
  i.amount - p.paid as outstanding,
  case
    when i.is_void then 'Void'
    when i.is_disputed then 'Disputed'
    when i.review_status = 'rejected' then 'Rejected'
    when p.paid >= i.amount then 'Fully Paid'
    when i.due_date < public.harare_today() then 'Overdue'
    when p.paid > 0 then 'Partially Paid'
    else 'Unpaid' end as payment_status
from invoices i
join printing_requests r on r.id = i.request_id
left join brands b on b.id = r.brand_id
left join quotations q on q.id = i.quotation_id
cross join lateral (
  select coalesce(sum(a.amount), 0) as paid from payment_allocations a join payments pm on pm.id = a.payment_id
  where a.invoice_id = i.id and not pm.is_void) p;

-- Request-level money, from the live approved quotation and its invoices (counted once)
create or replace view v_request_finance with (security_invoker = true) as
select r.id as request_id, q.id as quotation_id, q.currency, q.approved_total, q.quote_number, q.version_no,
  q.decided_at as approved_at,
  coalesce(inv.invoiced, 0) as invoiced, coalesce(inv.paid, 0) as paid,
  coalesce(inv.invoiced, 0) - coalesce(inv.paid, 0) as outstanding,
  greatest(q.approved_total - coalesce(inv.invoiced, 0), 0) as approved_not_invoiced,
  inv.invoice_numbers, inv.po_numbers,
  case
    when coalesce(inv.n, 0) = 0 then 'Not Invoiced'
    when inv.any_disputed then 'Disputed'
    when inv.paid >= inv.invoiced then 'Fully Paid'
    when inv.any_overdue then 'Overdue'
    when inv.paid > 0 then 'Partially Paid'
    else 'Unpaid' end as payment_status
from printing_requests r
join quotations q on q.request_id = r.id and q.status in ('approved','partially_approved')
left join lateral (
  select count(*) as n, sum(v.amount) as invoiced, sum(v.paid) as paid,
         string_agg(v.invoice_number, ', ' order by v.invoice_date) as invoice_numbers,
         string_agg(distinct v.po_number, ', ') as po_numbers,
         bool_or(v.is_disputed) as any_disputed,
         bool_or(v.payment_status = 'Overdue') as any_overdue
  from v_invoice_status v
  where v.request_id = r.id and not v.is_void and v.review_status <> 'rejected'
) inv on true;

-- Consolidated cost sheet: one row per APPROVED quotation line of the live quotation.
-- Additional charges and request-level invoiced/paid amounts are spread across the
-- request's lines pro-rata to approved cost; the last line absorbs rounding, so every
-- column sums exactly to the request totals (no double counting).
create or replace view v_cost_sheet with (security_invoker = true) as
with lines as (
  select l.*, q.request_id, q.currency, q.quote_number, q.version_no,
         (q.charges_subtotal + q.charges_tax_total) as charges_total,
         sum(l.final_cost) over (partition by q.id) as lines_total,
         row_number() over (partition by q.id order by l.line_no desc) as rn_desc
  from quotation_lines l
  join quotations q on q.id = l.quotation_id and q.status in ('approved','partially_approved')
  where l.decision = 'approved'
), charged as (
  select ln.*,
    case when ln.rn_desc = 1
      then ln.charges_total - coalesce(sum(round(ln.charges_total * ln.final_cost / nullif(ln.lines_total, 0), 2))
                 over (partition by ln.quotation_id order by ln.line_no rows between unbounded preceding and 1 preceding), 0)
      else round(ln.charges_total * ln.final_cost / nullif(ln.lines_total, 0), 2) end as charge_share
  from lines ln
), money as (
  select c.*, c.final_cost + coalesce(c.charge_share, 0) as row_approved, f.approved_total, f.invoiced, f.paid,
         f.invoice_numbers, f.po_numbers, f.payment_status
  from charged c join v_request_finance f on f.request_id = c.request_id
), spread as (
  select m.*,
    case when m.rn_desc = 1
      then m.invoiced - coalesce(sum(round(m.invoiced * m.row_approved / nullif(m.approved_total, 0), 2))
             over (partition by m.quotation_id order by m.line_no rows between unbounded preceding and 1 preceding), 0)
      else round(m.invoiced * m.row_approved / nullif(m.approved_total, 0), 2) end as row_invoiced,
    case when m.rn_desc = 1
      then m.paid - coalesce(sum(round(m.paid * m.row_approved / nullif(m.approved_total, 0), 2))
             over (partition by m.quotation_id order by m.line_no rows between unbounded preceding and 1 preceding), 0)
      else round(m.paid * m.row_approved / nullif(m.approved_total, 0), 2) end as row_paid
  from money m
)
select
  s.id as quotation_line_id, s.quotation_id, r.id as request_id, r.request_number, r.requested_at as date_requested,
  r.brand_id, coalesce(ib.name, b.name) as brand_name, r.campaign, r.requested_by, rp.full_name as requester_name,
  i.id as item_id, i.name as item_name, coalesce(i.description, i.name) as item_description,
  c.name as category_name, i.category_id,
  i.quantity_required, least(i.qty_qc_passed, i.quantity_required) as quantity_completed, i.qty_delivered as quantity_delivered,
  i.qty_accepted as quantity_accepted,
  s.unit_cost, s.total_cost, s.discount, s.tax_amount, coalesce(s.charge_share, 0) as additional_charges,
  s.row_approved as total_approved_cost,
  coalesce(s.row_invoiced, 0) as invoiced_amount, coalesce(s.row_paid, 0) as amount_paid,
  coalesce(s.row_invoiced, 0) - coalesce(s.row_paid, 0) as outstanding_balance,
  s.currency, s.quote_number || ' v' || s.version_no as quotation_number,
  s.invoice_numbers as invoice_number, s.po_numbers as po_number, s.payment_status,
  r.status as production_status,
  case when i.qty_accepted + i.qty_closed >= i.quantity_required then 'Delivered'
       when i.qty_delivered > 0 then 'Partially Delivered' else 'Not Delivered' end as delivery_status,
  s.remarks
from spread s
join request_items i on i.id = s.request_item_id
join printing_requests r on r.id = s.request_id
left join brands b on b.id = r.brand_id
left join brands ib on ib.id = i.brand_id
left join print_categories c on c.id = i.category_id
left join profiles rp on rp.id = r.requested_by;

-- Summary cards per currency (never mixes currencies)
create or replace view v_finance_summary with (security_invoker = true) as
with cur as (select code from currencies),
latest as (   -- latest non-draft version per request
  select distinct on (request_id) * from quotations where status <> 'draft' order by request_id, version_no desc
)
select cur.code as currency,
  coalesce((select sum(grand_total) from latest l join printing_requests r on r.id = l.request_id
            where l.currency = cur.code and l.status <> 'superseded' and r.status <> 'cancelled'), 0) as total_quoted,
  coalesce((select sum(approved_total) from v_request_finance f where f.currency = cur.code), 0) as total_approved,
  coalesce((select sum(amount) from v_invoice_status v where v.currency = cur.code and not v.is_void and v.review_status <> 'rejected'), 0) as total_invoiced,
  coalesce((select sum(paid) from v_invoice_status v where v.currency = cur.code and not v.is_void), 0) as total_paid,
  coalesce((select sum(outstanding) from v_invoice_status v where v.currency = cur.code and not v.is_void and v.review_status <> 'rejected'), 0) as outstanding_balance,
  coalesce((select sum(grand_total) from quotations q where q.currency = cur.code and q.status = 'submitted'), 0) as pending_quotation_value,
  coalesce((select sum(approved_not_invoiced) from v_request_finance f where f.currency = cur.code), 0) as approved_not_invoiced,
  coalesce((select sum(approved_total) from v_request_finance f where f.currency = cur.code
            and date_trunc('month', f.approved_at at time zone 'Africa/Harare') = date_trunc('month', now() at time zone 'Africa/Harare')), 0) as this_month_approved
from cur;

-- Monthly approved expenditure by brand & currency (approval month, Harare time)
create or replace view v_monthly_spend with (security_invoker = true) as
select date_trunc('month', f.approved_at at time zone 'Africa/Harare')::date as month,
       f.currency, r.brand_id, b.name as brand_name, b.color as brand_color,
       sum(f.approved_total) as approved, sum(f.invoiced) as invoiced, sum(f.paid) as paid, count(*) as requests
from v_request_finance f
join printing_requests r on r.id = f.request_id
left join brands b on b.id = r.brand_id
group by 1, 2, 3, 4, 5;

-- Brand cards
create or replace view v_brand_stats with (security_invoker = true) as
select b.*,
  (select count(*) from printing_requests r where r.brand_id = b.id and r.status <> 'draft' and not r.is_template) as total_requests,
  (select count(*) from printing_requests r where r.brand_id = b.id
     and r.status not in ('draft','completed','cancelled') and not r.is_template) as active_jobs,
  (select count(*) from printing_requests r where r.brand_id = b.id and r.status = 'completed') as completed_jobs,
  (select coalesce(jsonb_object_agg(currency, total), '{}'::jsonb) from (
     select f.currency, sum(f.approved_total) as total from v_request_finance f
     join printing_requests r on r.id = f.request_id where r.brand_id = b.id group by f.currency) s) as expenditure
from brands b;

grant select on v_request_overview, v_invoice_status, v_request_finance, v_cost_sheet,
  v_finance_summary, v_monthly_spend, v_brand_stats to authenticated;

-- ===== migrations/20261130000005_reference_data.sql =====
-- =====================================================================
-- PrintFlow 0005: reference data required in every environment
-- =====================================================================
insert into companies (kind, name) values
  ('probottlers', 'Probottlers'),
  ('giraffe', 'Giraffe')
on conflict (kind) do nothing;

insert into currencies (code, name, symbol, decimals) values
  ('USD', 'US Dollar', '$', 2),
  ('ZiG', 'Zimbabwe Gold', 'ZiG', 2)
on conflict (code) do nothing;

-- Default VAT rate. Confirm the current statutory rate and edit it under Settings → Currencies & tax.
insert into tax_rates (name, rate, currency, is_default) values
  ('VAT 15.5%', 0.155, null, true),
  ('Zero-rated', 0, null, false);

insert into brands (name, color, sort_order) values
  ('St Clairs', '#0EA5E9', 10),
  ('Juice2Go', '#F97316', 20),
  ('Fizzi', '#EF4444', 30),
  ('Activ8', '#22C55E', 40),
  ('Ballyhouse', '#8B5CF6', 50),
  ('H2GO', '#06B6D4', 60),
  ('Probottlers Corporate / Internal', '#0F172A', 70)
on conflict (name) do nothing;

insert into print_categories (name, sort_order)
select name, ord * 10 from unnest(array[
  'Posters','Flyers','Banners','Pull-Up Banners','Billboards','Stickers','Bottle Labels','Shelf Strips',
  'Wobblers','Shelf Talkers','Table Talkers','Cooler Box Branding','Deep Freezer Branding','Vehicle Branding',
  'T-Shirts','Caps','Branded Merchandise','Gazebos','Flags','Business Cards','Brochures','Packaging','Signage','Other'
]) with ordinality as t(name, ord)
on conflict (name) do nothing;

-- ===== migrations/20261203000006_branding_statuses.sql =====
-- =====================================================================
-- PrintFlow 0006: new statuses for branding jobs.
-- Run this on its own BEFORE 0007 (Postgres must commit new enum values
-- before they can be used).
-- =====================================================================
alter type request_status add value if not exists 'ready_for_branding'   after 'ready_for_production';
alter type request_status add value if not exists 'branding_in_progress' after 'printing_in_progress';
alter type request_status add value if not exists 'branding_completed'   after 'delivered';

-- ===== migrations/20261209000009_inventory_role.sql =====
-- =====================================================================
-- PrintFlow 0009: Inventory Manager role (Probottlers).
-- Run on its own BEFORE 0010 (new enum values must be committed first).
-- =====================================================================
alter type app_role add value if not exists 'pb_inventory' after 'pb_finance';
