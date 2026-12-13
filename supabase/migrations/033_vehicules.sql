-- Onglet « Véhicules » de l'espace agence : le stock avec son historique
-- d'entretien lu sur le mandat mytransak, le suivi des prix et les
-- publications « baisse de prix ».

-- 1. Prix : dernier changement à la baisse (badge) et journal complet.
alter table public.listings
  add column if not exists price_previous   integer,       -- prix avant la dernière baisse
  add column if not exists price_changed_at timestamptz;   -- date de cette baisse

create table if not exists public.listing_price_changes (
  id         bigserial primary key,
  listing_id uuid not null references public.listings(id) on delete cascade,
  old_price  integer,
  new_price  integer,
  changed_at timestamptz not null default now()
);
create index if not exists listing_price_changes_listing_idx on public.listing_price_changes (listing_id, changed_at desc);
alter table public.listing_price_changes enable row level security;

-- 2. Historique d'entretien : les pièces déposées sur le mandat mytransak
--    (contrôle technique, factures d'entretien) lues par l'agent du Mac et
--    résumées sans aucune coordonnée du client.
create table if not exists public.listing_histories (
  listing_id          uuid primary key references public.listings(id) on delete cascade,
  source_ref          text not null,                     -- VO…
  mandate_id          text,                              -- identifiant du mandat mytransak
  mandate_url         text,
  status              text not null default 'a_lire'
    check (status in ('a_lire', 'en_cours', 'prete', 'sans_piece', 'erreur')),
  documents           jsonb not null default '[]',       -- [{ id, kind, label, filename, sentOn }]
  documents_signature text,                              -- empreinte des pièces lues : relecture si elle change
  history             jsonb,                             -- { inspection, maintenance } (format de la plaquette)
  summary_text        text,                              -- texte prêt à copier pour un acheteur
  requested_at        timestamptz not null default now(),
  started_at          timestamptz,
  read_at             timestamptz,                       -- dernière lecture complète
  checked_at          timestamptz,                       -- dernière vérification des pièces
  error               text,
  agent               text,
  updated_at          timestamptz not null default now()
);
create index if not exists listing_histories_status_idx on public.listing_histories (status, requested_at);
alter table public.listing_histories enable row level security;

create or replace function public.listing_histories_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists listing_histories_touch on public.listing_histories;
create trigger listing_histories_touch before update on public.listing_histories
  for each row execute function public.listing_histories_touch();

-- Tout le stock en ligne est à lire une première fois.
insert into public.listing_histories (listing_id, source_ref)
  select id, source_ref from public.listings where status = 'active'
  on conflict (listing_id) do nothing;

-- 3. Publications : nouveauté ou baisse de prix. Une seule proposition
--    « nouveauté » par annonce, autant de baisses de prix que nécessaire.
alter table public.social_posts
  add column if not exists kind           text not null default 'nouveaute' check (kind in ('nouveaute', 'baisse_prix')),
  add column if not exists previous_price integer,
  add column if not exists new_price      integer;
drop index if exists public.social_posts_listing_idx;
create unique index if not exists social_posts_nouveaute_idx on public.social_posts (listing_id) where kind = 'nouveaute';
create index if not exists social_posts_listing_kind_idx on public.social_posts (listing_id, kind, created_at desc);
