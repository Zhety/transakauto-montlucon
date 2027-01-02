# Transakauto Montluçon — site d'acquisition de leads

Site vitrine + acquisition de leads pour l'agence d'intermédiation automobile Transakauto Montluçon
(TFM AUTO, 56 rue Eugène Sue, 03100 Montluçon).
Trois pages utiles : accueil, demande d'estimation, demande de reprise. Chaque demande part par email.

Stack : Next.js 15 (App Router) · React 19 · Tailwind 4 · nodemailer · zod.

## Démarrer

```bash
npm install
cp .env.local.example .env.local   # puis remplir les valeurs
npm run dev                        # http://localhost:3200
```

## Configurer la réception des demandes

Tout se passe dans `.env.local` :

| Variable | Rôle |
| --- | --- |
| `SMTP_HOST` / `SMTP_PORT` / `SMTP_USER` / `SMTP_PASSWORD` | serveur d'envoi (Gmail : `smtp.gmail.com`, port `465`, mot de passe **d'application**) |
| `LEADS_NOTIFY_TO` | adresse(s) qui reçoivent les demandes, séparées par des virgules |
| `LEADS_NOTIFY_FROM` | expéditeur affiché (doit être autorisé par le SMTP) |
| `LEADS_SEND_CONFIRMATION` | `false` pour couper l'accusé de réception envoyé au client |
| `NEXT_PUBLIC_SITE_URL` | URL publique (sitemap, liens des emails) |
| `NEXT_PUBLIC_NOINDEX` | `true` bloque l'indexation Google (robots.txt + meta) |
| `NEXT_PUBLIC_GOOGLE_ADS_ID` | compte Google Ads `AW-xxxxxxxxx` ; vide = aucune balise, aucun cookie |
| `NEXT_PUBLIC_ADS_CONVERSION_LABEL` | libellé de l'action de conversion « Demande envoyée » |

Sans SMTP configuré, le site fonctionne quand même : les demandes sont validées, archivées dans
`.leads.jsonl` et un message est écrit dans les logs. Rien n'est perdu.

Chaque demande envoie deux emails : le récapitulatif complet à l'agence (avec `Reply-To` sur le
client, donc « Répondre » écrit directement au vendeur) et un accusé de réception au client.

## Mesure des visites (onglet « Visiteurs »)

Chaque page affichée sur le site et sur les annonces est signalée à `/api/visite` par
`src/components/visit-tracker.tsx` (monté dans `src/app/layout.tsx`), puis enregistrée dans `site_visits`
(migration 043). Aucun cookie, rien d'écrit dans le navigateur ; l'adresse IP et le navigateur ne sont pas
conservés, seulement une empreinte qui change chaque jour et relie les pages d'un même visiteur dans la
journée. Les robots, l'espace agence et le tableau des leads ne sont pas comptés ; le signal « Ne pas me
pister » est respecté.

L'onglet « Visiteurs » de l'espace agence (administrateurs, `src/components/agence/visitors-view.tsx`, chiffres
par `/api/agence/visiteurs`) montre les visiteurs et les pages vues par jour, les pages les plus vues, la
provenance, la page d'arrivée, l'appareil, la ville et le parcours des derniers visiteurs. La synthèse est
calculée dans la base par la fonction `site_visit_stats`.

## Prise de rendez-vous en ligne (test du 27 décembre 2026)

Sur la page d'accueil, le bloc « Rendez-vous à l'agence » (`src/components/rdv-booking.tsx`) propose un jour et
une heure, puis le bouton « Prendre RDV » ouvre les coordonnées. Règles des créneaux dans `src/lib/rdv.ts`
(`RDV` : 30 minutes, 10h à 18h30, lundi au samedi, hors jours fériés, 14 jours, 2 heures de délai).
Chaque rendez-vous est enregistré dans `site_appointments` (migration 042, un seul par créneau), créé sur le
tableau des leads en « Oui RDV », envoyé à l'agence par e-mail et confirmé au visiteur.

Agenda Google de l'agence (`src/lib/google-calendar.ts`) : avec les deux réglages ci-dessous, les plages
occupées de l'agenda ne sont plus proposées et le rendez-vous y est inscrit. Sans eux, le mail de l'agence porte
un bouton « Ajouter à Google Agenda ».

| Variable | Rôle |
| --- | --- |
| `GOOGLE_CALENDAR_ID` | adresse de l'agenda Google de l'agence |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | clé JSON (ou base64) du compte de service avec lequel l'agenda est partagé en modification |

Retour en arrière : le repère git `avant-test-rdv-2026-12-27` est le site d'avant le test.

## Identité visuelle

Charte du réseau Transakauto : noir `#000000`, magenta `#EC008C`, fond clair `#F5F9FF`, gris
`#8E949D`, police Poppins — tokens dans [`src/app/globals.css`](src/app/globals.css).
Le logo officiel (`public/transakauto-logo.png`) a un lettrage blanc sur fond transparent : il
impose un fond sombre, d'où le header noir.

## Coordonnées de l'agence

Toutes les informations affichées (téléphone, email, adresse, SIRET, RCS…) sont centralisées dans
[`src/lib/site.ts`](src/lib/site.ts). Elles apparaissent sur le site, dans les emails, dans les
mentions légales et dans les données structurées de la page d'accueil.

Données société vérifiées au registre national des entreprises :

| | |
| --- | --- |
| Raison sociale | TFM AUTO (SAS) |
| Siège / agence | 56 rue Eugène Sue, 03100 Montluçon |
| SIREN / SIRET | 939 743 308 / 939 743 308 00016 |
| RCS | Montluçon 939 743 308 |
| TVA | FR14 939 743 308 |
| APE | 45.11Z — commerce de voitures et de véhicules automobiles légers |
| Immatriculation | 15 janvier 2025 |
| Direction | François Gayon et Théo Malochet |
| Téléphone | 06 14 90 25 48 (conforme à la fiche PagesJaunes) |
| Email | montlucon@transakauto.com |
| Horaires | mardi-vendredi 10h-18h30, samedi 10h-17h (lundi et dimanche fermés) |

## Questions des formulaires

Le schéma unique des deux formulaires est dans [`src/lib/lead.ts`](src/lib/lead.ts) (zod). Les deux
parcours posent exactement les mêmes questions, seul `intent` change (`estimation` / `reprise`) :

1. **Véhicule** — marque, modèle, version, année, kilométrage, énergie, boîte, immatriculation
2. **État et projet** — état général, contrôle technique, carnet d'entretien, première main,
   accidenté, situation (payé / crédit / LOA), prix espéré, échéance de vente
3. **Coordonnées** — prénom, nom, email, téléphone, code postal, ville, message, consentement RGPD

