-- Tableau des leads : connexion avec Google ou avec l'identifiant « prenom.nom » de
-- l'espace agence, en plus de l'e-mail + mot de passe historique.
--
-- `members.id` reste le compte Auth historique de chaque membre. Un membre est
-- désormais aussi reconnu par les comptes de l'espace agence : `agency_users.member_id`
-- relie la fiche agence à la fiche du tableau, et l'on retrouve la fiche agence par
-- le compte Auth de l'identifiant (`auth_id`) ou par l'adresse Google (`email`).

alter table public.agency_users
  add column if not exists member_id uuid references public.members (id) on delete set null;

create index if not exists agency_users_member_id_idx on public.agency_users (member_id);

-- Rapprochement initial par prénom + nom (la casse diffère entre les deux tables).
update public.agency_users a
set member_id = m.id
from public.members m
where a.member_id is null
  and lower(a.first_name) = lower(m.first_name)
  and lower(coalesce(a.last_name, '')) = lower(coalesce(m.last_name, ''));

-- Les admins de l'espace agence sans fiche dans le tableau en reçoivent une (admin).
insert into public.members (first_name, last_name, role)
select a.first_name, a.last_name, 'admin'::member_role
from public.agency_users a
where a.member_id is null and a.role = 'admin' and a.active;

update public.agency_users a
set member_id = m.id
from public.members m
where a.member_id is null
  and lower(a.first_name) = lower(m.first_name)
  and lower(coalesce(a.last_name, '')) = lower(coalesce(m.last_name, ''));

-- Fiche membre de l'utilisateur connecté : son compte historique, sinon la fiche
-- reliée à son compte de l'espace agence (identifiant ou adresse Google).
create or replace function public.member_id()
returns uuid
language sql
stable
security definer
set search_path = public
as $$
  select coalesce(
    (select id from public.members where id = auth.uid()),
    (select a.member_id from public.agency_users a
      where a.member_id is not null and a.active
        and (a.auth_id = auth.uid() or a.email = lower(auth.email()))
      order by a.auth_id = auth.uid() desc
      limit 1)
  )
$$;

create or replace function public.is_member()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select public.member_id() is not null $$;

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$ select exists (select 1 from public.members where id = public.member_id() and role = 'admin') $$;

drop policy if exists "membres ajoutent des notes" on public.lead_notes;
create policy "membres ajoutent des notes"
  on public.lead_notes for insert
  to authenticated
  with check (public.is_member() and author_id = public.member_id());

drop policy if exists "auteur ou admin supprime une note" on public.lead_notes;
create policy "auteur ou admin supprime une note"
  on public.lead_notes for delete
  to authenticated
  using (public.is_member() and (author_id = public.member_id() or public.is_admin()));
