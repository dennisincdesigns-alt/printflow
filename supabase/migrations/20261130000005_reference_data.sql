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