Pour ajouter un champ : l'ajouter au schéma zod, à `leadRows()` (récap email) et au formulaire
[`src/components/lead-form.tsx`](src/components/lead-form.tsx).

## Déploiement Vercel

```bash
npx vercel        # première fois : lie le projet
npx vercel --prod
```

Reporter les variables d'environnement dans Vercel → Settings → Environment Variables.
Sur Vercel le système de fichiers est en lecture seule : l'archive `.leads.jsonl` n'y est pas
écrite, l'email est le seul canal — d'où l'importance de tester le SMTP après le premier déploiement.

## Prêt pour les ads

- Les paramètres `utm_*`, `gclid` et `fbclid` présents dans l'URL sont capturés et affichés dans
  l'email (ligne « Campagne ») : on sait d'où vient chaque lead.
- `/merci` est la page de conversion, en `noindex`. C'est l'URL à déclarer comme conversion dans
  Google Ads / Meta. Le tag de conversion se pose dans
  [`src/app/merci/page.tsx`](src/app/merci/page.tsx).
- `/estimation` et `/reprise` sont des landing pages autonomes : elles peuvent servir de
  destination directe aux annonces.
- Mentions légales et politique de confidentialité sont en place — Google Ads les exige.

## Référencement (SEO)

- **Pages de référencement** : une page par recherche locale qui compte (vente rapide,
  dépôt-vente, crédit / LOA, voitures d'occasion, guide des documents, Guéret,
  Saint-Amand-Montrond, Commentry). Leur contenu vit dans
  [`src/lib/landing-pages.ts`](src/lib/landing-pages.ts) ; ajouter un objet suffit, la route
  (`src/app/(site)/[slug]`), le sitemap, le pied de page et les liens « Voir aussi » suivent.
  Chaque objet a un `kind` : `service`, `city` (liste « Zone d'intervention ») ou `guide`
  (données structurées `Article`). Chaque texte doit rester **propre à sa page** : des pages « ville » identiques au nom près sont
  traitées par Google comme des pages satellites et pénalisent tout le site.
- `/estimation` et `/reprise` ont un texte et une FAQ **sous** le formulaire : le référencement
  ne retarde pas la conversion des visiteurs venus des annonces.
- Titres et H1 contiennent la ville ; chaque page a son URL canonique, un fil d'Ariane et des
  données structurées (`AutoDealer` sur l'accueil avec coordonnées GPS, `Service`,
  `BreadcrumbList`, `FAQPage`). Helpers dans [`src/lib/seo.ts`](src/lib/seo.ts).
- Sitemap : dates `lastmod` fixes, à mettre à jour quand le texte d'une page change.
- `SITE.profiles` ([`src/lib/site.ts`](src/lib/site.ts)) : y ajouter l'URL de la fiche Google
  Business Profile et de la page Facebook dès qu'elles existent.

Hors du code, ce qui pèse le plus sur le classement local :

1. **Fiche Google Business Profile** de l'agence, vérifiée, avec le lien vers le site, les
   horaires, des photos, et des **avis clients** sollicités après chaque vente.
2. **Google Search Console** : propriété « domaine » vérifiée par un enregistrement TXT chez
   OVH, puis sitemap `sitemap.xml` soumis.
3. **Liens entrants** : la page agence du réseau
   (annonces.transakauto.com/concessionnaire-voiture-occasion/agence-montlucon) ne renvoie pas
   vers ce site, à demander au réseau ; même chose pour la boutique Leboncoin, PagesJaunes et
   la page Facebook. Nom, adresse et téléphone identiques partout.

## Anti-spam

Champ leurre caché (`website`) dans le formulaire : s'il est rempli, la route répond `ok` sans
envoyer d'email, pour ne pas indiquer au robot ce qui l'a démasqué.

## Google Ads — configuration de référence

**Toute modification se fait ici d'abord, puis dans l'interface.** Ne pas improviser :
ces valeurs sont la source de vérité, alignées sur le compte de Metz.

| | Montluçon | (Metz, pour mémoire) |
| --- | --- | --- |
| Campagne | `Recherche — Vendeurs — Montluçon` | `Recherche — Vendeurs — Metz Nancy` |
| Budget | 10 €/jour | 10 €/jour |
| Enchères | Maximiser les clics, CPC max 1 € | idem |
| URL finale | `https://transakautomontlucon.com/estimation` | — |
| Chemin à afficher | `estimation` / `gratuite` | `estimation` / `gratuite` |
| Extension d'appel | aucune (choix de l'agence) | — |
| Conversion | « Demande envoyée » sur `/merci` | idem |

### Titres (30 caractères max)

```
Vendre sa voiture à Montluçon
Estimation gratuite sous 24h
Nous vendons votre voiture
Estimez votre voiture en 2 min
Combien vaut votre voiture ?
Aucun frais avant la vente
Transakauto Montluçon
Vente sécurisée et sans risque
Le prix du particulier
On gère visites et essais
Paiement vérifié avant remise
Crédit ou LOA en cours ? OK
Toutes marques, tout km
Papiers pris en charge
Vous gardez votre voiture
```

### Descriptions (90 caractères max)

```
Estimation gratuite sous 24h. Nous vendons votre voiture à votre place, en sécurité.
Photos, annonce, visites, essais, paiement : on gère tout. Vous encaissez le prix.
Commission due uniquement le jour de la vente. Véhicule non vendu, vous ne payez rien.
Agence à Montluçon. Toutes marques, tout kilométrage, crédit ou LOA en cours accepté.
```

### Liens annexes (texte 25 car., descriptions 35 car.)

Règle : **tous les liens annexes mènent à un formulaire.** Pas de FAQ ni de page
d'explication — un clic payé qui n'aboutit pas à une demande est un clic perdu.

| Texte | Description 1 | Description 2 | URL |
| --- | --- | --- | --- |
| Estimation gratuite | Réponse sous 24h, sans engagement | Deux minutes pour la demande | `/estimation` |
| Combien vaut ma voiture | Prix réel du marché local | Estimation offerte, sans suite | `/estimation#formulaire` |
| Reprise immédiate | Rachat ferme sous 24h | Paiement rapide et sécurisé | `/reprise` |
| Crédit ou LOA en cours | On solde le financement | Vous encaissez la différence | `/reprise#formulaire` |

### Info-bulles / accroches (25 caractères max)

```
Estimation gratuite
Réponse sous 24h
Sans engagement
Zéro frais d'avance
Paiement sécurisé
Toutes marques, tout km
Crédit et LOA acceptés
Papiers pris en charge
Vous gardez votre voiture
Agence à Montluçon
```

