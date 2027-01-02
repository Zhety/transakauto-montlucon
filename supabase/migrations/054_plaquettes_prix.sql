-- Prix du véhicule au moment où la plaquette est demandée : une nouvelle édition
-- n'est faite que si le prix a baissé depuis la dernière (voir src/lib/plaquette/edition.ts).
alter table public.plaquettes add column if not exists price_eur integer;
