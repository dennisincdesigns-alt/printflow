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