Autres composants (images, promotions, prix) : non utilisés. « Options d'URL des
annonces » : laisser vide, le suivi passe par la balise de conversion sur `/merci`.

### Extraits structurés — en-tête « Services » (25 caractères max)

```
Estimation de véhicule
Vente accompagnée
Reprise et rachat
Dépôt-vente
Démarches administratives
Paiement sécurisé
Conseil à la vente
```

### Composants volontairement écartés

| Composant | Pourquoi |
| --- | --- |
| Formulaire de lead | capterait la demande dans Google : ni email, ni passage par `/merci`, donc aucune conversion enregistrée et aucun lead reçu |
| Appels | l'agence ne veut pas de numéro dans les annonces (le site l'affiche toujours) |
| Promotions, Prix | rémunération à la commission, pas de tarif fixe à afficher |
| Messages, Applications | sans objet |
| Modèle de suivi, suffixe d'URL | inutiles : l'étiquetage automatique fournit déjà le `gclid`, capté par le site |

### Mots clés

```
[vendre sa voiture montluçon]
[vendre ma voiture montluçon]
[estimation voiture montluçon]
"vendre sa voiture montluçon"
"vendre sa voiture allier"
"vendre voiture montluçon"
"vendre ma voiture rapidement"
"estimation voiture gratuite"
"estimer ma voiture gratuitement"
"combien vaut ma voiture"
"faire estimer sa voiture"
"reprise voiture montluçon"
"rachat voiture montluçon"
"racheter ma voiture"
"faire reprendre sa voiture"
"vendre voiture credit en cours"
"vendre voiture loa"
"depot vente voiture montluçon"
"mandataire auto montluçon"
"vendre sa voiture sans se deplacer"
```

### Mots clés à exclure

```
-acheter  -achat  -pas cher  -neuve  -neuf  -location  -louer  -epave  -casse
-piece detachee  -leboncoin  -la centrale  -argus  -credit auto  -financement
-controle technique  -carte grise  -emploi  -moto  -scooter  -camping car  -sans permis
```

Ne pas exclure `occasion` : beaucoup de vendeurs écrivent « vendre ma voiture d'occasion ».

## Tableau des leads

Outil interne servi sur `leads.transakautomontlucon.com` : un middleware réécrit ce sous-domaine
vers `/board`, le site public et le tableau vivent donc dans le même déploiement. Les pages
`/board*` n'ont ni en-tête, ni pied de page, ni balise publicitaire, et sont en `noindex`.

- **Connexion** : Supabase Auth, email + mot de passe. Un compte doit exister dans
  Authentication → Users **et** être déclaré dans la table `members`, sinon les règles RLS ne
  laissent rien voir.
- **Commerciaux** : la table `members` liste toute l'équipe. Une personne sans compte (pas
  d'email) n'ouvre pas le tableau mais peut recevoir des leads dans « Commercial en charge ».
  Les trois commerciaux de l'agence (Gabriel Haddad, Jordan Pauchard, Hugo Renaud) sont créés
  par la migration `006`.
- **Kanban** : quatre colonnes — À traiter, Ne répond pas, Non RDV, Oui RDV.
- **Temps réel** : une demande envoyée depuis le site apparaît sans rafraîchir.
- **Fiche détaillée** : elle réutilise `leadRows()`, le récapitulatif des emails.
- **Notes d'appel** : chaque fiche a un journal (table `lead_notes`) — une note par appel,
  horodatée et signée par son auteur. Pas de modification ; la suppression (bouton « Supprimer »
  sur la note) est réservée à son auteur et aux administrateurs (migration `007`). La dernière
  note s'affiche en résumé sur la carte.
- **Date de rappel** : `leads.callback_at`, saisie sur la fiche. Elle s'affiche sur la carte
  (rouge si dépassée, magenta si c'est aujourd'hui) et trie la colonne « À rappeler », le
  prochain rappel en premier.

### Mise en route

1. Créer un projet Supabase **propre à Montluçon** — ne pas réutiliser celui de Metz, la table
   `leads` n'a pas de colonne agence et les demandes se mélangeraient.
2. Exécuter [`supabase/schema.sql`](supabase/schema.sql) dans le SQL Editor.
3. Renseigner `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY` et
   `SUPABASE_SERVICE_ROLE_KEY` en local et dans Vercel.
4. Créer les comptes dans Authentication → Users, puis les insérer dans `members` (l'`id` est
   celui du compte). Ensuite, la page **Utilisateurs** du tableau gère l'équipe : avec un email,
   la personne reçoit un compte (mot de passe généré, affiché une seule fois) ; sans email, c'est
   un simple nom à qui attribuer des leads, sans accès au tableau.
5. Chez OVH, ajouter un `CNAME` `leads` vers `cname.vercel-dns.com.` (le domaine est déjà
   rattaché au projet Vercel).

Base déjà en service : ne pas rejouer `schema.sql`, exécuter les migrations de
[`supabase/migrations/`](supabase/migrations/) dans l'ordre (`004` seule dans sa requête, puis
`005`, `006` et `007`). Tant qu'une migration manque, le tableau le signale dans un bandeau rouge au premier
enregistrement refusé.

La route `/api/lead` écrit en base avec la clé de service, en parallèle de l'envoi des emails :
si Supabase est indisponible, la demande part quand même par email.

### Déploiement depuis ce dossier

Le projet Vercel appartient à l'équipe `transak-metz` (compte de François), en plan Hobby. Sur ce
plan, Vercel **bloque** les commits d'un auteur qui n'est pas membre du projet (« Deployment was
blocked »)… mais seulement pour les dépôts **privés**. Le dépôt GitHub est donc **public** depuis
le 26 octobre 2026 : un `git push` sur `main` déploie en production sans autre manipulation.
Ne pas le repasser en privé sans transférer d'abord le projet Vercel sur un compte de l'agence.

Le dépôt ne contient aucun secret : les variables vivent dans Vercel et dans `.env.local`
(ignoré par Git). Garder cette règle.

## Espace agence (ventes, commissions, rentabilité)

Second outil interne, servi sur `agence.transakautomontlucon.com` (réécrit vers `/agence` par le
même middleware que le tableau des leads ; `/agence` sur le domaine principal fonctionne aussi).
Même projet Supabase, mais des tables à part (`agency_users`, `agency_sales`, `agency_costs`,
migration [`010_agence.sql`](supabase/migrations/010_agence.sql)).

