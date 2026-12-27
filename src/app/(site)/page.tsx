import type { Metadata } from 'next'
import Link from 'next/link'
import { CtaBanner } from '@/components/cta-banner'
import { FaqList } from '@/components/faq-list'
import { JsonLd } from '@/components/json-ld'
import { RdvBooking } from '@/components/rdv-booking'
import { CITY_PAGES, PAGE_LINKS } from '@/lib/landing-pages'
import { AGENCY_ID, MAPS_URL, faqJsonLd, pageMetadata } from '@/lib/seo'
import { SITE, SITE_AREAS } from '@/lib/site'

export const metadata: Metadata = pageMetadata({
  title: "Vendre sa voiture à Montluçon et dans l'Allier | Transakauto",
  description:
    'Estimation gratuite sous 24h, annonce, visites et paiement sécurisé : nous vendons votre voiture à votre place. Montluçon, Allier, Cher et Creuse.',
  path: '/',
})

/** Villes de la zone qui ont leur propre page. */
const CITY_LINKS = new Map(CITY_PAGES.map((page) => [page.places?.[0], `/${page.slug}`]))

const STATS = [
  { value: '24h', label: 'Réponse à votre demande' },
  { value: '0 €', label: "Frais tant que le véhicule n'est pas vendu" },
  { value: '22 j', label: 'Délai de vente moyen' },
  { value: '03 · 18 · 23', label: 'Allier, Cher et Creuse' },
]

const PROCESS = [
  {
    title: 'Vous décrivez votre véhicule',
    body: "Marque, modèle, année, kilométrage, état : deux minutes suffisent, en ligne et sans engagement.",
  },
  {
    title: 'Nous estimons sa valeur réelle',
    body: "Nous croisons les cotes du marché et les ventes réelles de la région pour fixer un prix atteignable, pas un prix de vitrine.",
  },
  {
    title: 'Nous vendons à votre place',
    body: "Photos, annonce diffusée sur les grandes plateformes, appels filtrés, visites et essais : nous gérons tout, vous gardez votre voiture.",
  },
  {
    title: 'Vous êtes payé, en sécurité',
    body: "Vérification de l'acheteur, paiement contrôlé, carte grise, certificat de non-gage et procès-verbal de livraison : le dossier est complet.",
  },
]

const REASONS = [
  {
    title: 'Le prix du particulier, le service du pro',
    body: "Une reprise en concession vous coûte souvent plusieurs milliers d'euros. Nous visons le prix du marché entre particuliers, sans que vous ayez à gérer la vente.",
  },
  {
    title: 'Zéro rendez-vous fantôme',
    body: "Nous filtrons les curieux, les négociateurs agressifs et les arnaques. Vous ne rencontrez que des acheteurs sérieux et solvables.",
  },
  {
    title: 'Aucun risque de paiement',
    body: "Chèque de banque falsifié, virement annulé, faux acheteur : nous vérifions les fonds avant de vous remettre les clés.",
  },
  {
    title: 'Administratif pris en charge',
    body: "Déclaration de cession, code de cession, certificat de situation administrative : tout est fait dans les règles et dans les délais.",
  },
  {
    title: 'Vous restez propriétaire',
    body: "Contrairement à un dépôt-vente classique, votre voiture reste chez vous et vous continuez à l'utiliser jusqu'à la vente.",
  },
  {
    title: 'Une reprise immédiate si vous êtes pressé',
    body: "Besoin de vendre vite ? Nous vous faisons une proposition de rachat ferme, avec paiement rapide.",
  },
]

const COMPARISON = [
  ['Fixer le bon prix', 'Au feeling, souvent trop haut ou trop bas', 'Étude de marché locale et cote réelle'],
  ['Annonce et photos', 'À votre charge, sur une seule plateforme', 'Reportage photo et diffusion multi-plateformes'],
  ['Appels et visites', 'Jour et nuit, y compris les curieux', 'Filtrés et gérés par votre conseiller'],
  ['Essais du véhicule', 'Avec un inconnu, sans garantie', 'Acheteur vérifié, accompagnement assuré'],
  ['Sécurité du paiement', 'Risque de fraude à votre charge', 'Fonds contrôlés avant remise des clés'],
  ['Démarches administratives', 'À vous de tout faire', 'Dossier complet réalisé par nos soins'],
]

