-- La graine de variante de texte est un hachage 32 bits non signé : trop grand pour integer.
alter table public.social_posts alter column seed type bigint;
