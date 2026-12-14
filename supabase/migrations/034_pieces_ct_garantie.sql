-- Dossier de vente : le contrôle technique devient une pièce à part entière (exigée, avec le
-- contrat de garantie, sur toutes les ventes à partir du 14/12/2026).
alter table public.agency_sale_documents drop constraint if exists agency_sale_documents_kind_check;
alter table public.agency_sale_documents
  add constraint agency_sale_documents_kind_check
  check (kind in ('bon_reservation', 'attestation_vente', 'infos_vente', 'cession', 'carte_grise', 'controle_technique', 'garantie', 'autre'));