const FAQ = [
  {
    q: "Combien coûte le service ?",
    a: "L'estimation est gratuite et sans engagement. Notre rémunération est une commission fixée en accord avec le vendeur, prélevée uniquement le jour de la vente. Si votre véhicule n'est pas vendu, vous ne payez rien.",
  },
  {
    q: "Quelle est la différence entre une estimation et une reprise ?",
    a: "L'estimation vous donne la valeur de vente de votre véhicule sur le marché : c'est le point de départ d'une vente accompagnée. La reprise est une offre de rachat ferme, plus rapide, avec un paiement à la clé — le montant est en général un peu inférieur au prix d'une vente à particulier.",
  },
  {
    q: "Combien de temps prend la vente ?",
    a: "22 jours en moyenne pour un véhicule correctement positionné. En cas de reprise, la transaction peut être bouclée en quelques jours.",
  },
  {
    q: "Puis-je vendre un véhicule encore sous crédit ou en LOA ?",
    a: "Oui, et c'est une de nos spécialités : nous gérons parfaitement les véhicules en crédit, LOA ou leasing. Nous calculons le solde restant dû avec votre organisme de financement et l'intégrons à la transaction — vous encaissez la différence.",
  },
  {
    q: "Quels documents dois-je prévoir ?",
    a: "La carte grise à votre nom, votre pièce d'identité, le dernier contrôle technique de moins de six mois, le carnet d'entretien et les doubles des clés. Nous nous chargeons du certificat de situation administrative.",
  },
  {
    q: "Quelle différence avec un dépôt-vente ?",
    a: "Comme un dépôt-vente, nous vendons votre voiture à votre place. Mais elle reste chez vous : vous continuez à l'utiliser jusqu'à la vente, et vous ne payez rien si elle n'est pas vendue.",
  },
  {
    q: "Intervenez-vous en dehors de Montluçon ?",
    a: "Oui. Nous accompagnons les vendeurs de Montluçon et de son agglomération, mais aussi de Commentry, Néris-les-Bains, Saint-Amand-Montrond, Guéret et plus largement de l'Allier, du Cher et de la Creuse. La demande et l'estimation se font à distance.",
  },
  {
    q: "Mon véhicule est ancien ou a beaucoup de kilomètres, est-ce un problème ?",
    a: "Non. Nous traitons tous les véhicules en état de rouler, du petit citadin au véhicule haut de gamme, y compris ceux à fort kilométrage. Le prix est simplement ajusté en conséquence. En revanche, nous ne reprenons pas les véhicules en panne ou immobilisés.",
  },
]

