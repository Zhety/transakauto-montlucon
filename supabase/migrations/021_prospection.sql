-- Prospection : rendez-vous pris par le call center pour les commerciaux.
-- Chaque RDV est facturé ; le commercial en supporte 40 % (déduit de sa
-- facture), l'agence 60 % (charge du mois). Le prix unitaire HT est un réglage.

create table if not exists public.agency_appointments (
  id uuid primary key default gen_random_uuid(),
  seller_id uuid not null references public.agency_users (id) on delete cascade,
  scheduled_at timestamptz not null,
  prospect_name text not null check (length(btrim(prospect_name)) > 0),
  phone text,
  vehicle text,
  -- null = pas encore renseigné, true = venu, false = pas venu.
  came boolean,
  comment text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists agency_appointments_seller_date on public.agency_appointments (seller_id, scheduled_at desc);

alter table public.agency_appointments enable row level security;

create policy "rdv : les siens ou admin"
  on public.agency_appointments for select
  to authenticated
  using (seller_id = public.agency_user_id() or public.is_agency_admin());

create policy "rdv : saisie"
  on public.agency_appointments for insert
  to authenticated
  with check (seller_id = public.agency_user_id() or public.is_agency_admin());

create policy "rdv : modification"
  on public.agency_appointments for update
  to authenticated
  using (seller_id = public.agency_user_id() or public.is_agency_admin())
  with check (seller_id = public.agency_user_id() or public.is_agency_admin());

create policy "rdv : suppression"
  on public.agency_appointments for delete
  to authenticated
  using (seller_id = public.agency_user_id() or public.is_agency_admin());

drop trigger if exists agency_appointments_touch on public.agency_appointments;
create trigger agency_appointments_touch
  before update on public.agency_appointments
  for each row execute function public.agency_sales_touch();

-- Réglages de l'agence (clé / valeur), lisibles par l'équipe, modifiés par les admins.
create table if not exists public.agency_settings (
  key text primary key,
  value text not null,
  updated_at timestamptz not null default now()
);

alter table public.agency_settings enable row level security;

create policy "réglages : lecture par l'équipe"
  on public.agency_settings for select
  to authenticated
  using (public.agency_user_id() is not null);

create policy "réglages : admins"
  on public.agency_settings for all
  to authenticated
  using (public.is_agency_admin())
  with check (public.is_agency_admin());

insert into public.agency_settings (key, value) values ('call_center_rdv_price_ht', '0') on conflict (key) do nothing;
