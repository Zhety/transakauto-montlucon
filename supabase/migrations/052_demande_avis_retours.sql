-- Demande d'avis : mails revenus « non remis » (adresse introuvable, boîte
-- pleine…). La route /api/agence/avis/retours lit les avis de non-remise dans la
-- boîte d'envoi et marque la demande ; la vente retient le retour de sa dernière
-- demande (enveloppe rouge dans la colonne « Avis »), jusqu'à un envoi à une
-- autre adresse.

alter table public.review_requests
  add column if not exists bounced_at timestamptz,
  add column if not exists bounce_reason text;

alter table public.agency_sales
  add column if not exists vendor_review_bounced_at timestamptz,
  add column if not exists buyer_review_bounced_at timestamptz;