export default function HomePage() {
  return (
    <>
      {/* Hero */}
      <section className="relative overflow-hidden bg-ink text-white">
        <div
          aria-hidden
          className="pointer-events-none absolute -right-40 -top-40 size-[560px] rounded-full bg-accent/15 blur-3xl"
        />
        <div className="relative mx-auto grid max-w-6xl gap-10 px-5 pb-20 pt-10 sm:pb-28 sm:pt-12 lg:grid-cols-[minmax(0,1fr)_23.5rem] lg:items-start lg:gap-12">
          <div className="min-w-0">
          <p className="inline-flex items-center gap-2 rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-medium uppercase tracking-[0.16em] text-white/70">
            <span className="size-1.5 rounded-full bg-accent" />
            Agence d&apos;intermédiation automobile · Montluçon
          </p>

          <h1 className="mt-7 max-w-3xl text-4xl font-semibold leading-[1.08] tracking-tight sm:text-6xl lg:text-5xl xl:text-6xl">
            Vendez votre voiture à Montluçon au <span className="text-accent">meilleur prix</span>, sans en gérer une
            seule étape.
          </h1>

          <p className="mt-6 max-w-2xl text-lg leading-relaxed text-white/70">
            Nous estimons votre véhicule, le mettons en vente, filtrons les acheteurs et sécurisons le paiement. Vous
            gardez votre voiture jusqu&apos;au dernier jour, et vous encaissez le prix d&apos;une vente entre
            particuliers.
          </p>

          <div className="mt-9 flex flex-col gap-3 sm:flex-row">
            <Link
              href="/estimation"
              className="inline-flex items-center justify-center rounded-full bg-accent px-7 py-3.5 text-sm font-semibold text-white transition-transform hover:-translate-y-px"
            >
              Estimer ma voiture gratuitement
            </Link>
            <Link
              href="/reprise"
              className="inline-flex items-center justify-center rounded-full border border-white/25 px-7 py-3.5 text-sm font-semibold text-white transition-colors hover:border-white"
            >
              Demander une reprise
            </Link>
            {/* Sur téléphone et tablette, le bloc de rendez-vous est plus bas dans la page : ce bouton y mène. */}
            <a
              href="#rdv"
              className="inline-flex items-center justify-center rounded-full border border-white/25 px-7 py-3.5 text-sm font-semibold text-white transition-colors hover:border-white lg:hidden"
            >
              Prendre RDV à l&apos;agence
            </a>
          </div>

          <p className="mt-5 text-sm text-white/50">
            Réponse sous 24h ouvrées · Sans engagement · Ou appelez-nous au{' '}
            <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} className="whitespace-nowrap text-white underline underline-offset-4">
              {SITE.phoneDisplay}
            </a>
          </p>
          </div>

          {/* Test : prise de rendez-vous d'estimation, reliée à l'agenda de l'agence. */}
          <RdvBooking />
        </div>

        <div className="relative border-t border-white/10">
          <dl className="mx-auto grid max-w-6xl grid-cols-2 gap-px px-5 sm:grid-cols-4">
            {STATS.map((stat) => (
              <div key={stat.label} className="py-7 sm:py-8">
                <dt className="text-2xl font-semibold text-accent sm:text-3xl">{stat.value}</dt>
                <dd className="mt-1.5 text-sm text-white/60">{stat.label}</dd>
              </div>
            ))}
          </dl>
        </div>
      </section>

      {/* Services */}
      <section id="services" className="mx-auto max-w-6xl scroll-mt-20 px-5 py-20 sm:py-24">
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">
          Deux façons de vendre, une seule exigence : le meilleur prix pour vous.
        </h2>

        <div className="mt-12 grid gap-5 lg:grid-cols-2">
          <article className="flex flex-col rounded-2xl border border-line bg-card p-7 shadow-sm">
            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-accent-ink">Le plus demandé</span>
            <h3 className="mt-3 text-2xl font-semibold tracking-tight">Estimation et vente accompagnée</h3>
            <p className="mt-3 text-[15px] leading-relaxed text-graphite">
              Vous voulez savoir ce que vaut réellement votre véhicule et le vendre au prix du marché. Nous établissons
              une estimation détaillée, puis nous prenons la vente en charge de A à Z.
            </p>
            <ul className="mt-6 space-y-2.5 text-[15px] text-graphite">
              {[
                'Estimation gratuite sous 24h',
                'Reportage photo et annonce professionnelle',
                'Diffusion sur les grandes plateformes',
                'Visites, essais et négociation gérés',
                'Commission uniquement en cas de vente',
              ].map((item) => (
                <li key={item} className="flex gap-3">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-accent" />
                  {item}
                </li>
              ))}
            </ul>
            <Link
              href="/estimation"
              className="mt-8 inline-flex w-fit items-center justify-center rounded-full bg-ink px-6 py-3 text-sm font-semibold text-white transition-transform hover:-translate-y-px"
            >
              Demander mon estimation
            </Link>
          </article>

          <article className="flex flex-col rounded-2xl border border-line bg-card p-7 shadow-sm">
            <span className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Le plus rapide</span>
            <h3 className="mt-3 text-2xl font-semibold tracking-tight">Reprise et rachat de votre véhicule</h3>
            <p className="mt-3 text-[15px] leading-relaxed text-graphite">
              Vous avez besoin de vendre vite, de financer un autre véhicule ou de solder un crédit. Nous vous faisons
              une proposition de reprise ferme, sans attendre de trouver un acheteur.
            </p>
            <ul className="mt-6 space-y-2.5 text-[15px] text-graphite">
              {[
                'Proposition de rachat sous 24h',
                'Toutes marques, tout kilométrage, véhicule en état de rouler',
                'Crédit, LOA ou leasing en cours pris en charge',
                'Paiement rapide et sécurisé',
                'Démarches administratives incluses',
              ].map((item) => (
                <li key={item} className="flex gap-3">
                  <span aria-hidden className="mt-2 size-1.5 shrink-0 rounded-full bg-ink/25" />
                  {item}
                </li>
              ))}
            </ul>
            <Link
              href="/reprise"
              className="mt-8 inline-flex w-fit items-center justify-center rounded-full border border-ink px-6 py-3 text-sm font-semibold text-ink transition-transform hover:-translate-y-px"
            >
              Demander une reprise
            </Link>
          </article>
        </div>

        <div className="mt-5 grid gap-5 sm:grid-cols-2">
          {[
            '/vendre-sa-voiture-rapidement-montlucon',
            '/depot-vente-voiture-montlucon',
            '/vendre-voiture-credit-loa-montlucon',
            '/voiture-occasion-montlucon',
          ].map((path) => (
            <Link
              key={path}
              href={path}
              className="group rounded-2xl border border-line bg-card p-6 transition-colors hover:border-ink"
            >
              <span className="text-[17px] font-semibold tracking-tight group-hover:text-accent-ink">
                {PAGE_LINKS[path].label} →
              </span>
              <span className="mt-1.5 block text-[15px] leading-relaxed text-graphite">{PAGE_LINKS[path].hint}</span>
            </Link>
          ))}
        </div>
      </section>

      {/* Process */}
      <section id="process" className="scroll-mt-20 border-y border-line bg-card">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:py-24">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">
            Comment ça marche
          </h2>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-graphite">
            Quatre étapes, et une seule chose à faire de votre côté : nous décrire votre véhicule.
          </p>

          <ol className="mt-12 grid gap-8 sm:grid-cols-2 lg:grid-cols-4">
            {PROCESS.map((item, index) => (
              <li key={item.title}>
                <div className="flex size-10 items-center justify-center rounded-full bg-ink text-sm font-semibold text-accent">
                  {index + 1}
                </div>
                <h3 className="mt-5 text-lg font-semibold tracking-tight">{item.title}</h3>
                <p className="mt-2.5 text-[15px] leading-relaxed text-graphite">{item.body}</p>
              </li>
            ))}
          </ol>
        </div>
      </section>

      {/* Pourquoi nous */}
      <section className="mx-auto max-w-6xl px-5 py-20 sm:py-24">
        <h2 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">
          Pourquoi passer par {SITE.name}
        </h2>

        <div className="mt-12 grid gap-x-10 gap-y-9 sm:grid-cols-2 lg:grid-cols-3">
          {REASONS.map((reason) => (
            <article key={reason.title}>
              <h3 className="text-lg font-semibold tracking-tight">{reason.title}</h3>
              <p className="mt-2.5 text-[15px] leading-relaxed text-graphite">{reason.body}</p>
            </article>
          ))}
        </div>
      </section>

      {/* Comparatif */}
      <section className="border-y border-line bg-card">
        <div className="mx-auto max-w-6xl px-5 py-20 sm:py-24">
          <h2 className="max-w-2xl text-3xl font-semibold tracking-tight sm:text-4xl">
            Vendre seul, ou nous laisser faire
          </h2>

          <div className="mt-10 overflow-x-auto">
            <table className="w-full min-w-[640px] border-collapse text-left">
              <thead>
                <tr className="border-b border-line text-sm uppercase tracking-[0.12em] text-muted">
                  <th scope="col" className="py-4 pr-6 font-medium">Étape</th>
                  <th scope="col" className="py-4 pr-6 font-medium">Vente entre particuliers</th>
                  <th scope="col" className="py-4 font-medium text-ink">Avec {SITE.name}</th>
                </tr>
              </thead>
              <tbody>
                {COMPARISON.map(([step, alone, withUs]) => (
                  <tr key={step} className="border-b border-line/70 align-top">
                    <th scope="row" className="py-4 pr-6 text-[15px] font-medium">{step}</th>
                    <td className="py-4 pr-6 text-[15px] text-muted">{alone}</td>
                    <td className="py-4 text-[15px] font-medium text-ink">{withUs}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </section>

      {/* Zone */}
      <section className="mx-auto max-w-6xl px-5 py-20 sm:py-24">
        <div className="rounded-2xl border border-line bg-card p-8 sm:p-12">
          <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Une agence locale, de Montluçon à Guéret</h2>
          <p className="mt-4 max-w-2xl text-[15px] leading-relaxed text-graphite">
            Nous connaissons le marché bourbonnais : ce qui se vend vite, ce qui se négocie, et à quel prix. Nous
            intervenons dans tout l&apos;Allier (03), le Cher (18), la Creuse (23) et le nord du Puy-de-Dôme (63), à
            domicile ou à l&apos;agence.
          </p>
          <div className="mt-8 space-y-5">
            {SITE.areaGroups.map((group) => (
              <div key={group.label}>
                <p className="text-xs font-semibold uppercase tracking-[0.2em] text-muted">{group.label}</p>
                <div className="mt-2 flex flex-wrap gap-2">
                  {group.towns.map((area) => {
                    const href = CITY_LINKS.get(area)
                    return href ? (
                      <Link
                        key={area}
                        href={href}
                        className="rounded-full border border-ink px-4 py-1.5 text-sm font-medium text-ink transition-colors hover:bg-ink hover:text-white"
                      >
                        {area}
                      </Link>
                    ) : (
                      <span key={area} className="rounded-full border border-line px-4 py-1.5 text-sm text-graphite">
                        {area}
                      </span>
                    )
                  })}
                </div>
              </div>
            ))}
          </div>

          <div className="mt-10 grid gap-6 border-t border-line pt-8 sm:grid-cols-3">
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-[0.12em] text-graphite">Nous trouver</h3>
              <p className="mt-2 text-[15px] leading-relaxed">
                {SITE.address.street}
                <br />
                {SITE.address.postalCode} {SITE.address.city}
              </p>
              <a
                href={MAPS_URL}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-2 inline-flex text-sm font-medium text-accent-ink underline underline-offset-4"
              >
                Itinéraire vers l&apos;agence
              </a>
            </div>
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-[0.12em] text-graphite">Horaires</h3>
              <p className="mt-2 text-[15px] leading-relaxed">{SITE.hours}</p>
            </div>
            <div>
              <h3 className="text-sm font-semibold uppercase tracking-[0.12em] text-graphite">Téléphone</h3>
              <a href={`tel:${SITE.phone.replace(/\s/g, '')}`} className="mt-2 block text-[15px] font-medium">
                {SITE.phoneDisplay}
              </a>
            </div>
          </div>
        </div>
      </section>

      {/* FAQ */}
      <section id="faq" className="mx-auto max-w-3xl scroll-mt-20 px-5 pb-20 sm:pb-24">
        <h2 className="text-3xl font-semibold tracking-tight sm:text-4xl">Questions fréquentes</h2>

        <FaqList items={FAQ} />
      </section>

      <CtaBanner />

      {/* Données structurées : fiche établissement + FAQ dépliable dans Google. */}
      <JsonLd
        data={{
          '@graph': [
            {
              '@type': 'AutoDealer',
              '@id': AGENCY_ID,
              name: SITE.name,
              legalName: SITE.legalName,
              url: SITE.url,
              telephone: SITE.phone,
              email: SITE.email,
              logo: `${SITE.url}/logo-transakauto-montlucon.png`,
              image: `${SITE.url}/opengraph-image`,
              brand: { '@type': 'Brand', name: 'Transakauto' },
              priceRange: 'Commission au succès',
              description:
                "Agence d'intermédiation automobile : estimation, vente accompagnée et reprise de véhicules d'occasion à Montluçon, Saint-Amand-Montrond, Guéret et dans l'Allier.",
              address: {
                '@type': 'PostalAddress',
                streetAddress: SITE.address.street,
                postalCode: SITE.address.postalCode,
                addressLocality: SITE.address.city,
                addressRegion: 'Auvergne-Rhône-Alpes',
                addressCountry: 'FR',
              },
              geo: { '@type': 'GeoCoordinates', latitude: SITE.geo.latitude, longitude: SITE.geo.longitude },
              hasMap: MAPS_URL,
              sameAs: SITE.profiles,
              openingHoursSpecification: [
                {
                  '@type': 'OpeningHoursSpecification',
                  dayOfWeek: ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
                  opens: '10:00',
                  closes: '19:00',
                },
              ],
              areaServed: SITE_AREAS.map((area) => ({ '@type': 'Place', name: area })),
              makesOffer: [
                {
                  '@type': 'Offer',
                  name: "Estimation gratuite d'un véhicule d'occasion",
                  url: `${SITE.url}/estimation`,
                  price: '0',
                  priceCurrency: 'EUR',
                },
                {
                  '@type': 'Offer',
                  name: "Reprise et rachat d'un véhicule d'occasion",
                  url: `${SITE.url}/reprise`,
                },
              ],
            },
            {
              '@type': 'WebSite',
              '@id': `${SITE.url}/#site`,
              url: SITE.url,
              name: SITE.name,
              inLanguage: 'fr-FR',
              publisher: { '@id': AGENCY_ID },
            },
            faqJsonLd(FAQ, '/'),
          ],
        }}
      />
    </>
  )
}
