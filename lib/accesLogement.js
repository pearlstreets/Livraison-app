// Accès au logement du client (étage, ascenseur, code d'entrée, bâtiment,
// appartement, interphone, consignes), envoyé par le serveur dans `access`
// seulement au livreur ASSIGNÉ (null dans le pool, course annulée ou finie).
// Tous facultatifs côté client : seules les valeurs renseignées sont rendues.
// `avecNotes` : ajoute aussi la note du client (`deliveryNotes`) quand l'écran
// ne l'affiche pas déjà ailleurs.
const texte = (v) => (v == null ? '' : String(v).trim());
// Isolat gauche-à-droite (U+2066 … U+2069) : en arabe (RTL), un code comme
// « 4589* » resterait lu « *4589 » sans lui. Invisible à l'écran.
const ltr = (v) => `\u2066${v}\u2069`;

export function lignesAccesLogement(order, t, { avecNotes = true } = {}) {
  const a = order && order.access && typeof order.access === 'object' ? order.access : {};
  const lignes = [];

  const code = texte(a.door_code);
  if (code) lignes.push({ cle: 'code', icone: 'keypad-outline', libelle: t('accesCode'), valeur: ltr(code), important: true });

  if (a.floor != null && a.floor !== '' && Number.isFinite(Number(a.floor))) {
    const etage = Number(a.floor);
    lignes.push({ cle: 'etage', icone: 'layers-outline', libelle: t('accesEtage'), valeur: etage === 0 ? t('accesRdc') : String(etage) });
  }
  if (a.elevator === true || a.elevator === false) {
    lignes.push({ cle: 'ascenseur', icone: 'swap-vertical-outline', libelle: t('accesAscenseur'), valeur: t(a.elevator ? 'accesAscenseurOui' : 'accesAscenseurNon') });
  }

  const batiment = texte(a.building);
  if (batiment) lignes.push({ cle: 'batiment', icone: 'business-outline', libelle: t('accesBatiment'), valeur: ltr(batiment) });
  const appartement = texte(a.apartment);
  if (appartement) lignes.push({ cle: 'appartement', icone: 'home-outline', libelle: t('accesAppartement'), valeur: ltr(appartement) });
  const interphone = texte(a.intercom);
  if (interphone) lignes.push({ cle: 'interphone', icone: 'notifications-outline', libelle: t('accesInterphone'), valeur: ltr(interphone) });

  const notes = avecNotes ? texte(order && order.deliveryNotes) : '';
  const consignes = texte(a.delivery_instructions);
  // Consignes déjà reprises dans la note du client : affichées une seule fois.
  if (consignes && !(notes && notes.includes(consignes))) {
    lignes.push({ cle: 'consignes', icone: 'chatbox-ellipses-outline', libelle: t('accesConsignes'), valeur: consignes });
  }
  if (notes) lignes.push({ cle: 'notes', icone: 'document-text-outline', libelle: t('accesNoteClient'), valeur: notes });

  return lignes;
}
