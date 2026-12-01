-- Justificatifs des ventes et vérification par l'agent « factures » du Mac.
--
-- Le commercial dépose un PDF (facture, bon de commande…) avec sa vente. Le
-- fichier part dans le bucket privé `agency-docs` (chemin ventes/<vente>/<doc>.pdf),
-- déposé et servi par le serveur (/api/agence/documents, clé de service, liens
-- signés). Le service tournant sur le Mac (dossier agent_tsk_facture) réclame
-- les documents « en_attente », fait lire le PDF par Claude Code, compare avec
-- la vente saisie et renvoie son verdict. Les écarts remontent dans la page
-- Alertes des administrateurs, qui font le contrôle visuel et marquent
-- « vérifié ».
--
-- À exécuter une fois dans Supabase → SQL Editor, après la migration 012.

create table if not exists public.agency_sale_documents (
  id            uuid primary key default gen_random_uuid(),
  sale_id       uuid not null references public.agency_sales (id) on delete cascade,
  uploaded_by   uuid references public.agency_users (id) on delete set null,
  filename      text not null,
  storage_path  text not null unique,
  size_bytes    integer not null check (size_bytes > 0),
  created_at    timestamptz not null default now(),

  -- Vérification automatique
  check_status  text not null default 'en_attente'
                check (check_status in ('en_attente', 'en_cours', 'conforme', 'ecart', 'illisible', 'erreur')),
  -- Sortie de l'agent : { summary, documentType, checks: [{ field, label, entered, found, status }], ... }
  check_result  jsonb,
  check_error   text,
  checked_at    timestamptz,
  -- Empreinte de la vente au moment du contrôle : si elle change, on recontrôle.
  checked_sale  jsonb,

  -- Contrôle visuel de l'administrateur
  reviewed_at   timestamptz,
  reviewed_by   uuid references public.agency_users (id) on delete set null,
  review_note   text
);

create index if not exists agency_sale_documents_sale_idx on public.agency_sale_documents (sale_id);
create index if not exists agency_sale_documents_check_idx on public.agency_sale_documents (check_status, created_at);

alter table public.agency_sale_documents enable row level security;

-- Lecture : le commercial voit les pièces de ses ventes, l'admin tout.
create policy "pièces : les siennes ou admin"
  on public.agency_sale_documents for select
  to authenticated
  using (
    public.is_agency_admin()
    or exists (select 1 from public.agency_sales s where s.id = sale_id and s.seller_id = public.agency_user_id())
  );

-- Les admins marquent « vérifié » ; dépôt et suppression passent par le serveur.
create policy "pièces : contrôle admin"
  on public.agency_sale_documents for update
  to authenticated
  using (public.is_agency_admin())
  with check (public.is_agency_admin());

-- Une vente modifiée après contrôle repasse en vérification.
create or replace function public.agency_sale_documents_recheck()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.sold_at, new.vehicle, new.plate, new.road_fees_ttc, new.intermediation_ttc, new.warranty_extension)
     is distinct from
     (old.sold_at, old.vehicle, old.plate, old.road_fees_ttc, old.intermediation_ttc, old.warranty_extension) then
    update public.agency_sale_documents
      set check_status = 'en_attente', check_result = null, check_error = null, checked_at = null,
          reviewed_at = null, reviewed_by = null, review_note = null
      where sale_id = new.id and check_status <> 'en_cours';
  end if;
  return new;
end $$;

drop trigger if exists agency_sale_documents_recheck on public.agency_sales;
create trigger agency_sale_documents_recheck
  after update on public.agency_sales
  for each row execute function public.agency_sale_documents_recheck();

-- Bucket privé des justificatifs.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('agency-docs', 'agency-docs', false, 20971520, array['application/pdf'])
on conflict (id) do nothing;
