-- Rendez-vous d'estimation pris en ligne sur la page d'accueil du site.
-- Un seul rendez-vous confirmé par créneau : l'index unique tranche si deux
-- visiteurs valident le même horaire en même temps.
create table if not exists public.site_appointments (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  starts_at timestamptz not null,
  duration_min integer not null default 30,
  status text not null default 'confirme' check (status in ('confirme', 'annule')),
  first_name text not null,
  last_name text not null,
  phone text not null,
  email text not null,
  vehicle text,
  lead_id uuid references public.leads (id) on delete set null,
  -- Événement créé dans l'agenda Google de l'agence, ou la raison pour laquelle il ne l'a pas été.
  calendar_event_id text,
  calendar_error text,
  source text,
  utm jsonb
);

create unique index if not exists site_appointments_slot on public.site_appointments (starts_at) where status = 'confirme';

-- Aucune règle de lecture : seul le serveur (clé de service) lit et écrit cette table.
alter table public.site_appointments enable row level security;
