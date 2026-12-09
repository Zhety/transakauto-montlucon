-- Rappels de prospects affichés dans l'espace (plus d'agenda Google) : date du
-- rappel, et date à laquelle le commercial l'a fait.
alter table public.agency_appointments
  drop column if exists calendar_event_id,
  drop column if exists calendar_synced_at,
  drop column if exists calendar_error,
  add column if not exists callback_done_at timestamptz;

delete from public.agency_settings where key like 'google_%';
