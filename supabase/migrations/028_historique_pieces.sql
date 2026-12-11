-- Historique des dépôts : une pièce remplacée (ou retirée) n'est plus
-- supprimée, elle reste en base et dans le stockage avec `replaced_at`.
-- Chaque nouveau dépôt du même type sur la même vente porte un numéro de
-- version ; à partir de la version 2, la pièce passe « à contrôler » dans la
-- page Contrôles jusqu'à ce qu'un administrateur la marque contrôlée.

alter table public.agency_sale_documents
  add column if not exists version      integer not null default 1 check (version >= 1),
  add column if not exists replaced_at  timestamptz,
  add column if not exists replaced_by  uuid references public.agency_sale_documents (id) on delete set null;

-- Une seule pièce *courante* par type et par vente.
drop index if exists public.agency_sale_documents_kind_idx;
create unique index if not exists agency_sale_documents_kind_idx
  on public.agency_sale_documents (sale_id, kind) where kind <> 'autre' and replaced_at is null;

create index if not exists agency_sale_documents_history_idx
  on public.agency_sale_documents (sale_id, kind, version desc);

-- Une vente modifiée ne relance que les pièces courantes.
create or replace function public.agency_sale_documents_recheck()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.sold_at, new.vehicle, new.plate, new.road_fees_ttc, new.intermediation_ttc, new.warranty_extension,
      new.buyer_last_name, new.buyer_first_name, new.buyer_address, new.net_seller_price, new.vendor_name)
     is distinct from
     (old.sold_at, old.vehicle, old.plate, old.road_fees_ttc, old.intermediation_ttc, old.warranty_extension,
      old.buyer_last_name, old.buyer_first_name, old.buyer_address, old.net_seller_price, old.vendor_name) then
    update public.agency_sale_documents
      set check_status = 'en_attente', check_result = null, check_error = null, checked_at = null,
          reviewed_at = null, reviewed_by = null, review_note = null
      where sale_id = new.id and check_status <> 'en_cours' and replaced_at is null;
  end if;
  return new;
end $$;
