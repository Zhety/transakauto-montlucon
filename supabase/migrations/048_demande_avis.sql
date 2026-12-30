-- Demande d'avis par e-mail. Le commercial envoie au vendeur ou à l'acheteur un
-- mail avec un lien vers une page du site (/avis/<id>) : cinq étoiles. À 5, la
-- personne est conduite sur la fiche Google de l'agence pour publier son avis ;
-- de 1 à 4, elle écrit un commentaire qui reste dans l'espace agence.
--
-- Le lien de la fiche Google est le réglage `avis_google_lien` de
-- `agency_settings` ; tant qu'il n'est pas renseigné, aucune demande ne part.

alter table public.agency_sales
  add column if not exists vendor_email text,
  add column if not exists buyer_email text,
  -- Dernière demande envoyée, et dernière note donnée sur la page du site (1 à 5).
  add column if not exists vendor_review_asked_at timestamptz,
  add column if not exists buyer_review_asked_at timestamptz,
  add column if not exists vendor_feedback_stars smallint check (vendor_feedback_stars between 1 and 5),
  add column if not exists buyer_feedback_stars smallint check (buyer_feedback_stars between 1 and 5);

-- Une ligne par mail envoyé ; son identifiant est le jeton du lien.
create table if not exists public.review_requests (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  sale_id uuid not null references public.agency_sales (id) on delete cascade,
  party text not null check (party in ('vendor', 'buyer')),
  email text not null,
  sent_by uuid references public.agency_users (id) on delete set null,
  -- Note donnée sur la page, date du clic, passage vers Google (5 étoiles).
  stars smallint check (stars between 1 and 5),
  rated_at timestamptz,
  google_at timestamptz,
  -- Commentaire laissé de 1 à 4 étoiles : il reste ici, rien n'est publié.
  comment text,
  comment_at timestamptz
);

create index if not exists review_requests_sale_idx on public.review_requests (sale_id, created_at desc);

alter table public.review_requests enable row level security;

-- Lecture comme la vente : les siennes, ou toute l'équipe pour un administrateur ou un référent.
-- Écriture par le serveur uniquement (clé de service).
drop policy if exists "demandes d'avis : celles de ses ventes" on public.review_requests;
create policy "demandes d'avis : celles de ses ventes"
  on public.review_requests for select
  to authenticated
  using (
    public.agency_sees_team()
    or exists (
      select 1 from public.agency_sales s
      where s.id = sale_id and (s.seller_id = public.agency_user_id() or s.split_with = public.agency_user_id())
    )
  );
