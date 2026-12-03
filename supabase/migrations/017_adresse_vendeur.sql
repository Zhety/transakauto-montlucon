-- Adresse du vendeur (propriétaire du véhicule) : numéro et rue, code postal, ville.
alter table public.agency_sales
  add column if not exists vendor_street text,
  add column if not exists vendor_postal_code text check (vendor_postal_code is null or vendor_postal_code ~ '^[0-9]{5}$'),
  add column if not exists vendor_city text;

alter table public.agency_sales drop column if exists vendor_address;
alter table public.agency_sales
  add column vendor_address text generated always as (
    nullif(btrim(
      coalesce(nullif(btrim(vendor_street), ''), '')
      || case when nullif(btrim(vendor_street), '') is not null and (vendor_postal_code is not null or nullif(btrim(vendor_city), '') is not null) then ', ' else '' end
      || coalesce(vendor_postal_code, '')
      || case when vendor_postal_code is not null and nullif(btrim(vendor_city), '') is not null then ' ' else '' end
      || coalesce(nullif(btrim(vendor_city), ''), '')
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
      new.net_seller_price, new.vendor_name, new.vendor_street, new.vendor_postal_code, new.vendor_city)
     is distinct from
     (old.sold_at, old.vehicle, old.plate, old.road_fees_ttc, old.intermediation_ttc, old.warranty_extension,
      old.buyer_last_name, old.buyer_first_name, old.buyer_street, old.buyer_postal_code, old.buyer_city,
      old.net_seller_price, old.vendor_name, old.vendor_street, old.vendor_postal_code, old.vendor_city) then
    update public.agency_sale_documents
      set check_status = 'en_attente', check_result = null, check_error = null, checked_at = null,
          reviewed_at = null, reviewed_by = null, review_note = null
      where sale_id = new.id and check_status <> 'en_cours';
  end if;
  return new;
end $$;
