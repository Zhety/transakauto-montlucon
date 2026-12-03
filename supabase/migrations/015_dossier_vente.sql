-- Dossier de vente : six pièces typées par vente (à partir de novembre 2026),
-- net vendeur et nom du vendeur sur la vente, statut « doute » pour l'agent.

alter table public.agency_sales
  add column if not exists net_seller_price numeric(10, 2) check (net_seller_price is null or net_seller_price >= 0),
  add column if not exists vendor_name text;

alter table public.agency_sale_documents
  add column if not exists kind text not null default 'autre'
    check (kind in ('bon_reservation', 'attestation_vente', 'infos_vente', 'cession', 'carte_grise', 'garantie', 'autre'));

-- Une seule pièce par type et par vente (les « autres » pièces restent libres).
create unique index if not exists agency_sale_documents_kind_idx
  on public.agency_sale_documents (sale_id, kind) where kind <> 'autre';

alter table public.agency_sale_documents drop constraint if exists agency_sale_documents_check_status_check;
alter table public.agency_sale_documents
  add constraint agency_sale_documents_check_status_check
  check (check_status in ('en_attente', 'en_cours', 'conforme', 'ecart', 'doute', 'illisible', 'erreur'));

-- Modifier le net vendeur ou le vendeur relance aussi la vérification.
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
      where sale_id = new.id and check_status <> 'en_cours';
  end if;
  return new;
end $$;
