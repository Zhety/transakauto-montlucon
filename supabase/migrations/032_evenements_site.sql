-- Mesure anonyme du comportement des visiteurs sur annonces.* : fiche ouverte,
-- photos parcourues, clic téléphone, clic e-mail, passage vers le site
-- principal, temps passé. Aucun cookie, aucun identifiant de personne, pas
-- d'adresse IP : seulement le type d'action, le véhicule, la provenance et
-- l'appareil. Un identifiant aléatoire par page ouverte (view_id, jamais
-- stocké côté navigateur) relie les actions d'une même consultation.

create table if not exists public.site_events (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  kind text not null check (kind in ('fiche', 'photos', 'tel', 'mail', 'site', 'duree')),
  view_id text not null,                                -- aléatoire par page ouverte
  listing_id uuid references public.listings(id) on delete set null,
  source_ref text,                                      -- référence réseau du véhicule (VO…)
  source text not null default 'direct'                 -- pub_meta, pub_google, facebook, instagram, google, site, direct, autre
    check (source in ('pub_meta', 'pub_google', 'facebook', 'instagram', 'google', 'site', 'direct', 'autre')),
  campaign text,                                        -- utm_campaign éventuel
  device text not null default 'ordinateur' check (device in ('mobile', 'ordinateur')),
  seconds integer                                       -- pour kind = 'duree'
);

create index if not exists site_events_created_idx on public.site_events (created_at desc);
create index if not exists site_events_listing_idx on public.site_events (listing_id, created_at desc);
create index if not exists site_events_view_idx on public.site_events (view_id);

alter table public.site_events enable row level security;
-- Pas de politique : lecture et écriture réservées au serveur (clé de service).
