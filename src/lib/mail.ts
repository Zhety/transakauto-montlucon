import nodemailer from 'nodemailer'
import { BUYER_REQUEST_LABELS, BUYER_REQUEST_TODO, buyerRequestRows, type BuyerRequestInput, type BuyerRequestVehicle } from './buyer-request'
import { INTENT_LABELS, leadRows, type LeadInput } from './lead'
import { RDV, slotLabel, type RdvBooking } from './rdv'
import { SITE } from './site'

const host = process.env.SMTP_HOST
const port = Number(process.env.SMTP_PORT ?? 465)
const user = process.env.SMTP_USER
const pass = process.env.SMTP_PASSWORD
const notifyTo = process.env.LEADS_NOTIFY_TO
const notifyFrom = process.env.LEADS_NOTIFY_FROM ?? user
const sendConfirmation = process.env.LEADS_SEND_CONFIRMATION !== 'false'

export const isMailConfigured = Boolean(host && user && pass && notifyTo)
/** SMTP utilisable pour un envoi interne (rapport quotidien), sans destinataire des leads. */
export const isSmtpConfigured = Boolean(host && user && pass)

function escapeHtml(value: string): string {
  return value.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)
}

function rowsToHtml(rows: Array<[string, string]>): string {
  return rows
    .map(
      ([key, value]) => `
        <tr>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e7f1;color:#8e949d;font-size:13px;white-space:nowrap;vertical-align:top">${escapeHtml(key)}</td>
          <td style="padding:8px 12px;border-bottom:1px solid #e2e7f1;color:#000000;font-size:14px;font-weight:500">${escapeHtml(value)}</td>
        </tr>`,
    )
    .join('')
}

function rowsToText(rows: Array<[string, string]>): string {
  return rows.map(([key, value]) => `${key.padEnd(26)}: ${value}`).join('\n')
}

function transporter() {
  return nodemailer.createTransport({
    host,
    port,
    secure: port === 465,
    auth: { user: user!, pass: pass! },
  })
}

/**
 * Envoi interne (rapport quotidien aux administrateurs). Lève en cas d'échec :
 * l'appelant décide quoi en faire.
 */
export async function sendMail(message: { to: string[]; subject: string; text: string; html: string; fromLabel?: string; attachments?: Array<{ filename: string; content: Buffer; contentType: string }> }): Promise<{ accepted: string[]; rejected: string[]; response: string; from: string; host: string }> {
  if (!isSmtpConfigured) throw new Error('SMTP non configuré')
  const info = await transporter().sendMail({
    from: `"${message.fromLabel ?? SITE.name}" <${notifyFrom}>`,
    to: message.to,
    replyTo: SITE.email,
    subject: message.subject,
    text: message.text,
    html: message.html,
    attachments: message.attachments,
  })
  return {
    accepted: (info.accepted ?? []).map(String),
    rejected: (info.rejected ?? []).map(String),
    response: String(info.response ?? ''),
    from: String(info.envelope?.from ?? notifyFrom ?? ''),
    host: `${host}:${port}`,
  }
}

/**
 * Envoie la demande à l'agence, puis (si activé) un accusé de réception au
 * client. Ne lève jamais : un email en échec ne doit pas faire perdre le lead,
 * la route le journalise déjà.
 */