- **Connexion par identifiant.** Un commercial se connecte avec un identifiant `prenom.nom` et le
  mot de passe qu'un administrateur lui donne depuis la page **Équipe** (modifiable à tout moment).
  Supabase Auth n'acceptant qu'un e-mail, le compte est créé côté serveur
  ([`/api/agence/equipe`](src/app/api/agence/equipe/route.ts)) avec l'adresse technique
  `prenom.nom@agence.transakautomontlucon.com`, rapprochée de `agency_users` comme une adresse
  Gmail (migration [`012_identifiants.sql`](supabase/migrations/012_identifiants.sql)). La
  connexion par compte Google reste possible pour les membres déclarés avec une adresse Gmail
  (les administrateurs). Un membre « sans connexion » ne se connecte pas : un admin saisit ses
  ventes à sa place. Un compte inconnu voit « Accès non autorisé ».
- **Interface** : menu latéral fixe (Ventes, Alertes, Charges, Équipe selon le rôle), saisie et
  modification d'une vente dans une fenêtre, sélecteur de mois avec calendrier, historique mois
  par mois dont chaque ligne se déplie sur le tableau des ventes du mois.
- **Acheteur.** Chaque vente porte le nom, le prénom et l'adresse de l'acheteur (migration
  `014_acheteur.sql`, adresse en trois champs numéro et rue / code postal / ville depuis `016_adresse_acheteur.sql`), obligatoires à la saisie ; l'agent compare le nom au document et signale
  seulement si l'adresse est identique ou non, sans la recopier.
- **Dossier de vente.** Six pièces par vente : bon de réservation,
  attestation de vente, informations relatives à la vente, certificat de cession, carte grise
  barrée, garantie (migration `015_dossier_vente.sql`, colonne `kind`). Chaque emplacement accepte un
  PDF, des photos ou la caméra du téléphone ; le navigateur assemble le tout en un seul PDF
  (`pdf-lib`), l'envoie directement au bucket avec un lien signé (`prepare` / `commit` dans
  [`/api/agence/documents`](src/app/api/agence/documents/route.ts)) et le nomme
  `AAAAMMJJ_IMMAT_MARQUE_MODELE_NOM DU DOC.pdf`. Le commercial peut enregistrer sans les pièces,
  mais la commission et la marge garantie n'apparaissent (et ne sont comptées) que lorsque les pièces exigées sont au vert, conformes selon l'agent ou contrôlées par un admin. Une case « Vente sans garantie » (migration `040_vente_sans_garantie.sql`, colonne `no_warranty`) retire le contrat de garantie des pièces demandées. Les feux se rafraîchissent seuls toutes les 15 s tant que l'agent travaille. La
  vente porte aussi le vendeur (propriétaire, nom et adresse en trois champs, migration `017_adresse_vendeur.sql`) et le net vendeur (prix du véhicule seul).
- **Vente scindée.** Case en bas de la fiche : un commercial fait l'entrée du mandat, un second la
  sortie (choisi dans l'équipe, migration `019_vente_scindee.sql`, colonne `split_with`). La
  commission agent est partagée en deux (`agentShare()`), le second voit la vente et ses pièces
  dans ses ventes sans pouvoir la modifier ; le net agence ne change pas.
- **Contrôles (admins).** Une ligne par véhicule vendu et un feu par pièce : vert = conforme à la
  saisie ou contrôlé, jaune = écart, doute (manuscrit incertain) ou illisible, rouge = pièce
  manquante, gris = en attente de l'agent. Clic sur un feu : aperçu, « Contrôlé », « Revérifier »,
  « Remplacer », ou dépôt direct si la pièce manque.
- **Historique des dépôts.** Une pièce typée remplacée ou retirée n'est jamais effacée (migration
  [`028_historique_pieces.sql`](supabase/migrations/028_historique_pieces.sql) : `version`,
  `replaced_at`, `replaced_by`). Chaque nouveau dépôt du même type porte le numéro suivant ; dès le
  deuxième, le feu passe au jaune avec un badge « ×N » dans Contrôles et la commission du
  commercial reste masquée jusqu'au « Contrôlé » d'un admin. L'aperçu liste les versions
  précédentes (date, déposant, verdict de l'agent) et permet de les ouvrir. Seules les « autres
  pièces » sont réellement supprimées.
- **Justificatifs et agent factures.** Dans la fenêtre de vente, le commercial glisse la facture
  ou le bon de commande (PDF, 20 Mo max). Le fichier va dans le bucket privé `agency-docs` via
  [`/api/agence/documents`](src/app/api/agence/documents/route.ts) (dépôt, aperçu par lien
  signé, retrait) et une ligne `agency_sale_documents` attend l'agent (migration
  [`013_documents_ventes.sql`](supabase/migrations/013_documents_ventes.sql)). L'agent est un
  service local du Mac de l'agence (dossier `agent_tsk_facture`, hors dépôt) : il réclame les
  pièces à [`/api/agence/verification/worker`](src/app/api/agence/verification/worker/route.ts)
  (jeton `FACTURE_WORKER_TOKEN` ou, à défaut, `PLAQUETTE_WORKER_TOKEN`), fait lire le PDF par
  Claude Code, compare avec la vente saisie (date, véhicule, immatriculation, mise à la route,
  intermédiation, extension de garantie, total) et renvoie un verdict conforme / écart /
  illisible avec le détail champ par champ, sans recopier les coordonnées du client. La page
  **Alertes** (admins, pastille dans le menu) montre les pièces à contrôler avec l'aperçu du PDF
  et le verdict ; l'admin marque « Vérifié », peut rouvrir ou renvoyer à l'agent. Une vente
  modifiée après contrôle repasse automatiquement en vérification (trigger).
- **Commercial** : saisit ses ventes (véhicule, immatriculation, mise à la route TTC,
  intermédiation TTC, extension de garantie, coûts garantie / prépa esthétique / Cash Sentinel à
  36 € HT par défaut). Il voit son chiffre du mois en direct (ventes, total TTC, CA HT, commission)
  et un récapitulatif par mois. Il ne voit que ses propres ventes (RLS).
- **Administrateur** : tableau de bord du mois pour toute l'équipe (par commercial et vente par
  vente), **Charges** (fixes mensuelles reportées automatiquement, ou ponctuelles), seuil de
  rentabilité HT et résultat du mois, historique mois par mois.
- **Référent** (migration `041_role_referent.sql`, fonction `agency_sees_team()`) : un commercial
  qui voit en plus toute l'équipe : ventes et pièces de chacun, Contrôles en lecture seule (il ne
  valide pas, ne dépose pas et ne retire pas les pièces des autres), Retour call center, Objectifs
  et Commissions de l'équipe, classement et leads. Pas de Charges, de seuil de rentabilité, de net
  agence ni d'Équipe ; les réglages restent aux administrateurs. Les politiques d'écriture ne
  changent pas : il ne modifie que ses propres ventes et rendez-vous.
