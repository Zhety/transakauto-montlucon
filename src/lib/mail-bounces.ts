import { ImapFlow } from 'imapflow'

/**
 * Avis de non-remise (« adresse introuvable », « boîte pleine »…) reçus dans la
 * boîte qui envoie les mails du site. Lecture seule, par IMAP, avec les mêmes
 * identifiants que l'envoi (SMTP_USER / SMTP_PASSWORD) : rien n'est modifié,
 * déplacé ni supprimé dans la boîte.
 */
export interface Bounce {
  /** Adresse qui n'a pas reçu le mail, en minuscules. */
  recipient: string
  /** Date de l'avis de non-remise (ISO). */
  at: string
  /** Motif en clair, pour l'équipe. */
  reason: string
}

function imapHost(): string | null {
  if (process.env.IMAP_HOST) return process.env.IMAP_HOST
  const smtp = (process.env.SMTP_HOST ?? '').trim().toLowerCase()
  if (!smtp) return null
  if (/(^|\.)(gmail|googlemail)\.com$/.test(smtp)) return 'imap.gmail.com'
  return smtp.startsWith('smtp.') ? `imap.${smtp.slice(5)}` : smtp
}

export const isBounceReaderConfigured = Boolean(imapHost() && process.env.SMTP_USER && process.env.SMTP_PASSWORD)

const ADDRESS = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g

function reasonOf(text: string): string {
  if (/\b5\.1\.(1|10)\b|user unknown|unknown user|no such user|nosuchuser|does not exist|doesn't exist|n'existe pas|address not found|recipient not found|invalid recipient|mailbox unavailable|mailbox not found|account.*(disabled|inactive)/i.test(text)) return 'adresse introuvable'
  if (/\b5\.1\.2\b|\b5\.4\.4\b|domain.*not found|host.*not found|unrouteable|no mx|name or service not known/i.test(text)) return 'domaine introuvable'
  if (/\b[45]\.2\.2\b|over ?quota|quota exceeded|mailbox (is )?full|boîte.*pleine/i.test(text)) return 'boîte pleine'
  if (/\b5\.7\.\d+\b|blocked|spam|policy|rejected/i.test(text)) return 'mail refusé par la messagerie du destinataire'
  return 'mail non remis'
}

/**
 * Lit un avis de non-remise (format standard « multipart/report », celui de
 * Gmail comme celui des autres serveurs). Renvoie les adresses en échec
 * définitif ; un simple retard (« Action: delayed ») ne compte pas.
 */
export function parseBounce(source: string, at: Date): Bounce[] {
  // Les en-têtes longs sont repliés sur plusieurs lignes : on les recolle.
  const text = source.replace(/\r\n/g, '\n').replace(/\n[ \t]+/g, ' ')
  const actions = [...text.matchAll(/^Action:\s*([a-z]+)/gim)].map((match) => match[1].toLowerCase())
  const failedHeader = /^X-Failed-Recipients:\s*(.+)$/im.exec(text)?.[1] ?? ''
  if (actions.length ? !actions.includes('failed') : !failedHeader) return []

  const recipients = new Set<string>()
  for (const address of failedHeader.match(ADDRESS) ?? []) recipients.add(address.toLowerCase())
  // Un bloc par destinataire dans la partie « delivery-status » : on ne garde que ceux en échec.
  for (const block of text.split(/\n\s*\n/)) {
    const final = /^(?:Final|Original)-Recipient:\s*[^;\n]*;\s*(.+)$/im.exec(block)?.[1]
    const action = /^Action:\s*([a-z]+)/im.exec(block)?.[1]?.toLowerCase()
    if (final && action === 'failed') for (const address of final.match(ADDRESS) ?? []) recipients.add(address.toLowerCase())
  }
  if (!recipients.size) return []

  const status = [...text.matchAll(/^Status:\s*(\d\.\d+\.\d+)/gim)].map((match) => match[1]).join(' ')
  const diagnostic = [...text.matchAll(/^Diagnostic-Code:\s*(.+)$/gim)].map((match) => match[1]).join(' ')
  // Sans diagnostic lisible, le texte d'explication du serveur (début du message) sert d'indice.
  const reason = reasonOf(`${status} ${diagnostic}`.trim() || text.slice(0, 6000))
  return [...recipients].map((recipient) => ({ recipient, at: at.toISOString(), reason }))
}

/** Avis de non-remise des derniers jours. Lève si la boîte ne répond pas. */
export async function readBounces(days = 5): Promise<{ notices: number; bounces: Bounce[] }> {
  const host = imapHost()
  if (!host || !process.env.SMTP_USER || !process.env.SMTP_PASSWORD) throw new Error('Lecture de la boîte d’envoi non configurée')
  const client = new ImapFlow({
    host,
    port: Number(process.env.IMAP_PORT ?? 993),
    secure: true,
    auth: { user: process.env.SMTP_USER, pass: process.env.SMTP_PASSWORD },
    logger: false,
    socketTimeout: 30_000,
  })
  const bounces: Bounce[] = []
  let notices = 0
  await client.connect()
  try {
    // Gmail : « Tous les messages » couvre aussi les avis archivés ; ailleurs, la boîte de réception.
    const boxes = await client.list()
    const all = boxes.find((box) => box.specialUse === '\\All')
    const lock = await client.getMailboxLock(all?.path ?? 'INBOX', { readOnly: true })
    try {
      const since = new Date(Date.now() - days * 86_400_000)
      const found = await client.search({ since, or: [{ from: 'mailer-daemon' }, { from: 'postmaster' }] }, { uid: true })
      const uids = (found || []).slice(-200)
      if (uids.length) {
        for await (const message of client.fetch(uids, { uid: true, internalDate: true, source: { start: 0, maxLength: 40_000 } }, { uid: true })) {
          notices++
          const at = message.internalDate ? new Date(message.internalDate) : new Date()
          bounces.push(...parseBounce(message.source?.toString('utf8') ?? '', at))
        }
      }
    } finally {
      lock.release()
    }
  } finally {
    await client.logout().catch(() => undefined)
  }
  return { notices, bounces }
}
