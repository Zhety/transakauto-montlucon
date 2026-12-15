-- Date de première mise en circulation du véhicule vendu : en dessous de 4 ans à la
-- date de vente, le véhicule n'a pas encore de contrôle technique, la pièce devient
-- facultative. Remplie depuis la fiche du site quand la vente est rattachée à un VO.
alter table agency_sales add column if not exists first_registration date;
