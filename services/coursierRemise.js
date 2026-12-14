// Envoi de documents et colis (coursier) : règles de la remise chez le
// destinataire, sans dépendance à React Native (testées seules).

// Ce que l'étape « Arrivé » propose pour une course.
// - remisePhoto : l'expéditeur a choisi « laisser à la porte » (photo à la place du code) ;
// - repliCode : la photo a échoué (appareil indisponible, envoi ou validation
//   refusés) : la remise en main propre avec le code revient, le livreur n'est
//   jamais bloqué.
export function optionsArrivee({ coursier = false, remisePhoto = false, repliCode = false } = {}) {
  return {
    // Glissière vers l'étape du code.
    glissiereCode: !remisePhoto || repliCode,
    // Attente de 7 min et rappel « appelez le client » à 4 min : sans objet
    // quand la photo se prend dès l'arrivée.
    attente: !remisePhoto,
    rappelAppel: !remisePhoto,
    // Destinataire absent ou refus : l'envoi est rapporté à l'expéditeur.
    retourExpediteur: !!coursier,
  };
}

// Course d'un livreur telle que renvoyée par le serveur (historique, réponse
// d'un changement de statut, éventuellement enveloppée) : champs utiles à
// la remise d'un envoi coursier. null si illisible.
export function infosCourse(brut) {
  const a = brut && typeof brut === 'object'
    ? (brut.assignment && typeof brut.assignment === 'object' ? brut.assignment
      : (brut.data && typeof brut.data === 'object' && !Array.isArray(brut.data) ? brut.data : brut))
    : null;
  if (!a) return null;
  const texte = (v) => (typeof v === 'string' ? v : (v == null ? '' : String(v)));
  const nombre = (v) => (v == null || v === '' ? null : (Number.isFinite(Number(v)) ? Number(v) : null));
  return {
    status: typeof a.status === 'string' ? a.status : null,
    courierStatus: typeof a.courier_status === 'string' ? a.courier_status : null,
    // Statut de la commande portée par la course : une commande annulée par
    // le client, le pro ou l'admin laisse l'affectation en 'accepted'.
    orderStatus: typeof a.order_status === 'string' ? a.order_status.trim().toLowerCase() : null,
    cancelFeePaid: a.cancel_fee_paid == null ? null : texte(a.cancel_fee_paid),
    returnToSender: a.return_to_sender === true,
    retour: {
      address: texte(a.return_address),
      lat: nombre(a.return_lat),
      lng: nombre(a.return_lng),
      senderName: texte(a.sender_name),
      senderPhone: texte(a.sender_phone),
    },
  };
}

// Montant formaté versé au livreur, seulement s'il n'est pas nul.
function fraisVerses(frais) {
  return typeof frais === 'string' && /[1-9]/.test(frais) ? frais.trim() : null;
}

// Course annulée côté serveur : `annulee`, `paye` (dédommagement versé :
// le serveur clôt alors l'affectation en 'delivered') et `frais` (montant
// formaté du serveur, null s'il ne le donne pas).
export function annulationCourse(info) {
  if (!info) return { annulee: false, paye: false, frais: null };
  const annulee = info.status === 'cancelled' || info.courierStatus === 'cancelled'
    || ['cancelled', 'canceled', 'refunded'].includes(info.orderStatus);
  if (!annulee) return { annulee: false, paye: false, frais: null };
  const frais = fraisVerses(info.cancelFeePaid);
  return { annulee: true, paye: !!frais || info.status === 'delivered', frais };
}

// Retour à l'expéditeur vu par le serveur :
// - 'en_cours' : retour enregistré, l'envoi est à rapporter (affectation
//   encore active, `return_to_sender`) ;
// - 'termine' : envoi déjà rendu (CourierJob `returned`) ;
// - 'annulee' : course annulée, ce n'est pas un retour ;
// - null : retour non enregistré (ou statut illisible).
export function etatRetourServeur(info) {
  if (!info) return null;
  if (annulationCourse(info).annulee) return 'annulee';
  if (info.courierStatus === 'returned') return 'termine';
  if (info.returnToSender || info.courierStatus === 'returning') return 'en_cours';
  // Ancien serveur : affectation passée en 'returned', retour enregistré.
  if (info.status === 'returned') return 'en_cours';
  return null;
}

// Refus du serveur : code machine (409 `sender_chose_leave_at_door`,
// 400 `return_photo_required`…), cherché dans les champs habituels.
export function codeRefus(e, code) {
  const d = (e && e.serverData) || {};
  return [e && e.code, d.code, d.error, d.reason, d.detail].some((v) => v === code);
}

// Motif envoyé avec le statut `returned` : `door_impossible` pour un envoi
// « laisser à la porte » (le serveur refuse tout autre motif dans ce cas).
export function motifRetour({ remisePhoto = false, refus = false } = {}) {
  if (remisePhoto) return 'door_impossible';
  return refus ? 'recipient_refused' : 'recipient_absent';
}

// « Problème de code » sur un envoi coursier : jamais de clôture locale.
// Destinataire absent ou refus : retour à l'expéditeur par le serveur
// (statut `returned` avec le motif). Autre problème (pas de code, code faux,
// autre) : ticket seul, la course reste ouverte. Course boutique : `cloture`,
// comportement d'avant.
export function issueProblemeCode({ coursier = false, probleme, remisePhoto = false } = {}) {
  if (!coursier) return { action: 'cloture' };
  if (probleme === 'client_absent' || probleme === 'client_refuse') {
    return { action: 'retour', motif: motifRetour({ remisePhoto, refus: probleme === 'client_refuse' }) };
  }
  return { action: 'ticket' };
}

// Issue d'un envoi coursier clos, pour l'historique et les gains (entrée
// brute du serveur) : `returned` (rendu à l'expéditeur), `cancelled_paid`
// (annulé par l'expéditeur après l'acceptation, affectation close en
// `delivered` avec le dédommagement), sinon null.
export function issueCoursierHistorique(a) {
  if (!a || typeof a !== 'object' || a.service_type !== 'courier') return null;
  if (a.courier_status === 'returned') return 'returned';
  if (a.courier_status === 'cancelled' && a.status === 'delivered') return 'cancelled_paid';
  return null;
}
