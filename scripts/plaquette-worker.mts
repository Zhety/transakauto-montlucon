/**
 * Service « plaquettes » du Mac de l'agence.
 *
 * Interroge le site (leads.transakautomontlucon.com) toutes les quelques
 * secondes : dès qu'une demande de plaquette attend, il lit la fiche mytransak,
 * prépare le dossier de travail, fait rédiger le contenu par Claude Code
 * (abonnement, pas de clé API), met en page le PDF et le dépose sur le site.
 *
 * Depuis la 1.1.0, il tient aussi à jour l'historique d'entretien des
 * véhicules du stock (onglet « Véhicules » de l'espace agence) : il retrouve le
 * mandat mytransak de chaque VO, lit les pièces déposées (contrôle technique,
 * scans « ENTRETIEN ») avec Claude Code et renvoie le résumé au site. Tout se
 * passe sur ce Mac ; le serveur ne fait que distribuer et ranger.
 *
 *   npm run plaquette:worker                  service permanent (installé par scripts/install-worker.sh)
 *   npm run plaquette:worker -- --une-fois <lien mytransak> [--frais 300]   un seul traitement, PDF écrit en local, sans le site
 *   npm run plaquette:worker -- --historique <VO…>   lit l'historique d'un véhicule et l'affiche, sans le site
 *
 * .env.local : MYTRANSAK_EMAIL, MYTRANSAK_PASSWORD, PLAQUETTE_WORKER_TOKEN,
 * PLAQUETTE_SITE_URL (défaut : https://leads.transakautomontlucon.com),
 * CLAUDE_BIN (facultatif), PLAQUETTE_CLAUDE_MODEL (facultatif).
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { buildPlaquette, filenameFor, loadDossier, slug, type AgentKind, type LoadedDossier } from '../src/lib/plaquette/build'
import { writeContentWithClaudeCode } from '../src/lib/plaquette/claude-code'
import { DEFAULT_SHOP, collectMandateHistory, findMandateByRef, mandateUrl } from '../src/lib/plaquette/history'
import { PlaquetteError } from '../src/lib/plaquette/types'
import { prepareWorkDir } from '../src/lib/plaquette/workdir'

const VERSION = '1.2.0'
const SITE = (process.env.PLAQUETTE_SITE_URL ?? 'https://leads.transakautomontlucon.com').replace(/\/$/, '')
const TOKEN = process.env.PLAQUETTE_WORKER_TOKEN ?? ''
const POLL_MS = Number(process.env.PLAQUETTE_POLL_MS ?? 15_000)
const WORK_ROOT = path.resolve('plaquettes')
const HISTORY_ROOT = path.resolve('plaquettes', 'historiques')

const stamp = () => new Date().toISOString().slice(11, 19)
const log = (message: string) => console.log(`${stamp()} ${message}`)

interface Produced {
  pdf: Buffer
  filename: string
  ref: string
  title: string
  agent: AgentKind | 'generique'
  note: string | null
  /** Commercial du mandat (« Votre conseiller »), pour compter la plaquette à son nom. */
  commercial: string | null
}

/** Fiche → dossier de travail → Claude Code → PDF. Repli générique si Claude Code échoue. */
async function produce(input: string, requestId: string, feesEur: number | null = null): Promise<Produced> {
  // Demande déposée depuis la fiche véhicule de l'espace agence : seulement le numéro VO.
  let url = input.trim()
  if (/^VO\d{4,12}$/i.test(url)) {
    const ref = url.toUpperCase()
    log(`Recherche du mandat ${ref} sur mytransak`)
    const found = await findMandateByRef(DEFAULT_SHOP, ref, log)
    if (!found) throw new PlaquetteError(`Aucun mandat ${ref} trouvé sur mytransak`, 'upstream')
    url = found.sourceUrl
  }
  const loaded: LoadedDossier = await loadDossier(url, log)
  const { dossier, assets } = loaded
  const dir = path.join(WORK_ROOT, `${slug(dossier.ref)}-${requestId.slice(0, 8)}`)
  log(`Dossier de travail : ${dir}`)
  const work = await prepareWorkDir(dir, loaded)

  let content: unknown
  let agent: AgentKind | 'generique' = 'generique'
  let note: string | null = null
  try {
    const run = await writeContentWithClaudeCode(work, { log })
    content = run.content
    agent = 'local'
    await fs.writeFile(path.join(dir, 'contenu.json'), JSON.stringify(run.content, null, 2))
    log(`Contenu rédigé par Claude Code (${run.turns ?? '?'} tours)`)
  } catch (error) {
    note = error instanceof Error ? error.message : String(error)
    log(`Claude Code indisponible, version générique : ${note}`)
  }

  const result = await buildPlaquette(url, { loaded, content, skipAgent: true, log, feesEur })
  await fs.writeFile(path.join(dir, result.filename), result.pdf)
  return {
    pdf: result.pdf,
    filename: filenameFor(dossier),
    ref: dossier.ref,
    title: `${dossier.make} ${dossier.model}`.trim() || dossier.title,
    agent: agent === 'local' ? 'local' : 'generique',
    note,
    commercial: dossier.commercial,
  }
}

