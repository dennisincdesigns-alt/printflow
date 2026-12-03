-- PrintFlow UPDATE step 3 of 3: Billboards and Signage become branding jobs. Run after steps 1 and 2. Safe to run again.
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