export async function sendLeadEmails(lead: LeadInput): Promise<{ sent: boolean; error?: string }> {
  if (!isMailConfigured) {
    console.info('[lead] SMTP non configuré — email non envoyé', { intent: lead.intent, email: lead.email })
    return { sent: false, error: 'smtp-not-configured' }
  }

  const rows = leadRows(lead)
  const vehicle = [lead.make, lead.model, lead.year].filter(Boolean).join(' ')
  const subject = `[${INTENT_LABELS[lead.intent]}] ${vehicle} — ${lead.firstName} ${lead.lastName} (${lead.postalCode})`

  const html = `
  <div style="background:#f5f9ff;padding:24px;font-family:Segoe UI,Helvetica,Arial,sans-serif">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e7f1;border-radius:14px;overflow:hidden">
      <div style="background:#000000;color:#ffffff;padding:22px 24px">
        <div style="font-size:21px;font-weight:700;letter-spacing:.16em;color:#ffffff;line-height:1">TRANSAK<span style="color:#ec008c;font-weight:300">AUTO</span></div><div style="font-size:9px;font-weight:600;letter-spacing:.3em;color:#8e949d;margin-top:7px">MONTLU&Ccedil;ON &middot; CONSEIL-ACHAT-VENTE</div>
        <div style="font-size:19px;font-weight:600;margin-top:12px">${escapeHtml(INTENT_LABELS[lead.intent])}</div>
      </div>
      <div style="height:4px;background:#ec008c;font-size:0;line-height:0">&nbsp;</div>
      <table style="width:100%;border-collapse:collapse">${rowsToHtml(rows)}</table>
      <div style="padding:18px 24px;background:#f5f9ff">
        <a href="tel:${escapeHtml(lead.phone.replace(/\s/g, ''))}" style="display:inline-block;background:#ec008c;color:#ffffff;padding:11px 20px;border-radius:999px;text-decoration:none;font-size:14px;font-weight:600">Appeler ${escapeHtml(lead.firstName)}</a>
        <a href="mailto:${escapeHtml(lead.email)}" style="display:inline-block;margin-left:8px;color:#000000;padding:10px 18px;font-size:14px;text-decoration:underline">Répondre par email</a>
      </div>
    </div>
  </div>`

  const text = `${INTENT_LABELS[lead.intent]}\n\n${rowsToText(rows)}\n`

  try {
    const mailer = transporter()

    await mailer.sendMail({
      from: `"${SITE.name} — site" <${notifyFrom}>`,
      to: notifyTo!.split(',').map((address) => address.trim()),
      replyTo: `"${lead.firstName} ${lead.lastName}" <${lead.email}>`,
      subject,
      text,
      html,
    })

    if (sendConfirmation) {
      await mailer.sendMail({
        from: `"${SITE.name}" <${notifyFrom}>`,
        to: lead.email,
        replyTo: SITE.email,
        subject: `Votre ${INTENT_LABELS[lead.intent].toLowerCase()} — ${SITE.name}`,
        text:
          `Bonjour ${lead.firstName},\n\n` +
          `Nous avons bien reçu votre demande concernant votre ${vehicle}.\n` +
          `Un conseiller ${SITE.name} vous recontacte sous 24h ouvrées au ${lead.phone}.\n\n` +
          `Récapitulatif :\n${rowsToText(rows.slice(0, 9))}\n\n` +
          `Une question d'ici là ? ${SITE.phoneDisplay} — ${SITE.email}\n\n` +
          `À très vite,\nL'équipe ${SITE.name}`,
        html: `
        <div style="background:#f5f9ff;padding:24px;font-family:Segoe UI,Helvetica,Arial,sans-serif">
          <div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e2e7f1;border-radius:14px;padding:28px">
            <div style="background:#000000;border-radius:10px 10px 0 0;padding:16px 18px">
              <div style="font-size:21px;font-weight:700;letter-spacing:.16em;color:#ffffff;line-height:1">TRANSAK<span style="color:#ec008c;font-weight:300">AUTO</span></div><div style="font-size:9px;font-weight:600;letter-spacing:.3em;color:#8e949d;margin-top:7px">MONTLU&Ccedil;ON &middot; CONSEIL-ACHAT-VENTE</div>
            </div>
            <div style="height:4px;background:#ec008c;border-radius:0 0 3px 3px;font-size:0;line-height:0;margin-bottom:18px">&nbsp;</div>
            <h1 style="font-size:21px;margin:0 0 14px;color:#000000">Votre demande est bien enregistrée</h1>
            <p style="color:#3c4049;font-size:15px;line-height:1.6;margin:0 0 14px">
              Bonjour ${escapeHtml(lead.firstName)}, merci pour votre confiance. Nous étudions les informations de votre
              <strong style="color:#ec008c">${escapeHtml(vehicle)}</strong> et un conseiller vous rappelle au <strong>${escapeHtml(lead.phone)}</strong>
              sous 24h ouvrées.
            </p>
            <table style="width:100%;border-collapse:collapse;margin:18px 0">${rowsToHtml(rows.slice(0, 9))}</table>
            <p style="color:#8e949d;font-size:13px;line-height:1.6;margin:0">
              Une question d'ici là ? ${escapeHtml(SITE.phoneDisplay)} — ${escapeHtml(SITE.email)}
            </p>
          </div>
        </div>`,
      })
    }

    return { sent: true }
  } catch (error) {
    console.error('[lead] envoi email échoué', error)
    return { sent: false, error: error instanceof Error ? error.message : 'unknown' }
  }
}

