-- Suivi des demandes d'avis : ouverture du mail (image invisible), ouverture de
-- la page (clic sur le lien), et date de l'alerte envoyée à l'agence quand la
-- note est de 1 à 4. Les clics sur les étoiles et le départ vers Google sont
-- déjà gardés (stars, rated_at, google_at, comment_at).

alter table public.review_requests
  add column if not exists mail_opened_at timestamptz,
  add column if not exists mail_opens integer not null default 0,
  add column if not exists page_opened_at timestamptz,
  add column if not exists page_opens integer not null default 0,
  add column if not exists alerted_at timestamptz;

-- Compte une ouverture (mail ou page) sans course entre deux appels simultanés.
create or replace function public.review_request_opened(request_id uuid, what text)
returns void
language sql
security definer
set search_path = public
as $$
  update public.review_requests
  set mail_opened_at = case when what = 'mail' then coalesce(mail_opened_at, now()) else mail_opened_at end,
      mail_opens = mail_opens + case when what = 'mail' then 1 else 0 end,
      page_opened_at = case when what = 'page' then coalesce(page_opened_at, now()) else page_opened_at end,
      page_opens = page_opens + case when what = 'page' then 1 else 0 end
  where id = request_id;
$$;

revoke all on function public.review_request_opened(uuid, text) from public, anon, authenticated;
grant execute on function public.review_request_opened(uuid, text) to service_role;
