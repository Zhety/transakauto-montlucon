-- Relevés de commissionnement (page « Commissions » de l'espace agence) :
-- comparaison de la règle actuelle (40 % de la marge), du relevé « suivant
-- tableau TSK » et de la variante « 40 % après Leboncoin et leads ».
--
-- Réglages dans `agency_settings` (modifiables depuis la page) :
--   commission_sellers_count : nombre de vendeurs entre lesquels se partage le pack Leboncoin
--   leboncoin_pack_ht        : pack vitrine Leboncoin mensuel, HT
--   call_center_rdv_price_ht : prix HT d'un lead commercial (rendez-vous call center), déjà utilisé par la prospection
-- Les leads commerciaux d'un mois sont les rendez-vous call center du commercial ;
-- une saisie manuelle se range sous la clé `commission_leads:<AAAA-MM>:<commercial>`.
--
-- Valeurs de l'agence de Montluçon (16/12/2026) : 3 commerciaux,
-- pack Leboncoin 2 852 € HT (charge « Leboncoin » du mois), RDV call center 30 € HT.

insert into public.agency_settings (key, value) values
  ('commission_sellers_count', '3'),
  ('leboncoin_pack_ht', '2852'),
  ('call_center_rdv_price_ht', '30')
on conflict (key) do nothing;
