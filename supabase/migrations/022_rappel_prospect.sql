-- Prospection : « venu » devient « entré mandat » ; si non, le commercial fixe
-- une date de rappel, poussée dans l'agenda Google de l'agence.
alter table public.agency_appointments rename column came to mandate;
alter table public.agency_appointments
  add column if not exists callback_at timestamptz,
  add column if not exists calendar_event_id text,
  add column if not exists calendar_synced_at timestamptz,
  add column if not exists calendar_error text;

-- Les réglages Google (identifiant d'agenda, clé du compte de service) ne sont lisibles que par les admins.
drop policy if exists "réglages : lecture par l'équipe" on public.agency_settings;
create policy "réglages : lecture par l'équipe"
  on public.agency_settings for select
  to authenticated
  using (public.agency_user_id() is not null and (public.is_agency_admin() or key not like 'google_%'));
