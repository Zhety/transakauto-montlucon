-- Demande d'avis d'essai : un mail envoyé pour contrôler le texte et la page,
-- sans vente derrière. La ligne n'est rattachée à aucune vente.

alter table public.review_requests alter column sale_id drop not null;
