// Codes de refus du serveur (champ `reason` ou `code` d'une erreur 4xx) →
// clés de traduction. Le texte brut du serveur n'est jamais affiché : code
// connu → message traduit, sinon le message générique donné par l'écran.
const CLES_RAISONS = {
  invalid_transition: 'raisonTransitionInvalide',
  transition_invalide: 'raisonTransitionInvalide',
  order_cancelled: 'raisonCommandeAnnulee',
  return_not_allowed: 'raisonRetourInterdit',
  merchant_instruction_not_return: 'raisonRetourInterdit',
  not_returning: 'raisonPasEnRetour',
  return_to_sender_required: 'raisonRetourExpediteurRequis',
  envoi_coursier: 'raisonRetourExpediteurRequis',
  return_photo_required: 'retourCommercantPhotoRequise',
  photo_remise_requise: 'raisonPhotoRemiseRequise',
  courier_proof_required: 'raisonPhotoRemiseRequise',
  merchant_instruction_not_safe_place: 'raisonDepotInterdit',
  piece_identite_requise: 'raisonPieceIdentite',
  already_picked_up: 'raisonDejaRecuperee',
  sender_chose_leave_at_door: 'courierReturnLeaveAtDoorRefused',
  introuvable: 'orderNoLongerAvailable',
  motif_invalide: 'raisonMotifInvalide',
};

export function cleRaisonServeur(e) {
  const d = e?.serverData;
  for (const v of [d?.reason, d?.code, e?.code]) {
    if (typeof v === 'string' && CLES_RAISONS[v]) return CLES_RAISONS[v];
  }
  return null;
}

// Message traduit d'un refus du serveur, ou t(repli).
export function messageRaisonServeur(e, t, repli = 'statusUpdateError') {
  const cle = cleRaisonServeur(e);
  return t(cle || repli);
}
