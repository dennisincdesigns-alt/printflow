-- PrintFlow UPDATE (for an existing PrintFlow database), step 1 of 2. Run this on its own first.
-- =====================================================================
-- PrintFlow 0006: new statuses for branding jobs.
-- Run this on its own BEFORE 0007 (Postgres must commit new enum values
-- before they can be used).
-- =====================================================================
alter type request_status add value if not exists 'ready_for_branding'   after 'ready_for_production';
alter type request_status add value if not exists 'branding_in_progress' after 'printing_in_progress';
alter type request_status add value if not exists 'branding_completed'   after 'delivered';
