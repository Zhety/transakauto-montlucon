/**
 * Boîte Gmail de l'agence ↔ site de l'agence (version 2).
 *
 *  - Les demandes du site du réseau deviennent des leads du tableau.
 *  - Les contacts reçus depuis Leboncoin sont transmis au site ; quand la
 *    plaquette du véhicule est prête, ce script envoie la réponse, plaquette en
 *    pièce jointe, depuis l'adresse de cette boîte.
 *
 * Installation, une seule fois : ouvrir script.google.com en étant connecté à
 * la boîte de l'agence, ouvrir le projet (ou en créer un), remplacer tout le
 * contenu par ce fichier, choisir la fonction « installer » puis « Exécuter »,
 * et accepter l'autorisation demandée par Google.
 *
 * Ensuite le script tourne seul toutes les minutes. Il ne modifie et ne
 * supprime rien dans la boîte : il lit, transmet au site de l'agence, et envoie
 * les réponses que le site lui confie (elles restent visibles dans « Messages
 * envoyés »).
 *
 *  1. Au premier passage il demande au site le filtre Gmail à appliquer. Si le
 *     site ne le connaît pas encore, il lui envoie un aperçu (expéditeur, objet,
 *     date — sans le texte) des mails des dernières semaines.
 *  2. Le site répond à chaque passage avec le filtre Gmail à appliquer ; s'il
 *     change, le script reprend les mails des trente derniers jours.
 *  3. À chaque passage, les nouveaux mails qui passent ce filtre sont transmis
 *     en entier, sans doublon.
 *  4. Le site rend les réponses prêtes à partir ; le script les envoie une seule
 *     fois chacune et en rend compte.
 */
const ADRESSE = 'https://transakautomontlucon.com/api/reseau/mails'
const JETON = 'COLLER_LE_JETON_ICI'
const VERSION = 2

/** Jours couverts par l'aperçu du premier passage. */
const JOURS_APERCU = 45
/** Jours repris quand le filtre arrive ou change, puis à chaque passage. */
const JOURS_REPRISE = 30
const JOURS_COURANT = 2
/** Identifiants des derniers mails transmis et des dernières réponses envoyées, pour ne rien refaire. */
const MEMOIRE = 400
/** Garde-fou : au plus ce nombre de réponses envoyées par jour. */
const ENVOIS_PAR_JOUR = 60

function installer() {
  ScriptApp.getProjectTriggers().forEach(function (declencheur) {
    if (declencheur.getHandlerFunction() === 'releve') ScriptApp.deleteTrigger(declencheur)
  })
  ScriptApp.newTrigger('releve').timeBased().everyMinutes(1).create()
  releve()
}

function reinitialiser() {
  PropertiesService.getScriptProperties().deleteAllProperties()
}

function releve() {
  const verrou = LockService.getScriptLock()
  if (!verrou.tryLock(1000)) return
  try {
    const reglages = PropertiesService.getScriptProperties()
    let filtre = reglages.getProperty('FILTRE')
    let jours = reglages.getProperty('REPRISE') === '1' ? JOURS_REPRISE : JOURS_COURANT

    if (!filtre) {
      // Le site connaît peut-être déjà le filtre : on le lui demande avant d'envoyer le moindre aperçu.
      let reponse = envoyer({ etape: 'apercu', version: VERSION, messages: [] })
      if (!reponse) return
      if (!reponse.filtre && reglages.getProperty('APERCU_ENVOYE') !== '1') {
        reponse = envoyer({ etape: 'apercu', version: VERSION, messages: apercu() })
        if (!reponse) return
        reglages.setProperty('APERCU_ENVOYE', '1')
      }
      if (!reponse.filtre) return
      filtre = String(reponse.filtre)
      reglages.setProperty('FILTRE', filtre)
      jours = JOURS_REPRISE
    }

    const envoyes = JSON.parse(reglages.getProperty('ENVOYES') || '[]')
    const connus = {}
    envoyes.forEach(function (id) { connus[id] = true })
    const moi = Session.getEffectiveUser().getEmail().toLowerCase()

    const nouveaux = []
    const fils = GmailApp.search('(' + filtre + ') newer_than:' + jours + 'd', 0, 100)
    fils.forEach(function (fil) {
      fil.getMessages().forEach(function (message) {
        const id = message.getId()
        // Les réponses de l'agence dans le même fil ne sont pas transmises.
        if (connus[id] || message.getFrom().toLowerCase().indexOf(moi) !== -1) return
        nouveaux.push(message)
      })
    })

    // Un appel au moins à chaque passage, même sans nouveau mail : le site y joint les réponses à envoyer.
    let derniere = null
    let debut = 0
    do {
      const lot = nouveaux.slice(debut, debut + 20)
      derniere = envoyer({
        etape: 'mails',
        version: VERSION,
        messages: lot.map(function (message) {
          return {
            id: message.getId(),
            from: message.getFrom().slice(0, 400),
            subject: message.getSubject().slice(0, 1000),
            date: message.getDate().toISOString(),
            body: texte(message).slice(0, 50000),
            replyTo: String(message.getReplyTo() || '').slice(0, 400),
          }
        }),
      })
      if (!derniere) return
      lot.forEach(function (message) { envoyes.push(message.getId()) })
      if (lot.length) reglages.setProperty('ENVOYES', JSON.stringify(envoyes.slice(-MEMOIRE)))
      debut += 20
    } while (debut < nouveaux.length)
    reglages.deleteProperty('REPRISE')

    // Le filtre a changé côté site : il est retenu, et le prochain passage reprend trente jours.
    if (derniere.filtre && String(derniere.filtre) !== filtre) {
      reglages.setProperty('FILTRE', String(derniere.filtre))
      reglages.setProperty('REPRISE', '1')
    }

    expedier(derniere.aEnvoyer || [], reglages)
  } finally {
    verrou.releaseLock()
  }
}

