-- Contacts reçus par e-mail depuis les sites d'annonces (Leboncoin) : l'agent
-- « mailtsk » du Mac de l'agence lit chaque mail, fait produire la plaquette du
-- véhicule si elle n'existe pas, puis dépose ici le mail de réponse. Le script
-- installé dans la boîte Gmail de l'agence l'envoie, plaquette jointe, depuis
-- l'adresse de l'agence.

-- Mails confiés à l'agent (au lieu de devenir des leads), et adresse de réponse du mail reçu.
alter table public.network_mails add column if not exists reply_to text;
alter table public.network_mails drop constraint if exists network_mails_status_check;
alter table public.network_mails add constraint network_mails_status_check check (status in ('recu', 'lead', 'ignore', 'illisible', 'agent'));

-- Plaquette demandée par l'agent (et non par une personne) : elle ne compte pour aucun commercial.
alter table public.plaquettes add column if not exists origin text;

create table if not exists public.prospect_mails (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  mail_id bigint not null unique references public.network_mails (id) on delete cascade,
  source text not null default 'leboncoin',
  received_at timestamptz not null,
  -- Ce que l'agent a lu dans le mail.
  kind text,
  prospect_email text,
  prospect_name text,
  vo_ref text,
  -- nouveau → plaquette (en préparation) → a_envoyer → envoye ; ignore (déjà servi, mail sans demande),
  -- ancien (reçu avant la mise en service), erreur (numéro VO ou adresse introuvable, plaquette impossible).
  status text not null check (status in ('nouveau', 'plaquette', 'a_envoyer', 'envoye', 'ignore', 'ancien', 'erreur')),
  note text,
  plaquette_id uuid references public.plaquettes (id) on delete set null,
  -- Mail de réponse : destinataire réel (adresse d'essai tant que l'envoi aux clients n'est pas ouvert).
  recipient text,
  trial boolean not null default false,
  subject text,
  body_text text,
  body_html text,
  queued_at timestamptz,
  sent_at timestamptz,
  send_error text
);

create index if not exists prospect_mails_status_idx on public.prospect_mails (status, received_at);
create index if not exists prospect_mails_vo_idx on public.prospect_mails (vo_ref);

-- Lecture et écriture par les routes du site uniquement (clé de service).
alter table public.prospect_mails enable row level security;
