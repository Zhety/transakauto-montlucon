-- Modification d'une publication après son envoi : Facebook corrige le texte sur
-- place (ou republie si les photos changent), Instagram ne sait pas modifier une
-- légende : l'ancienne publication est supprimée et une nouvelle est publiée.
alter table public.social_posts
  add column if not exists amended_at timestamptz,
  add column if not exists amendments integer not null default 0;
