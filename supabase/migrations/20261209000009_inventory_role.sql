-- =====================================================================
-- PrintFlow 0009: Inventory Manager role (Probottlers).
-- Run on its own BEFORE 0010 (new enum values must be committed first).
-- =====================================================================
alter type app_role add value if not exists 'pb_inventory' after 'pb_finance';
