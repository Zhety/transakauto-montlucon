import Link from 'next/link'
import type { ListingFilters } from '@/lib/listings'

const selectClass =
  'select-chevron h-11 w-full rounded-full border border-line bg-white pl-4 text-sm text-ink outline-none focus:border-accent focus:ring-2 focus:ring-accent/20'

const PRICE_STEPS = [5000, 10000, 15000, 20000, 30000, 50000, 80000]

/**
 * Filtres de la liste : un formulaire GET classique, lu par la page serveur.
 * Pas de JavaScript nécessaire ; le bouton « Filtrer » recharge la page.
 */
export function ListingFilters({
  filters,
  brands,
  energies,
  transmissions,
  active,
}: {
  filters: ListingFilters
  brands: string[]
  energies: string[]
  transmissions: string[]
  active: boolean
}) {
  return (
    <form method="get" action="/" className="grid gap-2 sm:grid-cols-2 lg:grid-cols-6" aria-label="Filtrer les annonces">
      <label className="sr-only" htmlFor="f-marque">
        Marque
      </label>
      <select id="f-marque" name="marque" defaultValue={filters.brand ?? ''} className={selectClass}>
        <option value="">Toutes les marques</option>
        {brands.map((brand) => (
          <option key={brand} value={brand}>
            {brand}
          </option>
        ))}
      </select>

      <label className="sr-only" htmlFor="f-energie">
        Énergie
      </label>
      <select id="f-energie" name="energie" defaultValue={filters.energy ?? ''} className={selectClass}>
        <option value="">Toutes énergies</option>
        {energies.map((energy) => (
          <option key={energy} value={energy}>
            {energy}
          </option>
        ))}
      </select>

      <label className="sr-only" htmlFor="f-boite">
        Transmission
      </label>
      <select id="f-boite" name="boite" defaultValue={filters.transmission ?? ''} className={selectClass}>
        <option value="">Toutes boîtes</option>
        {transmissions.map((transmission) => (
          <option key={transmission} value={transmission}>
            {transmission}
          </option>
        ))}
      </select>

      <label className="sr-only" htmlFor="f-prix">
        Prix maximum
      </label>
      <select id="f-prix" name="prix" defaultValue={filters.priceMax ? String(filters.priceMax) : ''} className={selectClass}>
        <option value="">Tous les prix</option>
        {PRICE_STEPS.map((step) => (
          <option key={step} value={step}>
            Jusqu&apos;à {step.toLocaleString('fr-FR')} €
          </option>
        ))}
      </select>

      <label className="sr-only" htmlFor="f-tri">
        Trier
      </label>
      <select id="f-tri" name="tri" defaultValue={filters.order ?? 'recent'} className={selectClass}>
        <option value="recent">Les plus récentes</option>
        <option value="asc">Prix croissant</option>
        <option value="desc">Prix décroissant</option>
        <option value="km">Kilométrage croissant</option>
      </select>

      <div className="flex gap-2">
        <button
          type="submit"
          className="h-11 flex-1 rounded-full bg-ink px-5 text-sm font-semibold text-white transition-colors hover:bg-ink-soft"
        >
          Filtrer
        </button>
        {active && (
          <Link
            href="/"
            className="inline-flex h-11 items-center rounded-full border border-line bg-white px-4 text-sm text-graphite hover:border-ink"
          >
            Effacer
          </Link>
        )}
      </div>
    </form>
  )
}
