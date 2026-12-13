-- Apprentissage des textes de publication : on garde ce qui a été proposé à
-- l'administrateur (proposed_text) pour le comparer à ce qu'il a publié (text),
-- et l'origine du texte courant (modèle, agent local, administrateur).
alter table public.social_posts
  add column if not exists proposed_text text,
  add column if not exists text_source text not null default 'modele' check (text_source in ('modele', 'agent', 'admin')),
  add column if not exists text_edited_at timestamptz,
  add column if not exists agent_note text;
update public.social_posts set proposed_text = text where proposed_text is null;
