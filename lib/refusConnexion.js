// Refus de connexion (403) : le serveur précise l'état du compte dans le
// champ `code`. Module pur, sans dépendance. Sans ce champ (anciens
// serveurs), rien ne change : l'écran garde son message habituel.

// Compte encore en vérification : l'écran d'attente, comme « pending validation ».
export const estCompteEnAttente = (code) => code === 'compte_en_attente';

// Compte refusé ou suspendu : clé de traduction du message, sinon null.
const CLES = {
  compte_refuse: 'loginAccountRefused',
  compte_suspendu: 'loginAccountSuspended',
};
export const cleRefusConnexion = (code) =>
  (typeof code === 'string' && Object.prototype.hasOwnProperty.call(CLES, code) ? CLES[code] : null);
