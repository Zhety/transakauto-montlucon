-- Mail du vendeur : trace des pièces jointes à la demande d'avis (certificat de
-- cession et carte grise barrée). Liste { id, kind, version } des pièces parties,
-- null quand le mail est parti sans pièce jointe.

alter table public.review_requests add column if not exists documents jsonb;
