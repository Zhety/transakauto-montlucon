-- Connexion par identifiant « prenom.nom » et mot de passe.
--
-- Un commercial se connecte avec un identifiant (prenom.nom) et un mot de passe
-- choisis par un administrateur depuis la page Équipe. Techniquement, Supabase
-- Auth n'accepte qu'un e-mail : le compte auth est créé avec l'adresse
-- technique `prenom.nom@agence.transakautomontlucon.com`, que l'on retrouve dans
-- `agency_users.email` pour que les règles RLS (`auth.email()`) restent les
-- mêmes. `username` garde l'identifiant tel qu'il est saisi à la connexion et
-- `auth_id` le compte auth à supprimer quand le membre est retiré.
-- La connexion Google reste possible (les admins l'utilisent).
--
-- À exécuter une fois dans Supabase → SQL Editor, après la migration 011.

alter table public.agency_users
  add column if not exists username text unique
    check (username = lower(username) and username ~ '^[a-z0-9][a-z0-9._-]{1,62}$'),
  add column if not exists auth_id uuid unique;
