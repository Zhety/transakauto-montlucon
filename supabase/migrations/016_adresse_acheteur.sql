-- Adresse de l'acheteur en trois champs : numéro et rue, code postal, ville.
-- `buyer_address` devient une colonne calculée (affichage, agent).
alter table public.agency_sales
  add column if not exists buyer_street text,
  add column if not exists buyer_postal_code text check (buyer_postal_code is null or buyer_postal_code ~ '^[0-9]{5}$'),
  add column if not exists buyer_city text;

alter table public.agency_sales drop column if exists buyer_address;
alter table public.agency_sales
  add column buyer_address text generated always as (
    nullif(btrim(
      coalesce(nullif(btrim(buyer_street), ''), '')
      || case when nullif(btrim(buyer_street), '') is not null and (buyer_postal_code is not null or nullif(btrim(buyer_city), '') is not null) then ', ' else '' end
      || coalesce(buyer_postal_code, '')
      || case when buyer_postal_code is not null and nullif(btrim(buyer_city), '') is not null then ' ' else '' end
      || coalesce(nullif(btrim(buyer_city), ''), '')
    ), '')
  ) stored;

create or replace function public.agency_sale_documents_recheck()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.sold_at, new.vehicle, new.plate, new.road_fees_ttc, new.intermediation_ttc, new.warranty_extension,
      new.buyer_last_name, new.buyer_first_name, new.buyer_street, new.buyer_postal_code, new.buyer_city,
      new.net_seller_price, new.vendor_name)
     is distinct from
     (old.sold_at, old.vehicle, old.plate, old.road_fees_ttc, old.intermediation_ttc, old.warranty_extension,
      old.buyer_last_name, old.buyer_first_name, old.buyer_street, old.buyer_postal_code, old.buyer_city,
      old.net_seller_price, old.vendor_name) then
    update public.agency_sale_documents
      set check_status = 'en_attente', check_result = null, check_error = null, checked_at = null,
          reviewed_at = null, reviewed_by = null, review_note = null
      where sale_id = new.id and check_status <> 'en_cours';
  end if;
  return new;
end $$;
