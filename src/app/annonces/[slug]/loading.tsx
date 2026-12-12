/** Squelette affiché dès le clic sur une carte, le temps que la fiche arrive. */
export default function ListingLoading() {
  return (
    <section className="bg-ink text-white" aria-busy>
      <div className="mx-auto grid max-w-7xl gap-8 px-5 py-10 lg:grid-cols-2 lg:items-center lg:py-14">
        <div className="animate-pulse">
          <div className="h-3 w-24 rounded bg-white/20" />
          <div className="mt-4 h-8 w-3/4 rounded bg-white/25" />
          <div className="mt-3 h-5 w-1/2 rounded bg-white/15" />
          <div className="mt-6 h-10 w-40 rounded bg-white/25" />
          <div className="mt-7 space-y-2">
            <div className="h-3 w-56 rounded bg-white/15" />
            <div className="h-3 w-44 rounded bg-white/15" />
            <div className="h-3 w-36 rounded bg-white/15" />
          </div>
          <div className="mt-7 flex gap-3">
            <div className="h-11 w-40 rounded-full bg-white/25" />
            <div className="h-11 w-40 rounded-full bg-white/10" />
          </div>
        </div>
        <div className="animate-pulse">
          <div className="aspect-[4/3] w-full rounded-2xl bg-white/10" />
          <div className="mt-3 grid grid-cols-5 gap-2">
            {Array.from({ length: 5 }).map((_, index) => (
              <div key={index} className="aspect-[4/3] rounded-lg bg-white/10" />
            ))}
          </div>
        </div>
      </div>
    </section>
  )
}
