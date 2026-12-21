-- Rôle « référent » : voit les ventes, les pièces, les rendez-vous et les chiffres de
-- toute l'équipe (comme un administrateur) mais ne valide pas les pièces, n'a pas les
-- charges ni la rentabilité de l'agence, et ne gère pas l'équipe ni les réglages.
-- Les politiques d'écriture restent inchangées (les siennes, ou administrateur).

-- 1. La valeur d'énumération doit être validée avant d'être utilisée : à exécuter seule.
alter type agency_role add value if not exists 'referent';

-- 2. Lecture étendue à l'équipe (exécuter après la validation du point 1).
create or replace function public.agency_sees_team()
returns boolean
language sql
security definer
set search_path = public
stable
as $$ select coalesce(public.agency_role() in ('admin', 'referent'), false) $$;

revoke execute on function public.agency_sees_team() from anon;

drop policy if exists "ventes : les siennes ou admin" on public.agency_sales;
create policy "ventes : les siennes ou admin"
  on public.agency_sales for select
  to authenticated
  using (seller_id = public.agency_user_id() or split_with = public.agency_user_id() or public.agency_sees_team());

drop policy if exists "pièces : les siennes ou admin" on public.agency_sale_documents;
create policy "pièces : les siennes ou admin"
  on public.agency_sale_documents for select
  to authenticated
  using (
    public.agency_sees_team()
    or exists (
      select 1 from public.agency_sales s
      where s.id = sale_id and (s.seller_id = public.agency_user_id() or s.split_with = public.agency_user_id())
    )
  );

drop policy if exists "rdv : les siens ou admin" on public.agency_appointments;
create policy "rdv : les siens ou admin"
  on public.agency_appointments for select
  to authenticated
  using (seller_id = public.agency_user_id() or public.agency_sees_team());
