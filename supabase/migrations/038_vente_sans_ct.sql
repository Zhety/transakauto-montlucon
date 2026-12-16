-- Vente sans contrôle technique : le commercial coche la case et justifie (vente à un
-- professionnel, véhicule de collection…). Avec une justification, la pièce « contrôle
-- technique » compte au vert dans le dossier ; les administrateurs lisent la justification
-- dans les contrôles.
alter table agency_sales
  add column if not exists no_ct boolean not null default false,
  add column if not exists no_ct_reason text;
