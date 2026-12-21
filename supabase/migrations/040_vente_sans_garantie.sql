-- Vente sans garantie : le commercial coche la case et la pièce « contrat de garantie »
-- n'est plus demandée dans le dossier de facturation (les six autres pièces restent exigées).
alter table agency_sales
  add column if not exists no_warranty boolean not null default false;
