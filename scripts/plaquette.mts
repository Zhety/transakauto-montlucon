/**
 * Plaquette PDF d'un mandat mytransak, depuis le terminal.
 *
 *   npm run plaquette -- <lien>                          PDF direct (API Claude si ANTHROPIC_API_KEY, sinon générique)
 *   npm run plaquette -- <lien> --preparer               fiche, photos et planches-contact dans plaquettes/<ref>/
 *   npm run plaquette -- <lien> --contenu <contenu.json>  PDF à partir d'un contenu rédigé (agent local Claude Code)
 *
 * Options : [fichier.pdf] [--sans-agent] [--dossier <répertoire>] [--frais <montant>]  (frais d'intermédiation, remplacent ceux de la fiche)
 * Lit MYTRANSAK_EMAIL / MYTRANSAK_PASSWORD (/ ANTHROPIC_API_KEY) dans .env.local.
 */
import fs from 'node:fs/promises'
import path from 'node:path'
import { buildPlaquette, filenameFor, loadDossier } from '../src/lib/plaquette/build'
import { prepareWorkDir } from '../src/lib/plaquette/workdir'

const args = process.argv.slice(2)
const positional: string[] = []
const flags = new Map<string, string | true>()
for (let i = 0; i < args.length; i++) {
  const arg = args[i]
  if (!arg.startsWith('--')) positional.push(arg)
  else if (['--contenu', '--dossier', '--frais'].includes(arg)) flags.set(arg, args[++i] ?? '')
  else flags.set(arg, true)
}

const [input, output] = positional
if (!input) {
  console.error('Usage : npm run plaquette -- <lien mytransak> [fichier.pdf] [--preparer | --contenu <json>] [--sans-agent] [--dossier <répertoire>] [--frais <montant>]')
  process.exit(1)
}

const started = Date.now()
const stamp = () => `[${((Date.now() - started) / 1000).toFixed(1)}s]`
const log = (step: string) => console.log(stamp(), step)

try {
  const loaded = await loadDossier(input, log)
  const { dossier } = loaded
  const workDir = String(flags.get('--dossier') ?? path.join('plaquettes', dossier.ref))

  if (flags.get('--preparer')) {
    const work = await prepareWorkDir(workDir, loaded)
    log(`Dossier préparé dans ${workDir}/`)
    console.log(`  dossier.json          fiche mandat (${dossier.photos.length} photos, prix ${dossier.priceEur ?? '?'} €)`)
    console.log(`  planche-1..${work.sheetPaths.length}.jpg       planches-contact numérotées (5 photos par ligne)`)
    console.log(`  photos/NN.jpg         photos en grand, NN = numéro de la photo`)
    if (work.documentPaths.length) {
      console.log(`  documents/            ${work.documentPaths.length} pièce${work.documentPaths.length > 1 ? 's' : ''} du mandat : ${work.documentPaths.map((file) => path.basename(file)).join(', ')}`)
    } else console.log(`  (aucune pièce déposée sur le mandat : contrôle technique et factures absents)`)
    console.log(`  contenu-modele.json   gabarit à remplir, puis : npm run plaquette -- "${input}" --contenu ${path.join(workDir, 'contenu.json')}`)
    process.exit(0)
  }

  let content: unknown
  const contentPath = flags.get('--contenu')
  if (typeof contentPath === 'string' && contentPath) {
    content = JSON.parse(await fs.readFile(contentPath, 'utf8'))
  }

  const feesEur = flags.has('--frais') ? Number(String(flags.get('--frais')).replace(/\D/g, '')) || null : null
  const result = await buildPlaquette(input, { loaded, content, skipAgent: Boolean(flags.get('--sans-agent')), log, feesEur })
  const file = output ?? (content !== undefined ? path.join(workDir, filenameFor(dossier)) : result.filename)
  await fs.mkdir(path.dirname(file), { recursive: true })
  await fs.writeFile(file, result.pdf)

  log(`PDF écrit : ${file} (${(result.pdf.length / 1024 / 1024).toFixed(1)} Mo)`)
  log(
    result.agent === 'local'
      ? 'Contenu rédigé localement'
      : result.agent === 'claude'
        ? "Contenu rédigé par l'API Claude"
        : `Contenu générique${result.agentError ? ` (${result.agentError})` : ''}`,
  )
  log(`Garantie : grille ${result.content.warranty.tier} (${result.content.warranty.reason})`)
} catch (error) {
  console.error(stamp(), error instanceof Error ? error.message : error)
  process.exit(2)
}
