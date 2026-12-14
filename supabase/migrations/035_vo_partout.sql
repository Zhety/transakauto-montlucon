-- Numéro VO partout : une vente peut être rattachée au véhicule du site annonces
-- (agency_sales.source_ref), et une plaquette peut être demandée depuis la fiche
-- véhicule de l'espace agence (plaquettes.requested_by_agency, ref posé dès la demande).
alter table public.agency_sales
  add column if not exists source_ref text check (source_ref is null or source_ref ~ '^VO[0-9]{4,12}$');
create index if not exists agency_sales_source_ref_idx on public.agency_sales (source_ref) where source_ref is not null;

alter table public.plaquettes
  add column if not exists requested_by_agency uuid references public.agency_users (id) on delete set null;
create index if not exists plaquettes_ref_idx on public.plaquettes (ref) where ref is not null;
