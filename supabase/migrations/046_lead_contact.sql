-- Troisième type de demande dans le tableau des leads : « contact », la question
-- d'un acheteur sur une annonce, reçue du site du réseau par e-mail
-- (voir 045_mails_reseau.sql). Les formulaires du site ne créent toujours que
-- « estimation » et « reprise ».

alter table public.leads drop constraint if exists leads_intent_check;
alter table public.leads add constraint leads_intent_check check (intent in ('estimation', 'reprise', 'contact'));
