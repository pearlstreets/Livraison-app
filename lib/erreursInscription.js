// Refus d'inscription (400) : le serveur joint à chaque champ refusé un code
// machine (`codes: { champ: code }`, contrat du 14/12/2026). L'app affiche
// la traduction du code, jamais la phrase brute du serveur. Module pur.

const CLES = {
  siret_invalide: 'errorSiret',
  numero_activite_invalide: 'errorNumeroEntreprise',
  nom_invalide: 'inscErrNom',
  email_deja_utilise: 'inscErrEmailUtilise',
  telephone_deja_utilise: 'inscErrTelephoneUtilise',
  pays_non_autorise: 'inscErrPays',
  champ_obligatoire: 'errorEmpty',
  mot_de_passe_invalide: 'errorPasswordWeak',
  autre: 'genericError',
};

// Codes lus dans le corps du refus (à la racine, ou sous `errors`).
export function codesInscription(corps) {
  const brut = corps && typeof corps === 'object'
    ? (corps.codes || (corps.errors && typeof corps.errors === 'object' ? corps.errors.codes : null))
    : null;
  return brut && typeof brut === 'object' && !Array.isArray(brut) ? brut : null;
}

// Clé de traduction du premier code connu ; code inconnu ou absent :
// message générique traduit.
export function cleErreurInscription(codes) {
  if (codes && typeof codes === 'object') {
    for (const code of Object.values(codes)) {
      if (typeof code === 'string' && Object.prototype.hasOwnProperty.call(CLES, code) && code !== 'autre') return CLES[code];
    }
  }
  return 'genericError';
}
