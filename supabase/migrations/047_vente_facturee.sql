-- Vente « facturée / terminée » : état posé par un administrateur une fois la
-- vente facturée et le dossier clos. Date et auteur gardés ; aucun effet sur
-- les chiffres. Visible et modifiable dans le tableau des ventes en mode
-- administrateur seulement.

alter table public.agency_sales
  add column if not exists invoiced_at timestamptz,
  add column if not exists invoiced_by uuid references public.agency_users (id) on delete set null;

-- Seul un administrateur (ou le serveur) peut poser ou retirer cet état.
create or replace function public.agency_sales_guard_invoiced()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (tg_op = 'INSERT' and new.invoiced_at is not null)
     or (tg_op = 'UPDATE' and (new.invoiced_at is distinct from old.invoiced_at or new.invoiced_by is distinct from old.invoiced_by)) then
    if auth.uid() is not null and not public.is_agency_admin() then
      raise exception 'Seul un administrateur peut passer une vente en facturée';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists agency_sales_guard_invoiced on public.agency_sales;
create trigger agency_sales_guard_invoiced
  before insert or update on public.agency_sales
  for each row execute function public.agency_sales_guard_invoiced();
