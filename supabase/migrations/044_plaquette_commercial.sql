-- Commercial du mandat (le « Votre conseiller » imprimé sur la plaquette), posé
-- par le programme local au dépôt du PDF. Sert à compter la plaquette pour ce
-- commercial quand elle a été demandée depuis un compte qui n'est celui de
-- personne dans l'espace agence (compte partagé du tableau des leads).

alter table public.plaquettes add column if not exists commercial text;
