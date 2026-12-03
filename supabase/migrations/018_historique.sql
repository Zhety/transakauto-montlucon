-- Ventes importées de l'historique Excel : pas de dossier de pièces exigé, pas de contrôle.
alter table public.agency_sales
  add column if not exists docs_exempt boolean not null default false;

-- Seul un administrateur (ou le serveur) peut exempter une vente de son dossier.
create or replace function public.agency_sales_guard_exempt()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT' and new.docs_exempt) or (tg_op = 'UPDATE' and new.docs_exempt is distinct from old.docs_exempt) then
    if auth.uid() is not null and not public.is_agency_admin() then
      raise exception 'Seul un administrateur peut exempter une vente de son dossier de pièces';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists agency_sales_guard_exempt on public.agency_sales;
create trigger agency_sales_guard_exempt
  before insert or update on public.agency_sales
  for each row execute function public.agency_sales_guard_exempt();
