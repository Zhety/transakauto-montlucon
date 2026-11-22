import { redirect } from 'next/navigation'
import { GoogleLogin } from '@/components/agence/google-login'
import { LoginForm } from '@/components/agence/login-form'
import { currentAgencyBase, getAgencySession } from '@/lib/agency-auth'
import { agencyHref } from '@/lib/agency-path'
import { isSupabaseConfigured } from '@/lib/supabase'

export const dynamic = 'force-dynamic'

export default async function AgencyLoginPage({
  searchParams,
}: {
  searchParams: Promise<{ erreur?: string }>
}) {
  const base = await currentAgencyBase()
  const session = await getAgencySession()
  if (session.status !== 'anonymous') redirect(agencyHref(base, ''))

  const { erreur } = await searchParams

  return (
    <div className="mx-auto flex min-h-screen max-w-md flex-col justify-center px-5 py-16">
      <div className="mb-8 text-center">
        <div className="flex items-baseline justify-center gap-1">
          <span className="text-[19px] font-semibold tracking-[0.18em]">TRANSAK</span>
          <span className="text-[19px] font-light tracking-[0.18em] text-accent">AUTO</span>
        </div>
        <h1 className="mt-4 text-2xl font-semibold tracking-tight">Espace agence</h1>
        <p className="mt-2 text-sm text-muted">Ventes, commissions et pilotage de l&apos;agence de Montluçon.</p>
      </div>

      {isSupabaseConfigured ? (
        <div className="rounded-2xl border border-line bg-card p-6 shadow-sm">
          <LoginForm base={base} />
          <div className="my-5 flex items-center gap-3 text-xs uppercase tracking-wide text-muted">
            <span className="h-px flex-1 bg-line" />
            ou
            <span className="h-px flex-1 bg-line" />
          </div>
          <GoogleLogin error={erreur ?? null} />
        </div>
      ) : (
        <div className="rounded-2xl border border-line bg-card p-6 text-sm leading-relaxed text-graphite">
          L&apos;espace agence n&apos;est pas encore relié à sa base de données. Renseignez
          <code className="mx-1 rounded bg-paper px-1.5 py-0.5 text-xs">NEXT_PUBLIC_SUPABASE_URL</code> et
          <code className="mx-1 rounded bg-paper px-1.5 py-0.5 text-xs">NEXT_PUBLIC_SUPABASE_ANON_KEY</code>
          dans l&apos;environnement, puis redéployez.
        </div>
      )}
    </div>
  )
}
