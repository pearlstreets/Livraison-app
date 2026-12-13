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

// Statut relu après un refus du serveur au retour à l'expéditeur : vrai si la
// course est déjà close (réponse précédente perdue), le retour est alors acquis.
export function retourDejaEnregistre(statut) {
  return statut === 'cancelled' || statut === 'returned';
}