async function api(action: string, init: RequestInit & { id?: string } = {}): Promise<Record<string, unknown>> {
  const url = new URL('/api/board/plaquette/worker', SITE)
  url.searchParams.set('action', action)
  if (init.id) url.searchParams.set('id', init.id)
  const response = await fetch(url, {
    ...init,
    headers: {
      Authorization: `Bearer ${TOKEN}`,
      'x-plaquette-worker-version': VERSION,
      ...(init.headers ?? {}),
    },
    // Pas de suivi des redirections : un renvoi vers la page de connexion doit
    // ressortir comme une erreur, pas comme une file vide.
    redirect: 'manual',
    signal: AbortSignal.timeout(60_000),
  })
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok || data.ok !== true) {
    const detail = Object.keys(data).length
      ? JSON.stringify(data).slice(0, 200)
      : 'réponse inattendue (le site a renvoyé une page, pas du JSON)'
    throw new Error(`${action} → ${response.status} ${detail}`)
  }
  return data
}

interface QueuedRequest {
  id: string
  url: string
  /** Frais d'intermédiation saisis avec la demande (remplacent ceux de la fiche). */
  road_fees_eur?: number | null
}

async function handle(request: QueuedRequest) {
  const feesEur = request.road_fees_eur ?? null
  log(`Demande ${request.id.slice(0, 8)} : ${request.url}${feesEur !== null ? ` · frais d'intermédiation ${feesEur} €` : ''}`)
  try {
    const produced = await produce(request.url, request.id, feesEur)
    const deposit = () =>
      api('done', {
        id: request.id,
        method: 'POST',
        body: new Uint8Array(produced.pdf),
        headers: {
          'Content-Type': 'application/pdf',
          'x-plaquette-filename': encodeURIComponent(produced.filename),
          'x-plaquette-agent': produced.agent === 'local' ? 'claude-code' : 'generique',
          'x-plaquette-ref': encodeURIComponent(produced.ref),
          'x-plaquette-title': encodeURIComponent(produced.title),
          ...(produced.note ? { 'x-plaquette-note': encodeURIComponent(produced.note.slice(0, 500)) } : {}),
          ...(produced.commercial ? { 'x-plaquette-commercial': encodeURIComponent(produced.commercial.slice(0, 120)) } : {}),
        },
      })
    // Le PDF est déjà produit : si le dépôt échoue (stockage saturé, réseau),
    // on réessaie quelques fois plutôt que de tout regénérer.
    for (let attempt = 1; ; attempt++) {
      try {
        await deposit()
        break
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error)
        const transient = /→ 5\d\d|fetch failed|timeout|aborted/i.test(message)
        if (!transient || attempt >= 5) throw error
        log(`Dépôt du PDF refusé (${message.slice(0, 120)}), nouvel essai ${attempt}/4 dans ${5 * attempt} s`)
        await new Promise((resolve) => setTimeout(resolve, 5_000 * attempt))
      }
    }
    log(`Demande ${request.id.slice(0, 8)} : PDF déposé (${(produced.pdf.length / 1024 / 1024).toFixed(1)} Mo, ${produced.agent})`)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    log(`Demande ${request.id.slice(0, 8)} en erreur : ${message}`)
    try {
      await api('fail', { id: request.id, method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ error: message }) })
    } catch (failError) {
      log(`Impossible de signaler l'erreur au site : ${failError instanceof Error ? failError.message : failError}`)
    }
  }
}

// --- Historique d'entretien des véhicules du stock ------------------------------

interface HistoryJob {
  listingId: string
  sourceRef: string
  previousStatus: string
  knownSignature: string | null
}