/** Objet, texte et HTML du mail reçu par l'agence pour une demande d'acheteur. */
export function buyerRequestMessage(request: BuyerRequestInput, vehicle: BuyerRequestVehicle): { subject: string; text: string; html: string } {
  const label = BUYER_REQUEST_LABELS[request.kind]
  const todo = BUYER_REQUEST_TODO[request.kind]
  const rows = buyerRequestRows(request, vehicle)
  const subject = `[${label}] ${vehicle.name} (réf. ${vehicle.ref}) — ${request.firstName} ${request.lastName}`

  const html = `
  <div style="background:#f5f9ff;padding:24px;font-family:Segoe UI,Helvetica,Arial,sans-serif">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e7f1;border-radius:14px;overflow:hidden">
      <div style="background:#000000;color:#ffffff;padding:22px 24px">
        <div style="font-size:21px;font-weight:700;letter-spacing:.16em;color:#ffffff;line-height:1">TRANSAK<span style="color:#ec008c;font-weight:300">AUTO</span></div><div style="font-size:9px;font-weight:600;letter-spacing:.3em;color:#8e949d;margin-top:7px">MONTLU&Ccedil;ON &middot; CONSEIL-ACHAT-VENTE</div>
        <div style="font-size:19px;font-weight:600;margin-top:12px">${escapeHtml(label)}</div>
        <div style="font-size:14px;color:#d0d4db;margin-top:4px">${escapeHtml(vehicle.name)}</div>
      </div>
      <div style="height:4px;background:#ec008c;font-size:0;line-height:0">&nbsp;</div>
      <div style="padding:14px 24px;background:#fde8f4;color:#a8005f;font-size:14px;font-weight:600">${escapeHtml(todo)}</div>
      <table style="width:100%;border-collapse:collapse">${rowsToHtml(rows)}</table>
      <div style="padding:18px 24px;background:#f5f9ff">
        <a href="tel:${escapeHtml(request.phone.replace(/[^\d+]/g, ''))}" style="display:inline-block;background:#ec008c;color:#ffffff;padding:11px 20px;border-radius:999px;text-decoration:none;font-size:14px;font-weight:600">Appeler ${escapeHtml(request.firstName)}</a>
        <a href="mailto:${escapeHtml(request.email)}" style="display:inline-block;margin-left:8px;color:#000000;padding:10px 18px;font-size:14px;text-decoration:underline">Répondre par email</a>
      </div>
    </div>
  </div>`

  const text = `${label}\n${vehicle.name}\n\n${todo}\n\n${rowsToText(rows)}\n`
  return { subject, text, html }
}

/**
 * Envoie à l'agence une demande de réservation ou de plaquette PDF faite
 * depuis une fiche véhicule. Rien n'est envoyé au visiteur : l'agence le
 * rappelle ou lui adresse la plaquette elle-même. Ne lève jamais.
 */
