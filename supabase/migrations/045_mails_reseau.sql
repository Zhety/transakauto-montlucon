-- Demandes du site du réseau reçues par e-mail dans la boîte Gmail de l'agence.
-- Un script installé dans cette boîte (scripts/gmail-leads.gs) les transmet au
-- site par /api/reseau/mails ; chaque mail est gardé ici une seule fois
-- (gmail_id unique) puis transformé en lead du tableau.
--
--   kind    'apercu' : expéditeur + objet seulement, envoyés une fois à
--                      l'installation pour reconnaître les mails du réseau ;
--           'mail'   : le mail complet.
--   status  'recu' (pas encore traité), 'lead' (lead créé, voir lead_id),
--           'ignore' (pas une demande), 'illisible' (format non reconnu).
--
-- Lecture et écriture par la clé de service uniquement.

create table if not exists public.network_mails (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  gmail_id text not null unique,
  received_at timestamptz not null,
  sender text not null,
  subject text not null default '',
  body text,
  kind text not null default 'mail' check (kind in ('apercu', 'mail')),
  status text not null default 'recu' check (status in ('recu', 'lead', 'ignore', 'illisible')),
  lead_id uuid references public.leads (id) on delete set null,
  note text
);

create index if not exists network_mails_status_idx on public.network_mails (status, received_at);

alter table public.network_mails enable row level security;