/** Texte du mail ; à défaut de version texte, le HTML débarrassé de ses balises. */
function texte(message) {
  const brut = message.getPlainBody()
  if (brut && brut.trim()) return brut
  return String(message.getBody() || '')
    .replace(/<style[\s\S]*?<\/style>/gi, ' ')
    .replace(/<br\s*\/?>|<\/p>|<\/div>|<\/tr>/gi, '\n')
    .replace(/<[^>]+>/g, ' ')
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/[ \t]+/g, ' ')
}

/** Envoie les réponses confiées par le site (une seule fois chacune) et lui en rend compte. */
function expedier(liste, reglages) {
  if (!liste.length) return
  const faits = JSON.parse(reglages.getProperty('EXPEDIES') || '[]')
  const jour = Utilities.formatDate(new Date(), 'Europe/Paris', 'yyyy-MM-dd')
  let compteur = JSON.parse(reglages.getProperty('COMPTEUR') || '{}')
  if (compteur.jour !== jour) compteur = { jour: jour, n: 0 }

  const resultats = []
  liste.forEach(function (mail) {
    // Déjà parti lors d'un passage dont le compte rendu s'est perdu : on le redit, sans renvoyer.
    if (faits.indexOf(mail.id) !== -1) {
      resultats.push({ id: mail.id, ok: true })
      return
    }
    if (compteur.n >= ENVOIS_PAR_JOUR) {
      resultats.push({ id: mail.id, ok: false, erreur: 'limite de ' + ENVOIS_PAR_JOUR + ' envois par jour atteinte' })
      return
    }
    try {
      const pieces = (mail.pieces || []).map(function (piece) {
        const reponse = UrlFetchApp.fetch(piece.url, { headers: { Authorization: 'Bearer ' + JETON }, muteHttpExceptions: true })
        if (reponse.getResponseCode() !== 200) throw new Error('pièce jointe : le site a répondu ' + reponse.getResponseCode())
        return reponse.getBlob().setName(piece.nom)
      })
      // Une réponse sans sa plaquette n'a pas d'objet : elle ne part pas.
      if (!pieces.length) throw new Error('aucune pièce jointe')
      GmailApp.sendEmail(mail.to, mail.subject, mail.text, { htmlBody: mail.html, attachments: pieces, name: mail.nom })
      faits.push(mail.id)
      compteur.n += 1
      reglages.setProperty('EXPEDIES', JSON.stringify(faits.slice(-MEMOIRE)))
      reglages.setProperty('COMPTEUR', JSON.stringify(compteur))
      resultats.push({ id: mail.id, ok: true })
    } catch (erreur) {
      console.log('Réponse non envoyée : ' + erreur)
      resultats.push({ id: mail.id, ok: false, erreur: String(erreur).slice(0, 300) })
    }
  })
  envoyer({ etape: 'envoyes', version: VERSION, resultats: resultats })
}

/** Expéditeur, objet et date des mails récents de la boîte de réception, sans leur texte. */
function apercu() {
  const moi = Session.getEffectiveUser().getEmail().toLowerCase()
  const messages = []
  GmailApp.search('in:inbox newer_than:' + JOURS_APERCU + 'd', 0, 250).forEach(function (fil) {
    const message = fil.getMessages()[0]
    if (message.getFrom().toLowerCase().indexOf(moi) !== -1) return
    messages.push({
      id: message.getId(),
      from: message.getFrom().slice(0, 400),
      subject: message.getSubject().slice(0, 1000),
      date: message.getDate().toISOString(),
    })
  })
  return messages
}

/** Envoi au site ; null si le site n'a pas répondu correctement (nouvel essai au passage suivant). */
function envoyer(contenu) {
  try {
    const reponse = UrlFetchApp.fetch(ADRESSE, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify(contenu),
      headers: { Authorization: 'Bearer ' + JETON },
      muteHttpExceptions: true,
    })
    if (reponse.getResponseCode() !== 200) {
      console.log('Le site a répondu ' + reponse.getResponseCode())
      return null
    }
    const donnees = JSON.parse(reponse.getContentText())
    return donnees && donnees.ok ? donnees : null
  } catch (erreur) {
    console.log('Site injoignable : ' + erreur)
    return null
  }
}
