// Case de saisie touchée : juste au-dessus du clavier, avec un petit espace,
// jamais collée ni cachée (demande du user, 25/12/2026, les 4 apps).
// iOS : une fois le clavier ouvert, ou à chaque case touchée clavier ouvert,
// la case est mesurée ; si elle n'est pas dégagée, la liste qui la contient
// défile de ce qui manque seulement. Android et web : le système s'en charge.
import { Keyboard, Platform, ScrollView, TextInput } from 'react-native';

export const MARGE = 12;
const ECART_HAUT = 8;

const listes = new Set();
let hautClavier = null;
let derniereCase = null;
let minuterie = null;
let depassee = null;

// Points à faire défiler : le bas de la case à `marge` du clavier, sans que son
// haut passe au-dessus de la liste. 0 = rien à faire.
export const calculerDecalage = ({ caseHaut, caseBas, clavier, listeHaut, marge = MARGE }) => {
  const decalage = Math.min(caseBas + marge - clavier, caseHaut - (listeHaut + ECART_HAUT));
  return decalage > 2 ? decalage : 0;
};

// Position de repos d'une liste laissée plus bas que la fin de son contenu.
// null = elle n'a pas dépassé.
export const positionDeRepos = ({ listeHaut, listeHauteur, contenuHaut, contenuHauteur }) =>
  contenuHaut < listeHaut && contenuHaut + contenuHauteur < listeHaut + listeHauteur - 1
    ? Math.max(0, contenuHauteur - listeHauteur)
    : null;

const mesurer = (vue) =>
  new Promise((resolve) => {
    if (!vue || typeof vue.measureInWindow !== 'function') {
      resolve(null);
      return;
    }
    try {
      vue.measureInWindow((x, y, w, h) => resolve({ y, h }));
    } catch {
      resolve(null);
    }
  });

const verifier = async () => {
  const clavier = hautClavier;
  const champ = TextInput.State?.currentlyFocusedInput?.();
  if (clavier == null || !champ) return;
  const c = await mesurer(champ);
  if (!c || !(c.h > 0) || c.y + c.h + MARGE <= clavier) return; // déjà dégagée
  let choix = null;
  for (const liste of [...listes]) {
    const p = liste.props || {};
    if (p.horizontal || p.inverted || p.scrollEnabled === false) continue;
    const l = await mesurer(liste.getNativeScrollRef?.());
    if (!l || !(l.h > 0) || c.y < l.y - 1 || c.y > l.y + l.h) continue;
    if (!choix || l.h < choix.l.h) choix = { liste, l };
  }
  if (!choix || hautClavier !== clavier) return;
  const { liste, l } = choix;
  const decalage = calculerDecalage({
    caseHaut: c.y, caseBas: c.y + c.h, clavier, listeHaut: l.y,
  });
  const contenu = await mesurer(liste.getInnerViewRef?.());
  if (!decalage || !contenu || hautClavier !== clavier) return;
  // Case tout en bas de la page : le défilement s'arrêterait à la fin du
  // contenu. Permission retirée aussitôt.
  const vue = liste.getNativeScrollRef();
  const depasser = (oui) => {
    try {
      vue.setNativeProps?.({ scrollToOverflowEnabled: oui });
    } catch {}
  };
  depasser(true);
  liste.scrollTo({ y: l.y - contenu.y + decalage, animated: true });
  depassee = liste;
  setTimeout(() => depasser(false), 400);
};

const remettre = async () => {
  const liste = depassee;
  depassee = null;
  if (!liste || !listes.has(liste)) return;
  const [l, contenu] = await Promise.all([
    mesurer(liste.getNativeScrollRef?.()),
    mesurer(liste.getInnerViewRef?.()),
  ]);
  if (!l || !contenu || hautClavier != null) return;
  const y = positionDeRepos({
    listeHaut: l.y, listeHauteur: l.h, contenuHaut: contenu.y, contenuHauteur: contenu.h,
  });
  if (y != null) liste.scrollTo({ y, animated: true });
};

const planifier = (faire, delai) => {
  clearTimeout(minuterie);
  minuterie = setTimeout(() => faire().catch(() => {}), delai);
};

// ScrollView n'exporte qu'une enveloppe : la vraie classe est le type de
// l'élément qu'elle rend.
export const classeDeListe = (enveloppe) => {
  try {
    const rendre = typeof enveloppe === 'function' ? enveloppe : enveloppe.render;
    const classe = rendre({}, null)?.type;
    return classe?.prototype?.componentDidMount ? classe : null;
  } catch {
    return null;
  }
};

export const suivreListes = (classe) => {
  const proto = classe?.prototype;
  if (!proto || proto.__remonteCases) return;
  proto.__remonteCases = true;
  const { componentDidMount: monter, componentWillUnmount: demonter } = proto;
  proto.componentDidMount = function (...a) {
    listes.add(this);
    return monter.apply(this, a);
  };
  proto.componentWillUnmount = function (...a) {
    listes.delete(this);
    return demonter?.apply(this, a);
  };
};

let branche = false;
export function brancherClavierRemonteCases() {
  if (branche || Platform.OS !== 'ios') return;
  branche = true;
  const classe = classeDeListe(ScrollView);
  if (!classe) return;
  suivreListes(classe);
  Keyboard.addListener('keyboardDidShow', (e) => {
    hautClavier = e?.endCoordinates?.screenY ?? null;
    derniereCase = TextInput.State?.currentlyFocusedInput?.() ?? null;
    planifier(verifier, 80);
  });
  // iOS annonce aussi le clavier quand on passe d'une case à l'autre.
  Keyboard.addListener('keyboardWillShow', () => {
    const champ = TextInput.State?.currentlyFocusedInput?.() ?? null;
    if (hautClavier != null && champ !== derniereCase) {
      derniereCase = champ;
      planifier(verifier, 350);
    }
  });
  Keyboard.addListener('keyboardDidHide', () => {
    hautClavier = null;
    planifier(remettre, 80);
  });
}
