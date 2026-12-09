-- Avis Google du vendeur et de l'acheteur, saisis sur la vente (souvent
-- quelques jours après) : nombre d'étoiles et commentaire recopié. Objectif
-- commercial : 50 % des avis possibles (deux par vente).
alter table public.agency_sales
  add column if not exists vendor_review_stars smallint check (vendor_review_stars between 1 and 5),
  add column if not exists vendor_review_text text,
  add column if not exists vendor_review_at timestamptz,
  add column if not exists buyer_review_stars smallint check (buyer_review_stars between 1 and 5),
  add column if not exists buyer_review_text text,
  add column if not exists buyer_review_at timestamptz;
