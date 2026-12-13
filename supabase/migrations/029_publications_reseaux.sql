-- Publications des annonces sur la page Facebook et le compte Instagram de
-- l'agence. Chaque nouvelle annonce du site annonces.* donne une proposition
-- (texte + 5 photos) qu'un administrateur valide dans l'espace agence avant
-- l'envoi : rien ne part sans ce contrôle.

create table if not exists public.social_posts (
  id uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings(id) on delete cascade,
  status text not null default 'a_valider' check (status in ('a_valider', 'publie', 'ignore', 'erreur')),
  text text not null,
  photos text[] not null default '{}',             -- 5 photos retenues (URL réseau)
  channels text[] not null default '{facebook,instagram}',
  seed integer not null default 0,                  -- variante de texte proposée
  created_at timestamptz not null default now(),
  decided_at timestamptz,
  decided_by text,                                  -- nom de l'administrateur
  published_at timestamptz,
  facebook_post_id text,
  facebook_url text,
  instagram_media_id text,
  instagram_url text,
  error text
);

create unique index if not exists social_posts_listing_idx on public.social_posts (listing_id);
create index if not exists social_posts_status_idx on public.social_posts (status, created_at desc);

alter table public.social_posts enable row level security;
-- Aucune politique : lecture et écriture uniquement par le serveur (clé de service).
