-- Une seule plaquette par personne et par véhicule, même si la personne répond
-- plusieurs fois : chaque réponse sur le site d'annonces arrive comme un nouveau mail.
-- Deux clés : l'adresse du prospect avec le numéro VO, et la conversation
-- (adresse relais du site d'annonces, propre à une personne et à une annonce).
alter table public.prospect_mails add column if not exists conversation text;

update public.prospect_mails p
   set conversation = lower(substring(n.sender from '([A-Za-z0-9._%+-]+@messagerie\.leboncoin\.fr)'))
  from public.network_mails n
 where n.id = p.mail_id and p.conversation is null and n.sender ~* '@messagerie\.leboncoin\.fr';

create index if not exists prospect_mails_conversation_idx on public.prospect_mails (conversation);

-- Verrou : la base refuse une seconde réponse, quoi que fasse le programme.
create unique index if not exists prospect_mails_une_reponse_personne
  on public.prospect_mails (prospect_email, vo_ref)
  where status in ('nouveau', 'plaquette', 'a_envoyer', 'envoye') and prospect_email is not null and vo_ref is not null;
create unique index if not exists prospect_mails_une_reponse_conversation
  on public.prospect_mails (conversation)
  where status in ('nouveau', 'plaquette', 'a_envoyer', 'envoye') and conversation is not null;
