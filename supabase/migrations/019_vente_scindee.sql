-- Vente scindée : un commercial fait l'entrée du mandat, un second la sortie.
-- La commission agent est partagée en deux ; le second voit la vente dans ses ventes.
alter table public.agency_sales
  add column if not exists split_with uuid references public.agency_users (id) on delete set null,
  add constraint agency_sales_split_with_check check (split_with is null or split_with <> seller_id);

drop policy if exists "ventes : les siennes ou admin" on public.agency_sales;
create policy "ventes : les siennes ou admin"
  on public.agency_sales for select
  to authenticated
  using (seller_id = public.agency_user_id() or split_with = public.agency_user_id() or public.is_agency_admin());

drop policy if exists "pièces : les siennes ou admin" on public.agency_sale_documents;
create policy "pièces : les siennes ou admin"
  on public.agency_sale_documents for select
  to authenticated
  using (
    public.is_agency_admin()
    or exists (
      select 1 from public.agency_sales s
      where s.id = sale_id and (s.seller_id = public.agency_user_id() or s.split_with = public.agency_user_id())
    )
  );
