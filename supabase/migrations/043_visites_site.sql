-- Mesure d'audience du site principal et du site annonces : une ligne par page
-- affichée, pour savoir combien de visiteurs viennent, d'où, et quelles pages
-- ils consultent (onglet « Visiteurs » de l'espace agence).
--
-- Aucun cookie, rien d'écrit dans le navigateur. Ni l'adresse IP ni le
-- navigateur ne sont conservés : `visitor` est une empreinte calculée sur le
-- serveur, non réversible, qui change chaque jour. Elle relie seulement les
-- pages vues par un même visiteur dans la journée.

create table if not exists public.site_visits (
  id bigserial primary key,
  created_at timestamptz not null default now(),
  visitor text not null,                                 -- empreinte du jour
  site text not null default 'site' check (site in ('site', 'annonces')),
  path text not null,                                    -- chemin de la page, sans paramètres
  source text not null default 'direct'                  -- même classement que site_events
    check (source in ('pub_meta', 'pub_google', 'facebook', 'instagram', 'google', 'site', 'direct', 'autre')),
  referrer_host text,                                    -- site d'origine (nom de domaine seul)
  campaign text,                                         -- utm_campaign éventuel
  device text not null default 'ordinateur' check (device in ('mobile', 'tablette', 'ordinateur')),
  country text,                                          -- pays et ville approximatifs, fournis par l'hébergeur
  city text
);

create index if not exists site_visits_created_idx on public.site_visits (created_at desc);
create index if not exists site_visits_visitor_idx on public.site_visits (visitor, created_at);

alter table public.site_visits enable row level security;
-- Pas de politique : lecture et écriture réservées au serveur (clé de service).

-- Synthèse d'une période, calculée dans la base (les jours sont ceux de Paris).
create or replace function public.site_visit_stats(p_from timestamptz, p_to timestamptz)
returns jsonb
language sql
stable
set search_path = public
as $$
  with v as (
    select created_at, visitor, site, path, source, device, country, city,
           (created_at at time zone 'Europe/Paris')::date as day
    from public.site_visits
    where created_at >= p_from and created_at < p_to
  ),
  firsts as (
    select distinct on (visitor) visitor, created_at as first_at, source, device, country, city, site, path
    from v
    order by visitor, created_at
  ),
  sums as (
    select visitor, max(created_at) as last_at, count(*) as views from v group by visitor
  ),
  recent as (
    select f.visitor, f.first_at, f.source, f.device, f.country, f.city, s.last_at, s.views
    from firsts f join sums s using (visitor)
    order by s.last_at desc
    limit 80
  )
  select jsonb_build_object(
    'totals', (select jsonb_build_object(
      'visitors', count(distinct visitor),
      'views', count(*),
      'mobile', (select count(*) from firsts where device <> 'ordinateur')
    ) from v),
    'days', coalesce((
      select jsonb_agg(jsonb_build_object('day', day, 'visitors', visitors, 'views', views) order by day)
      from (select day, count(distinct visitor) as visitors, count(*) as views from v group by day) d
    ), '[]'::jsonb),
    'pages', coalesce((
      select jsonb_agg(jsonb_build_object('site', site, 'path', path, 'views', views, 'visitors', visitors) order by views desc, path)
      from (select site, path, count(*) as views, count(distinct visitor) as visitors from v group by site, path order by count(*) desc, path limit 60) p
    ), '[]'::jsonb),
    'entries', coalesce((
      select jsonb_agg(jsonb_build_object('site', site, 'path', path, 'visitors', visitors) order by visitors desc, path)
      from (select site, path, count(*) as visitors from firsts group by site, path order by count(*) desc, path limit 15) e
    ), '[]'::jsonb),
    'sources', coalesce((
      select jsonb_agg(jsonb_build_object('source', source, 'visitors', visitors) order by visitors desc)
      from (select source, count(*) as visitors from firsts group by source) s
    ), '[]'::jsonb),
    'devices', coalesce((
      select jsonb_agg(jsonb_build_object('device', device, 'visitors', visitors) order by visitors desc)
      from (select device, count(*) as visitors from firsts group by device) d
    ), '[]'::jsonb),
    'cities', coalesce((
      select jsonb_agg(jsonb_build_object('city', city, 'country', country, 'visitors', visitors) order by visitors desc)
      from (select city, country, count(*) as visitors from firsts where city is not null group by city, country order by count(*) desc limit 15) c
    ), '[]'::jsonb),
    'recent', coalesce((
      select jsonb_agg(jsonb_build_object(
        'visitor', r.visitor, 'firstAt', r.first_at, 'lastAt', r.last_at, 'views', r.views,
        'source', r.source, 'device', r.device, 'city', r.city, 'country', r.country,
        'pages', (
          select jsonb_agg(jsonb_build_object('at', x.created_at, 'site', x.site, 'path', x.path) order by x.created_at)
          from (select created_at, site, path from v where v.visitor = r.visitor order by created_at limit 40) x
        )
      ) order by r.last_at desc)
      from recent r
    ), '[]'::jsonb),
    'firstAt', (select min(created_at) from public.site_visits)
  )
$$;

revoke all on function public.site_visit_stats(timestamptz, timestamptz) from public, anon, authenticated;
grant execute on function public.site_visit_stats(timestamptz, timestamptz) to service_role;
