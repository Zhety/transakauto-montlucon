-- Annonces de l'agence (annonces.transakautomontlucon.com), recopiées depuis
-- la page agence du site du réseau par l'agent « annonces » du Mac.
-- Les photos restent hébergées chez le réseau (URL mytransak).

create table if not exists public.listings (
  id uuid primary key default gen_random_uuid(),
  source_ref text not null unique,              -- VO38748345
  source_url text not null,
  slug text not null unique,                    -- jeep-compass-2-4i-170ch-vo38748345
  title text not null,
  brand text,
  model text,
  price integer,                                -- prix du véhicule hors carte grise (€)
  fees integer,                                 -- frais d'intermédiation à la charge de l'acheteur (€)
  total_price integer,                          -- prix total en cas d'acquisition (€)
  mileage integer,
  year smallint,
  first_registration date,
  energy text,
  transmission text,
  color text,
  fiscal_power smallint,
  din_power smallint,
  doors smallint,
  seats smallint,
  description text,
  equipment text[] not null default '{}',
  photos text[] not null default '{}',
  region text,
  status text not null default 'active' check (status in ('active', 'removed')),
  raw jsonb,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  removed_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists listings_status_idx on public.listings (status, last_seen_at desc);
create index if not exists listings_brand_idx on public.listings (brand);

create or replace function public.listings_touch()
returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists listings_touch on public.listings;
create trigger listings_touch before update on public.listings
  for each row execute function public.listings_touch();

alter table public.listings enable row level security;

-- Lecture publique des annonces en ligne (le site les sert côté serveur,
-- mais rien de confidentiel n'y figure).
drop policy if exists listings_public_read on public.listings;
create policy listings_public_read on public.listings
  for select using (status = 'active');
