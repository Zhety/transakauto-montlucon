-- Identité de l'acheteur sur chaque vente (nom, prénom, adresse).
-- Visible par le commercial de la vente et les admins, comme le reste de la ligne.
alter table public.agency_sales
  add column if not exists buyer_last_name text,
  add column if not exists buyer_first_name text,
  add column if not exists buyer_address text;

-- Une modification de l'acheteur relance la vérification du justificatif.
create or replace function public.agency_sale_documents_recheck()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (new.sold_at, new.vehicle, new.plate, new.road_fees_ttc, new.intermediation_ttc, new.warranty_extension,
      new.buyer_last_name, new.buyer_first_name, new.buyer_address)
     is distinct from
     (old.sold_at, old.vehicle, old.plate, old.road_fees_ttc, old.intermediation_ttc, old.warranty_extension,
      old.buyer_last_name, old.buyer_first_name, old.buyer_address) then
    update public.agency_sale_documents
      set check_status = 'en_attente', check_result = null, check_error = null, checked_at = null,
          reviewed_at = null, reviewed_by = null, review_note = null
      where sale_id = new.id and check_status <> 'en_cours';
  end if;
  return new;
end $$;
