/**
 * Demandes du site du réseau reçues dans la boîte Gmail de l'agence → tableau des leads.
 *
 * Installation, une seule fois : ouvrir script.google.com en étant connecté à
 * la boîte de l'agence, créer un projet, remplacer tout le contenu par ce
 * fichier, choisir la fonction « installer » puis « Exécuter », et accepter
 * l'autorisation demandée par Google.
 *
 * Ensuite le script tourne seul toutes les cinq minutes. Il ne modifie et ne
 * supprime rien dans la boîte : il lit, et transmet au site de l'agence.
 *
 *  1. Au premier passage il demande au site le filtre Gmail à appliquer. Si le
 *     site ne le connaît pas encore, il lui envoie un aperçu (expéditeur, objet,
 *     date — sans le texte) des mails des dernières semaines, pour qu'il
 *     reconnaisse ceux du réseau.
 *  2. Le site répond avec le filtre Gmail à appliquer. Le script le retient une
 *     fois pour toutes (lancer « reinitialiser » pour repartir de zéro).
 *  3. À chaque passage, les nouveaux mails qui passent ce filtre sont transmis
 *     en entier ; le site en fait des leads, sans doublon.
 */
const ADRESSE = 'https://transakautomontlucon.com/api/reseau/mails'
const JETON = 'COLLER_LE_JETON_ICI'

/** Jours couverts par l'aperçu du premier passage. */
const JOURS_APERCU = 45
/** Jours repris au premier envoi après réception du filtre, puis à chaque passage. */
const JOURS_REPRISE = 30
const JOURS_COURANT = 2
/** Identifiants des derniers mails transmis, pour ne pas les renvoyer. */
const MEMOIRE = 400

function installer() {
  ScriptApp.getProjectTriggers().forEach(function (declencheur) {
    if (declencheur.getHandlerFunction() === 'releve') ScriptApp.deleteTrigger(declencheur)
  })
  ScriptApp.newTrigger('releve').timeBased().everyMinutes(5).create()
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
    let jours = JOURS_COURANT

    if (!filtre) {
      // Le site connaît peut-être déjà le filtre : on le lui demande avant d'envoyer le moindre aperçu.
      let reponse = envoyer({ etape: 'apercu', messages: [] })
      if (!reponse) return
      if (!reponse.filtre && reglages.getProperty('APERCU_ENVOYE') !== '1') {
        reponse = envoyer({ etape: 'apercu', messages: apercu() })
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

    for (let debut = 0; debut < nouveaux.length; debut += 20) {
      const lot = nouveaux.slice(debut, debut + 20)
      const reponse = envoyer({
        etape: 'mails',
        messages: lot.map(function (message) {
          return {
            id: message.getId(),
            from: message.getFrom().slice(0, 400),
            subject: message.getSubject().slice(0, 1000),
            date: message.getDate().toISOString(),
            body: message.getPlainBody().slice(0, 50000),
          }
        }),
      })
      if (!reponse) return
      lot.forEach(function (message) { envoyes.push(message.getId()) })
      reglages.setProperty('ENVOYES', JSON.stringify(envoyes.slice(-MEMOIRE)))
    }
  } finally {
    verrou.releaseLock()
  }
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
