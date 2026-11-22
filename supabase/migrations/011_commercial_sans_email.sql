-- Commercial sans adresse e-mail.
--
-- Un commercial peut être déclaré sans adresse Gmail : il ne se connecte pas,
-- un administrateur saisit ses ventes à sa place (le formulaire de vente des
-- admins propose tous les membres). Si une adresse lui est ajoutée plus tard,
-- il accède à son espace. L'unicité reste garantie entre les adresses
-- renseignées (plusieurs NULL sont admis par une contrainte unique).
--
-- À exécuter une fois dans Supabase → SQL Editor, après la migration 010.

alter table public.agency_users alter column email drop not null;