async function historyApi(action: string, init: RequestInit & { id?: string } = {}): Promise<Record<string, unknown>> {
  const url = new URL('/api/agence/vehicules/worker', SITE)
  url.searchParams.set('action', action)
  if (init.id) url.searchParams.set('id', init.id)
  const response = await fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${TOKEN}`, 'x-plaquette-worker-version': VERSION, 'Content-Type': 'application/json', ...(init.headers ?? {}) },
    redirect: 'manual',
    signal: AbortSignal.timeout(60_000),
  })
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>
  if (!response.ok || data.ok !== true) {
    throw new Error(`historique ${action} → ${response.status} ${JSON.stringify(data).slice(0, 200)}`)
  }
  return data
}

async function handleHistory(job: HistoryJob) {
  const tag = `Historique ${job.sourceRef}`
  log(`${tag} : ${job.previousStatus === 'a_lire' ? 'première lecture' : 'vérification des pièces'}`)
  const dir = path.join(HISTORY_ROOT, `${slug(job.sourceRef)}-${Date.now().toString(36)}`)
  try {
    const result = await collectMandateHistory(DEFAULT_SHOP, job.sourceRef, dir, { knownSignature: job.knownSignature, log: (step) => log(`${tag} : ${step}`) })
    const body = {
      mandateId: result.dossier.mandateId,
      mandateUrl: mandateUrl(DEFAULT_SHOP, result.dossier.mandateId),
      signature: result.signature,
      documents: result.documents,
      unchanged: result.unchanged,
      history: result.read?.history ?? null,
      agent: 'claude-code',
    }
    const outcome = await historyApi('done', { id: job.listingId, method: 'POST', body: JSON.stringify(body) })
    log(`${tag} : ${result.unchanged ? 'pièces inchangées' : result.documents.length ? `${result.read?.history ? 'résumé déposé' : 'pièces illisibles'} (${result.documents.length} pièce${result.documents.length > 1 ? 's' : ''}${result.read?.turns ? `, ${result.read.turns} tours` : ''})` : 'aucune pièce sur le mandat'} → ${String(outcome.status)}`)
    if (result.read === null) await fs.rm(dir, { recursive: true, force: true }).catch(() => undefined)
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error)
    log(`${tag} en erreur : ${message}`)
    await historyApi('fail', { id: job.listingId, method: 'POST', body: JSON.stringify({ error: message.slice(0, 2000) }) }).catch((failError) =>
      log(`Impossible de signaler l'erreur au site : ${failError instanceof Error ? failError.message : failError}`),
    )
  }
}

async function loop() {
  if (!TOKEN) {
    console.error('PLAQUETTE_WORKER_TOKEN manquant dans .env.local')
    process.exit(1)
  }
  log(`Service plaquettes ${VERSION} démarré · site ${SITE} · toutes les ${POLL_MS / 1000}s`)
  let idleTicks = 0
  let failedTicks = 0
  for (;;) {
    try {
      const data = await api('claim')
      const request = data.request as QueuedRequest | null
      if (failedTicks) log('Site de nouveau joignable')
      failedTicks = 0
      if (request) {
        idleTicks = 0
        await handle(request)
        continue // une autre demande attend peut-être
      }
      // Pas de plaquette en attente : un historique de véhicule, peut-être.
      const job = ((await historyApi('claim')).job as HistoryJob | null) ?? null
      if (job) {
        idleTicks = 0
        await handleHistory(job)
        continue
      }
      if (++idleTicks % 40 === 1) log('En veille, aucune demande')
    } catch (error) {
      // Première erreur tout de suite, puis une ligne toutes les dix minutes environ.
      if (++failedTicks % 40 === 1) log(`Site injoignable : ${error instanceof Error ? error.message : error}`)
    }
    await new Promise((resolve) => setTimeout(resolve, POLL_MS))
  }
}

const args = process.argv.slice(2)
const once = args.indexOf('--une-fois')
const historyOnce = args.indexOf('--historique')
if (historyOnce >= 0) {
  const ref = (args[historyOnce + 1] ?? '').toUpperCase()
  if (!/^VO\d{4,12}$/.test(ref)) {
    console.error('Usage : npm run plaquette:worker -- --historique <VO…>')
    process.exit(1)
  }
  try {
    const result = await collectMandateHistory(DEFAULT_SHOP, ref, path.join(HISTORY_ROOT, `${slug(ref)}-essai`), { log })
    console.log(JSON.stringify({ mandat: result.dossier.mandateId, pieces: result.documents, historique: result.read?.history ?? null, tours: result.read?.turns ?? null }, null, 2))
  } catch (error) {
    console.error(error instanceof PlaquetteError ? `${error.kind} : ${error.message}` : error)
    process.exit(2)
  }
} else if (once >= 0) {
  const url = args[once + 1]
  if (!url) {
    console.error('Usage : npm run plaquette:worker -- --une-fois <lien mytransak> [--frais <montant>]')
    process.exit(1)
  }
  try {
    const feeIndex = args.indexOf('--frais')
    const feesEur = feeIndex >= 0 ? Number(String(args[feeIndex + 1] ?? '').replace(/\D/g, '')) || null : null
    const produced = await produce(url, `local-${Date.now()}`, feesEur)
    log(`PDF : plaquettes/… /${produced.filename} (${produced.agent}${produced.note ? ` — ${produced.note}` : ''})`)
  } catch (error) {
    console.error(error instanceof PlaquetteError ? `${error.kind} : ${error.message}` : error)
    process.exit(2)
  }
} else {
  await loop()
}