export async function sendBuyerRequestEmail(request: BuyerRequestInput, vehicle: BuyerRequestVehicle): Promise<{ sent: boolean; error?: string }> {
  if (!isMailConfigured) {
    console.info('[demande acheteur] SMTP non configuré — email non envoyé', { kind: request.kind, ref: vehicle.ref })
    return { sent: false, error: 'smtp-not-configured' }
  }
  const { subject, text, html } = buyerRequestMessage(request, vehicle)
  try {
    await transporter().sendMail({
      from: `"${SITE.name} — annonces" <${notifyFrom}>`,
      to: notifyTo!.split(',').map((address) => address.trim()),
      replyTo: `"${request.firstName} ${request.lastName}" <${request.email}>`,
      subject,
      text,
      html,
    })
    return { sent: true }
  } catch (error) {
    console.error('[demande acheteur] envoi email échoué', error)
    return { sent: false, error: error instanceof Error ? error.message : 'unknown' }
  }
}

const BRAND_HEADER = `<div style="font-size:21px;font-weight:700;letter-spacing:.16em;color:#ffffff;line-height:1">TRANSAK<span style="color:#ec008c;font-weight:300">AUTO</span></div><div style="font-size:9px;font-weight:600;letter-spacing:.3em;color:#8e949d;margin-top:7px">MONTLU&Ccedil;ON &middot; CONSEIL-ACHAT-VENTE</div>`

const agencyAddress = `${SITE.address.street}, ${SITE.address.postalCode} ${SITE.address.city}`

/** Objet, texte et HTML des deux mails d'un rendez-vous pris en ligne : celui de l'agence et la confirmation du visiteur. */
export function appointmentMessages(booking: RdvBooking, calendar: { synced: boolean; addUrl: string }) {
  const when = slotLabel(booking.day, booking.time)
  const rows: Array<[string, string]> = [
    ['Rendez-vous', `${when} (${RDV.durationMin} min)`],
    ['Lieu', `À l'agence, ${agencyAddress}`],
    ['Véhicule à estimer', booking.vehicle],
    ['Nom', `${booking.firstName} ${booking.lastName}`],
    ['Téléphone', booking.phone],
    ['Email', booking.email],
    ['Page d’origine', booking.source || '—'],
    ['Campagne', booking.utm && Object.keys(booking.utm).length ? Object.entries(booking.utm).map(([k, v]) => `${k}=${v}`).join(' · ') : '—'],
  ]
  const todo = calendar.synced ? "Rendez-vous pris en ligne : il est déjà inscrit dans l'agenda Google de l'agence." : "Rendez-vous pris en ligne : à inscrire dans l'agenda Google de l'agence avec le bouton ci-dessous."
  const agency = {
    subject: `[Rendez-vous estimation] ${when} — ${booking.firstName} ${booking.lastName}`,
    text: `Rendez-vous d'estimation pris en ligne\n${when}\n\n${todo}\n\n${rowsToText(rows)}\n${calendar.synced ? '' : `\nAjouter à Google Agenda : ${calendar.addUrl}\n`}`,
    html: `
  <div style="background:#f5f9ff;padding:24px;font-family:Segoe UI,Helvetica,Arial,sans-serif">
    <div style="max-width:640px;margin:0 auto;background:#ffffff;border:1px solid #e2e7f1;border-radius:14px;overflow:hidden">
      <div style="background:#000000;color:#ffffff;padding:22px 24px">
        ${BRAND_HEADER}
        <div style="font-size:19px;font-weight:600;margin-top:12px">Rendez-vous d&#39;estimation</div>
        <div style="font-size:14px;color:#d0d4db;margin-top:4px">${escapeHtml(when)}</div>
      </div>
      <div style="height:4px;background:#ec008c;font-size:0;line-height:0">&nbsp;</div>
      <div style="padding:14px 24px;background:#fde8f4;color:#a8005f;font-size:14px;font-weight:600">${escapeHtml(todo)}</div>
      <table style="width:100%;border-collapse:collapse">${rowsToHtml(rows)}</table>
      <div style="padding:18px 24px;background:#f5f9ff">
        ${calendar.synced ? '' : `<a href="${escapeHtml(calendar.addUrl)}" style="display:inline-block;background:#000000;color:#ffffff;padding:11px 20px;border-radius:999px;text-decoration:none;font-size:14px;font-weight:600;margin:0 8px 8px 0">Ajouter à Google Agenda</a>`}
        <a href="tel:${escapeHtml(booking.phone.replace(/[^\d+]/g, ''))}" style="display:inline-block;background:#ec008c;color:#ffffff;padding:11px 20px;border-radius:999px;text-decoration:none;font-size:14px;font-weight:600">Appeler ${escapeHtml(booking.firstName)}</a>
        <a href="mailto:${escapeHtml(booking.email)}" style="display:inline-block;margin-left:8px;color:#000000;padding:10px 18px;font-size:14px;text-decoration:underline">Répondre par email</a>
      </div>
    </div>
  </div>`,
  }
  const visitor = {
    subject: `Votre rendez-vous du ${when} — ${SITE.name}`,
    text:
      `Bonjour ${booking.firstName},\n\n` +
      `Votre rendez-vous pour faire estimer votre ${booking.vehicle} est enregistré :\n` +
      `${when}, à l'agence ${SITE.name}, ${agencyAddress}.\n\n` +
      `Pour le déplacer ou l'annuler : ${SITE.phoneDisplay} — ${SITE.email}\n\n` +
      `À très vite,\nL'équipe ${SITE.name}`,
    html: `
        <div style="background:#f5f9ff;padding:24px;font-family:Segoe UI,Helvetica,Arial,sans-serif">
          <div style="max-width:600px;margin:0 auto;background:#fff;border:1px solid #e2e7f1;border-radius:14px;padding:28px">
            <div style="background:#000000;border-radius:10px 10px 0 0;padding:16px 18px">
              ${BRAND_HEADER}
            </div>
            <div style="height:4px;background:#ec008c;border-radius:0 0 3px 3px;font-size:0;line-height:0;margin-bottom:18px">&nbsp;</div>
            <h1 style="font-size:21px;margin:0 0 14px;color:#000000">Votre rendez-vous est enregistré</h1>
            <p style="color:#3c4049;font-size:15px;line-height:1.6;margin:0 0 14px">
              Bonjour ${escapeHtml(booking.firstName)}, nous vous attendons <strong style="color:#ec008c">${escapeHtml(when)}</strong> à l&#39;agence pour estimer votre
              <strong>${escapeHtml(booking.vehicle)}</strong>.
            </p>
            <table style="width:100%;border-collapse:collapse;margin:18px 0">${rowsToHtml(rows.slice(0, 3))}</table>
            <p style="color:#8e949d;font-size:13px;line-height:1.6;margin:0">
              Pour le déplacer ou l&#39;annuler : ${escapeHtml(SITE.phoneDisplay)} — ${escapeHtml(SITE.email)}
            </p>
          </div>
        </div>`,
  }
  return { agency, visitor }
}

