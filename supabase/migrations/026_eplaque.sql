-- Carte grise faite via Eplaque : numéro de dossier pour le suivi, et date de
-- clôture (carte grise reçue). Statistiques de dossiers par commercial.
alter table public.agency_sales
  add column if not exists eplaque boolean not null default false,
  add column if not exists eplaque_ref text,
  add column if not exists eplaque_done_at timestamptz;
