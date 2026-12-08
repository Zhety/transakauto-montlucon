-- Vente en brouillon : le commercial commence la saisie sur son ordinateur,
-- prend les pièces en photo depuis son téléphone, puis valide. Un brouillon ne
-- compte dans aucun chiffre et ses pièces ne sont vérifiées qu'à la validation.
alter table public.agency_sales add column if not exists draft boolean not null default false;

create or replace function public.agency_sale_documents_recheck()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.sold_at, new.vehicle, new.plate, new.road_fees_ttc, new.intermediation_ttc, new.warranty_extension,
      new.buyer_last_name, new.buyer_first_name, new.buyer_street, new.buyer_postal_code, new.buyer_city,
      new.net_seller_price, new.vendor_name, new.vendor_street, new.vendor_postal_code, new.vendor_city, new.draft)
     is distinct from
     (old.sold_at, old.vehicle, old.plate, old.road_fees_ttc, old.intermediation_ttc, old.warranty_extension,
      old.buyer_last_name, old.buyer_first_name, old.buyer_street, old.buyer_postal_code, old.buyer_city,
      old.net_seller_price, old.vendor_name, old.vendor_street, old.vendor_postal_code, old.vendor_city, old.draft) then
    update public.agency_sale_documents
      set check_status = 'en_attente', check_result = null, check_error = null, checked_at = null,
          reviewed_at = null, reviewed_by = null, review_note = null
      where sale_id = new.id and check_status <> 'en_cours';
  end if;
  return new;
end $$;
