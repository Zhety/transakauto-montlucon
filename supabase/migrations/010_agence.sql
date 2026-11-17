-- Section « Agence » (agence.transakautomontlucon.com) : ventes des commerciaux,
-- commissions, charges de l'agence et seuil de rentabilité.
--
-- Connexion par compte Google (Supabase Auth, fournisseur Google). L'accès ne
-- dépend pas de l'identifiant du compte mais de l'adresse e-mail : la table
-- `agency_users` liste les adresses autorisées et leur rôle. Un admin ajoute un
-- commercial en saisissant son adresse Gmail ; à sa première connexion, la
-- personne est reconnue.
--
-- À exécuter une fois dans Supabase → SQL Editor, après la migration 009.

create type agency_role as enum ('admin', 'commercial');

create table if not exists public.agency_users (
  id uuid primary key default gen_random_uuid(),
  email text not null unique check (email = lower(btrim(email))),
  first_name text not null,
  last_name text,
  role agency_role not null default 'commercial',
  -- Désactivé : la personne ne se connecte plus, ses ventes restent dans les bilans.
  active boolean not null default true,
  created_at timestamptz not null default now()
);

-- Une vente, saisie par le commercial. Montants en euros ; les montants
-- facturés au client sont TTC, les coûts sont HT.
create table if not exists public.agency_sales (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.agency_users (id) on delete restrict,
  sold_at date not null default current_date,

  vehicle text not null check (length(btrim(vehicle)) > 0),
  plate text,

  -- Facturé au client (TTC)
  road_fees_ttc numeric(10, 2) not null default 0 check (road_fees_ttc >= 0),
  intermediation_ttc numeric(10, 2) not null default 0 check (intermediation_ttc >= 0),
  warranty_extension numeric(10, 2) not null default 0 check (warranty_extension >= 0),

  -- Coûts (HT)
  warranty_cost numeric(10, 2) not null default 0 check (warranty_cost >= 0),
  cleaning_cost numeric(10, 2) not null default 0 check (cleaning_cost >= 0),
  cash_sentinel_cost numeric(10, 2) not null default 36 check (cash_sentinel_cost >= 0),

  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists agency_sales_seller_sold_at_idx on public.agency_sales (seller_id, sold_at desc);
create index if not exists agency_sales_sold_at_idx on public.agency_sales (sold_at desc);

-- Charges de l'agence (HT). Une charge récurrente (loyer, Leboncoin…) s'applique
-- à tous les mois à partir de `month`, jusqu'à `end_month` inclus si renseigné.
-- Une charge ponctuelle ne compte que pour `month`.
create table if not exists public.agency_costs (
  id uuid primary key default gen_random_uuid(),
  label text not null check (length(btrim(label)) > 0),
  amount_ht numeric(10, 2) not null check (amount_ht >= 0),
  recurring boolean not null default true,
  -- Toujours le premier jour du mois.
  month date not null check (extract(day from month) = 1),
  end_month date check (end_month is null or (extract(day from end_month) = 1 and end_month >= month)),
  created_at timestamptz not null default now()
);

create index if not exists agency_costs_month_idx on public.agency_costs (month);

alter table public.agency_users enable row level security;
alter table public.agency_sales enable row level security;
alter table public.agency_costs enable row level security;

-- Qui est connecté ? L'adresse du jeton, en minuscules. `security definer`
-- pour lire `agency_users` sans boucler sur ses propres règles (42P17).
create or replace function public.agency_user_id()
returns uuid
language sql
security definer
set search_path = public
stable
as $$
  select id from public.agency_users
  where email = lower(auth.email()) and active
$$;

create or replace function public.agency_role()
returns agency_role
language sql
security definer
set search_path = public
stable
as $$
  select role from public.agency_users
  where email = lower(auth.email()) and active
$$;

create or replace function public.is_agency_admin()
returns boolean
language sql
security definer
set search_path = public
stable
as $$ select coalesce(public.agency_role() = 'admin', false) $$;

revoke execute on function public.agency_user_id() from anon;
revoke execute on function public.agency_role() from anon;
revoke execute on function public.is_agency_admin() from anon;

-- Équipe : tout le monde la voit (pour afficher les noms), seuls les admins la modifient.
create policy "équipe visible par l'agence"
  on public.agency_users for select
  to authenticated
  using (public.agency_role() is not null);

create policy "admins ajoutent à l'équipe"
  on public.agency_users for insert
  to authenticated
  with check (public.is_agency_admin());

create policy "admins modifient l'équipe"
  on public.agency_users for update
  to authenticated
  using (public.is_agency_admin())
  with check (public.is_agency_admin());

create policy "admins retirent de l'équipe"
  on public.agency_users for delete
  to authenticated
  using (public.is_agency_admin());

-- Ventes : un commercial ne voit et ne touche que les siennes, un admin tout.
create policy "ventes : les siennes ou admin"
  on public.agency_sales for select
  to authenticated
  using (seller_id = public.agency_user_id() or public.is_agency_admin());

create policy "ventes : saisie"
  on public.agency_sales for insert
  to authenticated
  with check (seller_id = public.agency_user_id() or public.is_agency_admin());

create policy "ventes : modification"
  on public.agency_sales for update
  to authenticated
  using (seller_id = public.agency_user_id() or public.is_agency_admin())
  with check (seller_id = public.agency_user_id() or public.is_agency_admin());

create policy "ventes : suppression"
  on public.agency_sales for delete
  to authenticated
  using (seller_id = public.agency_user_id() or public.is_agency_admin());

-- Charges : réservées aux admins.
create policy "charges : admins"
  on public.agency_costs for all
  to authenticated
  using (public.is_agency_admin())
  with check (public.is_agency_admin());

-- `updated_at` suit les modifications.
create or replace function public.agency_sales_touch()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end $$;

drop trigger if exists agency_sales_touch on public.agency_sales;
create trigger agency_sales_touch
  before update on public.agency_sales
  for each row execute function public.agency_sales_touch();

-- Les deux administrateurs. Rejouable.
insert into public.agency_users (email, first_name, last_name, role)
values
  ('francois.gayon1@gmail.com', 'François', 'Gayon', 'admin'),
  ('malochet.theo@gmail.com', 'Théo', 'Malochet', 'admin')
on conflict (email) do update set role = 'admin', active = true;
