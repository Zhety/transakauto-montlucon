-- Précision donnée par un admin à l'agent de contrôle quand il lit mal une
-- pièce (« le total du bon inclut la garantie », « la date est en haut à
-- droite »…). Conservée sur la pièce : reprise à chaque nouvelle vérification,
-- y compris après une modification de la vente (le trigger ne la vide pas).
alter table public.agency_sale_documents add column if not exists check_hint text;
