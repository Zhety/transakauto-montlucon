import { NextResponse } from 'next/server'
import { rdvSchema } from '@/lib/rdv'
import { availableDays, bookAppointment } from '@/lib/rdv-server'
import { SITE } from '@/lib/site'

export const runtime = 'nodejs'
export const dynamic = 'force-dynamic'

const noStore = { 'Cache-Control': 'no-store' }

/** Créneaux encore libres pour un rendez-vous d'estimation à l'agence. */
export async function GET() {
  try {
    // `agenda` : « google » quand les plages occupées de l'agenda de l'agence sont prises en compte, « erreur » s'il n'a pas répondu, « aucun » s'il n'est pas branché.
    const { days, calendar } = await availableDays()
    return NextResponse.json({ ok: true, days, agenda: calendar }, { headers: noStore })
  } catch (error) {
    console.error('[rdv] calcul des créneaux échoué', error)
    return NextResponse.json({ ok: false, errors: [`Les créneaux ne s'affichent pas pour le moment. Appelez l'agence au ${SITE.phoneDisplay}.`] }, { status: 500, headers: noStore })
  }
}

/** Réserve un créneau. 409 si le créneau n'est plus libre : la réponse porte les créneaux à jour. */
export async function POST(request: Request) {
  let body: unknown
  try {
    body = await request.json()
  } catch {
    return NextResponse.json({ ok: false, errors: ['Requête invalide'] }, { status: 400 })
  }

  const parsed = rdvSchema.safeParse(body)
  if (!parsed.success) return NextResponse.json({ ok: false, errors: parsed.error.issues.map((issue) => issue.message) }, { status: 422 })

  // Robot : on répond « ok » pour ne pas lui indiquer ce qui l'a démasqué.
  if (parsed.data.website) return NextResponse.json({ ok: true })

  try {
    const result = await bookAppointment(parsed.data)
    if (!result.ok) {
      const { days } = await availableDays().catch(() => ({ days: [] }))
      const message = result.reason === 'pris' ? "Ce créneau vient d'être pris. Choisissez-en un autre." : "Ce créneau n'est plus proposé. Choisissez-en un autre."
      return NextResponse.json({ ok: false, errors: [message], days }, { status: 409, headers: noStore })
    }
    return NextResponse.json({ ok: true, startsAt: result.startsAt }, { headers: noStore })
  } catch (error) {
    console.error('[rdv] réservation échouée', error)
    return NextResponse.json({ ok: false, errors: [`La réservation a échoué. Appelez l'agence au ${SITE.phoneDisplay}.`] }, { status: 500 })
  }
}