- **Calculs** ([`src/lib/agency.ts`](src/lib/agency.ts), `computeSale()`), règles de l'agence :
  inter HT = inter TTC / 1,2 ; MAR HT = MAR TTC / 1,2 ; marge garantie = extension − coût
  garantie (0 sans extension) ; TCA = 18 % de la marge garantie ; commission agent =
  (inter HT + MAR HT + marge garantie) × 40 % − (TCA + coût garantie + Cash Sentinel) × 40 % ;
  commission agence = le reste − 60 % de ces mêmes coûts. **Net agence** = commission agence −
  prépa esthétique. Résultat du mois = Σ net agence − charges HT du mois.

### Mise en route

1. Exécuter [`010_agence.sql`](supabase/migrations/010_agence.sql) dans Supabase → SQL Editor.
2. Activer Google dans Supabase → Authentication → Sign In / Providers → Google. Il faut un
   identifiant OAuth créé dans la [console Google Cloud](https://console.cloud.google.com/apis/credentials)
   (type « Application Web »), avec comme URI de redirection autorisée l'adresse de rappel que
   Supabase affiche (`https://<projet>.supabase.co/auth/v1/callback`). Coller l'ID client et le
   secret dans Supabase.
3. Supabase → Authentication → URL Configuration → **Redirect URLs** : ajouter
   `https://agence.transakautomontlucon.com/api/agence/callback` et
   `https://transakautomontlucon.com/api/agence/callback` (plus `http://localhost:3200/api/agence/callback`
   pour le développement).
4. Chez OVH, zone DNS : un `CNAME` `agence` vers `cname.vercel-dns.com.`, puis ajouter le domaine
   `agence.transakautomontlucon.com` au projet Vercel (Settings → Domains).

Aucune variable d'environnement nouvelle : l'outil réutilise celles du tableau des leads.

### Point du jour par e-mail (depuis le 20 décembre 2026)

Du lundi au samedi à 9 h 45 (heure de Paris), les administrateurs reçoivent les chiffres du mois
en cours, commercial par commercial : ventes, CA HT (et moyennes par commercial et par vente),
entrées en mandat déclarées sur les RDV call center, avis Google obtenus sur les deux possibles
par vente (avec %), garanties vendues (avec % des ventes), suivi call center (RDV du mois, à
venir, mandat oui / non / sans réponse, rappels à faire et en retard), stock en ligne et ventes
de la veille. Mêmes formules que le tableau de bord (`src/lib/daily-report.ts`). Depuis le
31 décembre 2026, un encadré « Leads à traiter » : combien de leads du tableau sont encore
« À traiter », combien attendent depuis plus de 48 h, la date du plus ancien, et la répartition
par commercial quand ils sont attribués.

- Route : `GET /api/agence/rapport` avec `Authorization: Bearer <RAPPORT_TOKEN>` (variable Vercel).
  `?dry=1` renvoie le HTML sans envoyer, `?force=1` envoie hors créneau, `?to=a@b.fr` remplace
  les destinataires pour un essai.
- Destinataires : réglage `rapport_quotidien_destinataires` de `agency_settings` (adresses
  séparées par des virgules).
- Déclenchement : deux tâches **pg_cron** Supabase, `rapport-quotidien-ete` (7 h 45 UTC) et
  `rapport-quotidien-hiver` (8 h 45 UTC), appellent la route via `pg_net` avec le jeton lu dans
  le Vault (`rapport_token`) ; la route n'envoie que si l'heure de Paris est 9 h, donc une seule
  des deux passe selon la saison. Journal : `select * from cron.job_run_details order by start_time desc`.

### Classement entre agences (depuis le 29 décembre 2026)

Onglet « Classement », ouvert à toute l'équipe (commerciaux compris) : un tableau des agences
côte à côte, puis tous les commerciaux de toutes les agences classés sur le critère choisi —
ventes, CA HT, marge HT moyenne par vente (CA HT ÷ ventes), garanties, avis Google, entrées en
mandat, leads traités, RDV pris, plaquettes PDF produites. Période au choix (mois, année, entre deux dates). Uniquement des chiffres
d'activité : ni commission, ni charges, ni rentabilité, aucun nom de client. Mêmes règles que
le tableau de bord (`src/lib/ranking.ts`).

- Chaque site calcule ses chiffres avec sa propre base et les donne aux autres par
  `GET /api/agence/classement/partage?from=AAAA-MM-JJ&to=AAAA-MM-JJ`, protégée par
  `Authorization: Bearer <CLASSEMENT_TOKEN>`.
- Variables Vercel : `CLASSEMENT_TOKEN` (même valeur sur tous les sites qui se comparent) et
  `CLASSEMENT_PARTENAIRES` (adresses des autres espaces agence, séparées par des virgules).
  Sans elles, l'onglet n'affiche que cette agence.
- Une agence partenaire qui ne répond pas n'empêche pas l'affichage : un bandeau signale que
  le classement est incomplet.
- Une plaquette compte pour la personne qui l'a demandée. Demandée depuis un compte qui n'est
  celui de personne dans l'espace agence (compte partagé du tableau des leads), elle compte pour
  le commercial du mandat : le programme local envoie son nom au dépôt du PDF
  (`plaquettes.commercial`, migration 044).

### Demandes du site du réseau reçues par e-mail (depuis le 31 décembre 2026)

Les demandes faites sur le site du réseau arrivent par e-mail dans la boîte Gmail de l'agence.
Un script installé dans cette boîte (`scripts/gmail-leads.gs`, à coller dans script.google.com)
les transmet toutes les cinq minutes à `POST /api/reseau/mails`, protégée par
`Authorization: Bearer <MAILS_RESEAU_TOKEN>` (variable Vercel). Chaque mail est gardé une seule
fois dans `network_mails` (migration 045). Le script ne modifie rien dans la boîte.

- Premier passage : un aperçu (expéditeur, objet, date) des mails récents, pour reconnaître ceux
  du réseau. Le filtre Gmail retenu est rangé dans `agency_settings`, clé `mails_reseau_filtre` ;
  le script le reçoit une fois et ne le change plus (fonction `reinitialiser` pour repartir de zéro).
- Mails retenus : ceux de l'adresse d'envoi du site du réseau. Objet « ESTIMATION - … » : un lead
  « estimation » est créé dans le tableau (`src/lib/network-mail.ts`), daté de la réception du
  mail, origine « Site du réseau transakauto.com », sans e-mail de notification (l'agence a déjà
  le mail). Objet « CONTACT - … » (question d'un acheteur sur une annonce) : un lead
  « contact » (pastille « Acheteur » dans le tableau, migration 046), avec l'annonce et le message.
- Réglage `mails_reseau_depuis` : les mails reçus avant cette date restent en attente, sans lead.
- Aucune lecture par un modèle : le format des mails est fixe.

### Vente « facturée / terminée » (depuis le 31 décembre 2026)

Dans le tableau des ventes vu par un administrateur (tableau de bord et historique), une colonne
« Facturation » : un bouton pose l'état « Facturée / terminée » sur une vente validée, avec la date,
et un lien l'annule. Les autres rôles ne voient pas la colonne et la base leur refuse le changement
(`agency_sales.invoiced_at`, `invoiced_by`, migration 047). L'état ne modifie aucun chiffre.

### Contacts Leboncoin : la plaquette envoyée par e-mail (depuis le 1er janvier 2027)

Quand un prospect écrit depuis Leboncoin, l'agence lui répond par e-mail avec la plaquette PDF du
véhicule, depuis l'adresse de la boîte de l'agence. Trois pièces (voir `src/lib/prospect-mails.ts`) :

- **Le script de la boîte Gmail** (`scripts/gmail-leads.gs`, version 2, toutes les minutes) transmet
  les mails Leboncoin à `/api/reseau/mails` (filtre `mails_reseau_filtre`), puis envoie les réponses
  prêtes que la route lui rend (`aEnvoyer`), la plaquette étant téléchargée sur
  `/api/reseau/mails/piece`. Chaque réponse n'est envoyée qu'une fois ; au plus 60 par jour.
- **L'agent « mailtsk » du Mac** (dossier `agent_mailtsk`, hors dépôt, service
  `com.transakauto.mailtsk-agent`) lit chaque mail (adresse du prospect, prénom, numéro VO), demande
  la plaquette si elle n'existe pas — sinon il reprend la dernière prête —, rédige la réponse et la
  dépose par `/api/agence/mailtsk` (jeton des agents locaux).
- **Le service des plaquettes** produit le PDF comme pour une demande faite à la main ; les frais
  sont ceux de l'annonce. Une plaquette demandée par l'agent (`plaquettes.origin = 'mailtsk'`) ne
  compte pour aucun commercial.

Table `prospect_mails` (migration 053) : une ligne par mail reçu, de « nouveau » à « envoye ». Une
seule réponse par personne et par véhicule, même si la personne répond plusieurs fois (chaque réponse
sur le site d'annonces arrive comme un nouveau mail) : le site reconnaît son adresse avec le numéro VO,
et la conversation par l'adresse relais du site d'annonces ; un verrou de la base refuse le doublon
(`supabase/migrations/055_mails_prospects_conversation.sql`) ; un mail sans adresse ou sans numéro VO passe en
« erreur » avec ce qui manque.

Réglages (`agency_settings`) : `mailtsk_actif` = « oui » ; `mailtsk_essai` = adresse qui reçoit
**toutes** les réponses tant qu'il est posé (aucun mail ne part à un prospect) ; `mailtsk_envoi_clients`
= « oui » pour ouvrir l'envoi aux prospects une fois l'essai validé ; `mailtsk_depuis`, posé seul à la
première connexion du script version 2 : les mails plus anciens ne reçoivent pas de réponse.

Affichage : colonne « Plaquette » de l'onglet Véhicules (logo quand la plaquette est faite, nombre
d'envois), carte « Plaquette PDF » de la fiche du véhicule (liste des envois), chiffre « Plaquettes
envoyées » du tableau de bord.

### Demande d'avis par e-mail (depuis le 31 décembre 2026)

Dans la fenêtre « Avis Google » d'une vente, le commercial de la vente (ou un administrateur) saisit
l'adresse du vendeur ou de l'acheteur et envoie la demande d'avis. Il suffit que la vente soit
validée et que le nom de la personne soit renseigné ; les pièces du dossier n'ont pas à être au vert.

- Une seule demande par adresse et par personne : un second envoi à la même adresse est refusé
  (le bouton ne sert plus qu'à écrire à une adresse corrigée).
- Mails revenus « non remis » : toutes les dix minutes, la base appelle `/api/agence/avis/retours`
  (jeton du point du jour, migration 052), qui lit les avis de non-remise dans la boîte d'envoi
  (`src/lib/mail-bounces.ts`, IMAP en lecture seule, mêmes identifiants que l'envoi) et marque la
  demande : enveloppe rouge et « adresse à corriger » dans la colonne « Avis », motif dans la fenêtre
  « Avis Google » et dans le tableau de bord.
- Le mail (`src/lib/review-request.ts`) mène à une page du site, `/avis/<identifiant>`, avec cinq
  étoiles. À 5 étoiles, la personne est conduite sur la fiche Google de l'agence. De 1 à 4, elle
  écrit un commentaire qui reste dans l'espace agence (fenêtre « Avis Google » de la vente).
- Chaque envoi est une ligne de `review_requests` (migration 048) ; la vente retient l'adresse, la
  date de la demande et la note donnée sur la page (colonne « Avis » : « demandé le … »,
  « 3/5 chez nous », « 5/5 → Google »). L'avis réellement publié sur Google se recopie comme avant.
- Deux réglages dans `agency_settings` : `avis_google_lien` (lien de la fiche Google où l'on
  publie un avis) et `avis_demande_active` (« oui » ouvre l'envoi aux commerciaux). Sans les
  deux, la fenêtre « Avis Google » ne propose pas l'envoi.
- Envoi d'essai : `GET /api/agence/avis/essai?to=a@b.fr` avec `Authorization: Bearer <RAPPORT_TOKEN>`
  envoie le mail à l'adresse donnée, avec un vrai lien ; la demande n'est rattachée à aucune
  vente (migration 049). Il fonctionne dès que le lien Google est réglé.
- Suivi (migration 050) : le mail porte une image invisible (`/api/avis/ouverture/<id>`) qui
  signale son ouverture, la page compte chaque ouverture du lien. Le tableau de bord affiche un
  bloc « Demandes d'avis par e-mail » : envois, mails ouverts, liens cliqués, notes données,
  5 étoiles, notes de 1 à 4, et le détail personne par personne (un commercial ne voit que les
  demandes de ses ventes). L'ouverture du mail est indicative.
- Note de 1 à 4 : l'agence est prévenue par e-mail, à la note puis au commentaire. Destinataires :
  réglage `avis_alerte_destinataires`, à défaut ceux du point du jour.
- Documents de vente au vendeur (migration 051) : le mail du vendeur porte toujours en pièces
  jointes le certificat de cession et la carte grise barrée, et rien d'autre. Garde-fou
  (`lib/vendor-documents.ts`), tout ou rien : chaque pièce doit être la pièce courante de sa case,
  lue par l'agent du Mac et reconnue par lui comme le bon document (une carte grise signalée non
  barrée est refusée), porter l'immatriculation de la vente, être au vert (conforme, ou contrôlée
  par un administrateur), et le fichier doit être le PDF déposé. Une seule réserve sur l'une des
  deux et rien ne part : pas de demande d'avis au vendeur sans ses documents (la fenêtre « Avis
  Google » dit alors ce qui bloque). L'acheteur ne reçoit jamais de pièce, sa demande d'avis ne
  dépend pas du dossier. Les pièces parties sont notées dans `review_requests.documents`.
  Essai : `…/essai?to=a@b.fr&party=vendor&sale=<id>&documents=1` (`&dry=1` : résultat du
  garde-fou sans envoi).
- Le mail nomme le véhicule par sa marque et son modèle seulement (`lib/vehicle-name.ts`), même
  quand la vente porte le titre complet de l'annonce.
- Une enveloppe verte dans la colonne « Avis » du tableau des ventes signale qu'un mail de
  demande est parti (au vendeur, à l'acheteur).
- Routes : `GET|POST /api/agence/avis` (espace agence), `POST /api/avis` (page publique).

## Plaquette PDF

Onglet **Plaquette PDF** du tableau (`leads.<domaine>/plaquette`) : on colle le lien d'une fiche
mandat mytransak, la plaquette de présentation du véhicule se télécharge, prête à être envoyée aux
acheteurs. Même chose depuis le terminal :

```bash
npm run plaquette -- "https://mytransak.transakauto.com/shop-montlucon-201/mandat/37906/details"
npm run plaquette -- <lien> plaquette.pdf --sans-agent   # sans appel à l'agent
```

**Contrôle technique et entretiens.** Les pièces déposées sur le mandat dans mytransak (onglet
Documents → « Documents déposés », rubriques « Contrôle technique » et « Entretiens / Frais récents »)
sont lues par l'agent, qui en fait un résumé sur une page « Contrôle technique & entretien » ajoutée
avant la page Garantie : résultat et validité du contrôle, interventions avec date, kilométrage,
travaux et montant. Les coordonnées (noms, adresses, e-mails, téléphones, immatriculation, VIN) ne
doivent jamais y figurer : l'agent reçoit la consigne et `sanitizeHistory()` (`src/lib/plaquette/content.ts`)
retire ensuite tout ce qui y ressemble. Les documents originaux ne sont pas joints au PDF.

### Agent sans frais : Claude Code sur le Mac de l'agence

L'agence ne veut pas payer d'API. L'agent rédacteur est donc Claude Code sur le Mac de l'agence,
couvert par l'abonnement, lancé en mode automatique (`claude -p`, binaire du CLI ou celui embarqué
par l'extension VS Code, voir `src/lib/plaquette/claude-code.ts`). Deux circuits :

- **Depuis le site** : l'onglet dépose une demande dans la table `plaquettes` (migration `008`,
  bucket de stockage `plaquettes`). Le service `scripts/plaquette-worker.mts` tourne sur le Mac,
  interroge `GET /api/board/plaquette/worker?action=claim` toutes les 15 s avec le jeton
  `PLAQUETTE_WORKER_TOKEN` (même valeur dans Vercel et dans `.env.local` du Mac), lit la fiche,
  prépare le dossier de travail, fait rédiger le contenu par Claude Code, met en page et dépose le
  PDF (`?action=done`). L'onglet affiche la file, l'état « agent connecté / hors ligne » et le
  bouton Télécharger (lien signé, une heure). Installation permanente sur le Mac :
  `bash scripts/install-worker.sh` (agent launchd `com.transakauto.plaquette-worker`, journal dans
  `plaquettes/worker.log`) ; retrait : `bash scripts/uninstall-worker.sh`. Test sans le site :
  `npm run plaquette:worker -- --une-fois <lien>`.
- **À la main dans Claude Code** : `/plaquette <lien mytransak>` (skill
  `~/.claude/skills/plaquette/SKILL.md`) enchaîne `--preparer`, la rédaction de `contenu.json`
  après lecture des planches-contact, puis `--contenu`.

Le bouton « Version rapide » de l'onglet reste produit par le site lui-même, sans agent : photos
dans l'ordre, sans légendes. Le dossier `plaquettes/` est ignoré par Git. Si le Mac est éteint,
les demandes attendent ; rien n'est perdu.

Deux règles valent pour toutes les demandes de plaquette — onglet du tableau des leads, fiche du
véhicule de l'espace agence, réponse automatique aux contacts des sites d'annonces
(`src/lib/plaquette/edition.ts`) :

- **Frais d'intermédiation** : ceux de l'annonce du véhicule (`listings.fees`), notés sur la demande
  (colonne `road_fees_eur`). Personne ne les saisit. Si l'annonce n'est pas connue du site, la
  plaquette reprend ceux de la fiche mytransak. En ligne de commande seulement : `--frais 300`.
- **Une édition par prix** : quand une plaquette existe déjà pour le véhicule, une nouvelle n'est
  faite que si le prix a baissé depuis la dernière édition (prix noté sur la demande, colonne
  `price_eur`, `supabase/migrations/054_plaquettes_prix.sql` ; pour les plaquettes plus anciennes, la
  dernière baisse relevée sur l'annonce). Sinon la demande est refusée et la plaquette existante est
  proposée ; la réponse automatique, elle, joint la plaquette existante.

Ce que fait la route `POST /api/board/plaquette` (`src/lib/plaquette/`) :

1. **Connexion à mytransak** (`mytransak-auth.ts`) par le bouton « Se connecter avec Seenaps » :
   SAML en HTTP pur, session gardée en mémoire et rouverte quand elle expire. Identifiants dans
   `MYTRANSAK_EMAIL` / `MYTRANSAK_PASSWORD`.
2. **Lecture des onglets** Informations, Photos et Équipements du mandat (`mytransak-scrape.ts`) :
   prix de vente, frais d'intermédiation, commercial, fiche véhicule, carte grise, photos dans
   l'ordre du reportage, options enregistrées et dotation Autorigin. Rien d'interne (prix net
   vendeur, marge, vendeur, VIN) ne sort du scraper vers le PDF.
3. **Photos** redimensionnées avec sharp (`photos.ts`) pour un PDF de 2 à 4 Mo.
4. **Agent** (`agent.ts`, Claude via `ANTHROPIC_API_KEY`) : regarde toutes les photos et les
   données, choisit les 4 photos « points forts », 6 extérieures et 6 intérieures, écrit les
   légendes, les 8 points forts et l'accroche, estime la valeur neuve. Sortie structurée (zod),
   revalidée dans `content.ts`. Sans clé ou en cas d'erreur, la plaquette sort quand même avec un
   contenu générique (photos dans l'ordre, sans légendes).
5. **Mise en page** (`pdf.ts`, @react-pdf/renderer, Poppins embarquée dans `src/assets/fonts`) :
   7 pages A4 — couverture noire avec la **première photo du reportage** (toujours elle), points
   forts, extérieur, intérieur, fiche technique et équipements, galerie complète, garantie et
   contact.

Règles de contenu voulues par l'agence : jamais le mot « obligatoires » à côté des frais
d'intermédiation ; mention « des erreurs peuvent se glisser dans ce document » en couverture et
dans les mentions légales ; aucune donnée calculée (pas de capacité de remorquage ni de charge
utile) ; grille de garantie **Standard** (690 / 890 / 1 290 €) ou **Haut de gamme** (990 / 1 290 /
1 890 €, pour les 4x4, plus de 14 CV fiscaux ou plus de 50 000 € neuf), le choix étant fait par
le code d'après la carte grise et l'estimation de l'agent (`decideWarranty`). Les tarifs et le
détail des frais vivent dans `src/lib/plaquette/content.ts`.

Variables à reporter dans Vercel : `MYTRANSAK_EMAIL`, `MYTRANSAK_PASSWORD`, `ANTHROPIC_API_KEY`
(facultatif : `PLAQUETTE_MODEL`). La route déclare `maxDuration = 300` ; si Vercel refuse cette
valeur au déploiement, la ramener à 60 dans `src/app/api/board/plaquette/route.ts`.

## Leads Meta (formulaires instantanés)

Les formulaires instantanés Facebook / Instagram ne passent pas par le site : le prospect ne le
visite jamais. Meta notifie `POST /api/meta/leads`, qui va chercher le contenu du lead sur l'API
Graph, l'enregistre et prévient l'agence par email — exactement comme une demande du site.

| Variable | Rôle |
| --- | --- |
| `META_APP_SECRET` | signe les notifications ; sans elle tout est refusé (401) |
| `META_VERIFY_TOKEN` | chaîne libre, à saisir à l'identique dans Meta lors de l'abonnement |
| `META_PAGE_ACCESS_TOKEN` | jeton de la Page, avec `leads_retrieval` et `pages_show_list` |

### Mise en route

1. developers.facebook.com → créer une application **Business**, y ajouter le produit
   **Webhooks** et **Connexion Facebook pour les entreprises**.
2. Webhooks → objet **Page** → URL de rappel `https://transakautomontlucon.com/api/meta/leads`,
   jeton de vérification = `META_VERIFY_TOKEN`, puis s'abonner au champ **leadgen**.
3. Générer un jeton d'accès de Page (permissions `leads_retrieval`, `pages_show_list`,
   `pages_manage_metadata`) et l'échanger contre un **jeton longue durée**.
4. Renseigner les trois variables en local et dans Vercel.

### Importer l'historique du Centre de prospects

Le webhook ne reçoit que les **nouveaux** leads. Les prospects déjà présents dans le Centre de
prospects se récupèrent une fois, avec :

```bash
node --env-file=.env.local scripts/import-meta-leads.mjs --dry   # compte sans écrire
node --env-file=.env.local scripts/import-meta-leads.mjs         # importe
```

Le script parcourt tous les formulaires de la Page, pagine les leads et les insère avec la même
correspondance de champs que la passerelle. Il est **rejouable** : un lead déjà importé est
ignoré grâce à la contrainte d'unicité sur `meta_lead_id`. La date d'origine (`created_time`) est
conservée, l'historique s'affiche donc au bon moment dans le kanban.

### Correspondance des champs

La passerelle reconnaît les questions par leur nom, en français comme en anglais : `full_name`,
`first_name`, `email`, `phone`, `city`, `post_code`, plus `marque`, `modèle`, `année`,
`immatriculation`, `kilométrage` et `informations complémentaires`.

Le formulaire en service pose « Marque de votre véhicule », « Modèle », « Immatriculation » et
« Informations complémentaires (kilométrage, frais à prévoir, options…) ». Ce dernier champ sert
deux fois : le premier nombre qu'il contient devient le kilométrage, et le texte entier est
conservé en commentaire — c'est souvent là que se trouvent les frais à prévoir.

Les caractéristiques absentes restent vides — la migration
[`003_meta_leads.sql`](supabase/migrations/003_meta_leads.sql) les a rendues facultatives.
Le type de demande est déduit du nom du formulaire : « reprise » ou « rachat » dans le titre
donne une demande de reprise, sinon une estimation.

Un lead Meta porte `meta_lead_id`, sous contrainte d'unicité : Meta rejoue les événements non
acquittés, et un même lead ne peut donc pas être inséré deux fois.

### Origine dans le tableau

Chaque fiche du kanban affiche d'où vient la demande — **Meta**, **Google Ads** ou **Site** —
déduite de `meta_lead_id`, puis des paramètres `fbclid` / `gclid` / `utm_source` captés dans
l'URL pour les demandes du site.

## Mise en ligne — reste à faire

Le site est complet et fonctionnel en local. Avant la mise en production :

- [ ] **Domaine** — réserver `transakautomontlucon.com` (valeur par défaut dans
      `next.config.ts`, `.env.local` et l'image de partage). Si un autre domaine est retenu, le
      corriger à ces trois endroits.
- [ ] **SMTP** — créer une boîte propre à l'agence et renseigner `SMTP_*`, `LEADS_NOTIFY_TO` et
      `LEADS_NOTIFY_FROM`. Les identifiants de Metz ne sont volontairement pas repris ici.
      Vérifier avec `npm run test:mail`.
- [ ] **Déploiement** — `npx vercel` puis `npx vercel --yes --prod`, et reporter les variables
      d'environnement dans Vercel → Settings → Environment Variables.
- [ ] **Indexation** — passer `NEXT_PUBLIC_NOINDEX` à `false` une fois le domaine en ligne, puis
      soumettre le sitemap dans Google Search Console.
- [ ] **Google Ads** — créer un compte propre à l'agence, renseigner `NEXT_PUBLIC_GOOGLE_ADS_ID`
      et `NEXT_PUBLIC_ADS_CONVERSION_LABEL` (conversion « Demande envoyée » sur `/merci`).
      Ne pas réutiliser le compte de Metz : les conversions des deux sites se mélangeraient.
- [ ] **Fiche Google Business Profile** — la cohérence nom / adresse / téléphone avec
      `src/lib/site.ts` pèse lourd sur le référencement local.

## Note de dev

`npm run dev` et `next build` ne partagent pas le même dossier de sortie : un build de
vérification se lance avec `NEXT_DIST_DIR=.next-build npx next build`, sinon il écrase le `.next`
du serveur de dev qui répond alors en 500.