/**
 * Rendez-vous pris en ligne : la demande part à l'agence, puis (si activé) la
 * confirmation au visiteur. Ne lève jamais : le rendez-vous est déjà enregistré.
 */
export async function sendAppointmentEmails(booking: RdvBooking, calendar: { synced: boolean; addUrl: string }): Promise<{ sent: boolean; error?: string }> {
  if (!isMailConfigured) {
    console.info('[rdv] SMTP non configuré — email non envoyé', { startsAt: booking.startsAt })
    return { sent: false, error: 'smtp-not-configured' }
  }
  const { agency, visitor } = appointmentMessages(booking, calendar)
  try {
    const mailer = transporter()
    await mailer.sendMail({
      from: `"${SITE.name} — site" <${notifyFrom}>`,
      to: notifyTo!.split(',').map((address) => address.trim()),
      replyTo: `"${booking.firstName} ${booking.lastName}" <${booking.email}>`,
      ...agency,
    })
    if (sendConfirmation) await mailer.sendMail({ from: `"${SITE.name}" <${notifyFrom}>`, to: booking.email, replyTo: SITE.email, ...visitor })
    return { sent: true }
  } catch (error) {
    console.error('[rdv] envoi email échoué', error)
    return { sent: false, error: error instanceof Error ? error.message : 'unknown' }
  }
}
