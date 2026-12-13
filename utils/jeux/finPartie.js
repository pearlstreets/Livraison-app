/**
 * Logique pure des fenêtres d'accueil et de fin des mini-jeux
 * (components/jeux/AccueilJeu.js, components/jeux/FinPartie.js), sans import
 * React Native : testée sous node (utils/__tests__/jeuxFinPartie.test.mjs).
 *
 * - scoreJusteDevant(liste, rang) : score de la place juste au-dessus dans la
 *   réponse du classement (null si premier ou absent de la liste).
 * - ligneClassement(bandeau, connecte) : quelle ligne de classement montrer.
 * - texteLigneClassement(ligne, t) : texte de cette ligne (clés jeuxFin*).
 * - dureeCompteur(score) : durée de la montée du gros score.
 * - etoilesFin(n) : 0 à 3, null = sans étoiles.
 */

function entier(x) {
  const n = Math.floor(Number(x));
  return Number.isFinite(n) && n > 0 ? n : 0;
}

/** Score de la place `rang - 1` dans la liste du classement, null sinon. */
export function scoreJusteDevant(liste, rang) {
  const r = entier(rang);
  if (r <= 1 || !Array.isArray(liste)) return null;
  const juste = liste.find(l => l && typeof l === 'object' && entier(l.rang) === r - 1);
  return juste ? entier(juste.score) : null;
}

/**
 * Ligne du classement : {type: 'connecter'} (sans compte), {type: 'premier'},
 * {type: 'ecart', rang, n} (points pour gagner une place), {type: 'rang', rang}
 * ou {type: 'voir'} (pas encore classé ou classement inconnu).
 * `bandeau` : useBandeauClassement ({rang, record, devant}).
 */
export function ligneClassement(bandeau, connecte) {
  if (!connecte) return {type: 'connecter'};
  const rang = entier(bandeau?.rang);
  if (rang <= 0) return {type: 'voir'};
  if (rang === 1) return {type: 'premier'};
  const devant = bandeau?.devant;
  const n = devant != null ? entier(devant) - entier(bandeau?.record) + 1 : 0;
  return n > 0 ? {type: 'ecart', rang, n} : {type: 'rang', rang};
}

/** 1840 devient « 1 840 » (même rendu que formaterNombre de BandeauClassement). */
export function grouperMilliers(n) {
  return String(entier(n)).replace(/\B(?=(\d{3})+(?!\d))/g, '\u202F');
}

/** Texte de la ligne du classement, avec la fonction de traduction du livreur. */
export function texteLigneClassement(ligne, t) {
  const rang = r => (r === 1 ? t('jeuxRang1') : t('jeuxRang', {n: r}));
  switch (ligne?.type) {
    case 'connecter':
      return t('jeuxFinConnecter');
    case 'premier':
      return t('jeuxFinPremier');
    case 'ecart':
      return t('jeuxFinEcart', {rang: rang(ligne.rang), n: grouperMilliers(ligne.n)});
    case 'rang':
      return t('jeuxFinRang', {rang: rang(ligne.rang)});
    default:
      return t('jeuxFinVoir');
  }
}

/** Durée du compteur : courte pour un petit score, 1,1 s au plus. */
export function dureeCompteur(score) {
  const s = entier(score);
  if (s <= 0) return 0;
  return Math.min(1100, 400 + Math.round(Math.log10(s + 1) * 180));
}

/** Nombre d'étoiles affichées : 0 à 3, null = pas d'étoiles. */
export function etoilesFin(n) {
  if (n == null) return null;
  return Math.max(0, Math.min(3, entier(n)));
}
