/**
 * Mini-jeu « Drone express » : monde, physique, obstacles, bonus, score et sauvegarde.
 *
 * Logique pure (sans React) : l'écran screens/JeuDroneScreen.js l'utilise.
 *
 * Monde en unités : la hauteur vaut toujours HAUTEUR (1000), la largeur
 * dépend de l'écran (largeur en pixels / échelle). Même difficulté sur tous
 * les téléphones. Le monde est muté sur place (appelé à chaque image depuis
 * une boucle requestAnimationFrame), aucun React ici.
 *
 * Phases : 'pret' (le drone flotte, attend le premier toucher), 'vol',
 * 'chute' (obstacle touché, le drone pique jusqu'au sol), 'fini'.
 *
 * Sauvegarde (AsyncStorage) : records locaux du jeu dans
 * USER_JEU_DRONE_V1_<idUser|local> ({meilleurScore, meilleurNiveau}, lu par
 * l'écran Mini-jeux) ; la partie en cours passe par utils/jeux/sauvegardePartie.js.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import {cleSauvegardeJeu, entierJeu} from './commun';

export const JEU_DRONE = 'drone';

export const HAUTEUR = 1000;
export const SOL = 80; // hauteur de la rue en bas
export const GRAVITE = 3200; // unités / s², forte : le drone tombe vite
export const IMPULSION = 640; // impulsion sèche : saut d'environ 64 unités
export const CHUTE_MAX = 1000;
export const DT_MAX = 1 / 30; // dt borné : physique identique quel que soit le nombre d'images

// Boîte de collision du drone (demi-largeur, demi-hauteur), plus petite que
// le dessin pour rester indulgente.
export const DRONE_DX = 30;
export const DRONE_DY = 24;
export const DRONE_DESSIN = 72; // côté du dessin (drone + colis accroché)

export const LARGEUR_OBSTACLE = 70;
export const MARGE = 80; // morceau d'obstacle toujours visible en haut et en bas
export const TAILLE_BONUS = 52;

export const POINTS_PASSAGE = 1;
export const POINTS_COLIS = 5;
export const POINTS_CLIENT = 3;

// Bonus spéciaux (posés au milieu d'un passage, comme les colis) :
// bouclier (encaisse un choc, puis courte invincibilité), aimant (attrape les
// colis du passage et sert les clients quelle que soit la hauteur), points
// doublés. Un bonus au plus tous les BONUS_ECART obstacles, jamais au début.
export const BONUS = ['bouclier', 'aimant', 'double'];
export const DUREE_AIMANT = 8; // s
export const DUREE_DOUBLE = 10; // s
export const DUREE_INVINCIBLE = 1.2; // s après un choc encaissé par le bouclier
export const BONUS_RANG_MIN = 6; // premier bonus possible au 6e obstacle
export const BONUS_ECART = 8; // obstacles au moins entre deux bonus
export const BONUS_PROBA = 0.14; // chance par obstacle une fois l'écart respecté

// Paliers : tous les PALIER passages, médaille (bronze, argent, or, puis or)
// et nouveau décor (4 décors en boucle).
export const PALIER = 10;
export const NB_DECORS = 4;
export const MEDAILLES = ['bronze', 'argent', 'or'];

/** Niveau de palier atteint (0 avant le premier). */
export function niveauPalier(passes) {
  return Math.floor(Math.max(0, passes) / PALIER);
}

/** Médaille du niveau (null au niveau 0). */
export function medaille(niveau) {
  return niveau <= 0 ? null : MEDAILLES[Math.min(niveau, MEDAILLES.length) - 1];
}

/** Indice du décor du niveau. */
export function decorNiveau(niveau) {
  return Math.max(0, niveau) % NB_DECORS;
}

export const TYPES_HAUT = ['grue', 'enseigne', 'cables'];

// Cadence de toucher supposée pour un humain (s entre deux touchers) :
// sert à garantir que chaque passage reste atteignable.
const CADENCE_HUMAINE = 0.25;
/** Vitesse de montée moyenne en touchant toutes les CADENCE_HUMAINE s. */
export const MONTEE_HUMAINE = IMPULSION - (GRAVITE * CADENCE_HUMAINE) / 2;

// Générateur pseudo-aléatoire reproductible (mulberry32).
function aleatoire(m) {
  m.graine = (m.graine + 0x6d2b79f5) | 0;
  let x = m.graine;
  x = Math.imul(x ^ (x >>> 15), x | 1);
  x ^= x + Math.imul(x ^ (x >>> 7), x | 61);
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296;
}

function borner(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

/**
 * Réglages selon le nombre de passages déjà franchis (10 passages par niveau).
 * Courbe raide pour que la partie reste courte : le niveau 1 sert de prise en
 * main mais bouge déjà (obstacles mobiles dès le 2e passage, changements de
 * hauteur au dernier moment dès le 4e), les niveaux 2 et 3 accélèrent nettement,
 * les niveaux 4 à 6 deviennent durs, les niveaux 7 à 12 approchent du plus dur,
 * puis les niveaux 13 à 24 relèvent encore le plafond (obstacles mobiles plus
 * fréquents).
 * Au-delà, réglages figés au plus dur. Les motifs (voir MOTIFS) changent la
 * forme des séries d'obstacles d'un niveau à l'autre. La marge verticale reste
 * toujours calculée (ecartAtteignable) : chaque passage reste faisable.
 */
export function reglages(passes) {
  const p1 = borner(passes / 10, 0, 1);
  const p2 = borner((passes - 10) / 20, 0, 1);
  const p3 = borner((passes - 30) / 30, 0, 1);
  const p4 = borner((passes - 60) / 60, 0, 1);
  const p5 = borner((passes - 120) / 120, 0, 1);
  // Au-delà de 240 passages : la difficulté continue de monter, de moins en
  // moins vite (asymptote), jamais de plateau figé.
  const p6 = 1 - Math.exp(-Math.max(0, passes - 240) / 400);
  return {
    vitesse: 370 + 70 * p1 + 60 * p2 + 50 * p3 + 40 * p4, // 370 au départ, 590 au plus dur (déjà au bord de la cadence humaine)
    ecart: 225 - 15 * p1 - 15 * p2 - 10 * p3 - 10 * p4, // hauteur du passage libre (225 puis 175)
    espacement: 460 - 25 * p1 - 20 * p2 - 20 * p3 - 15 * p4, // distance entre deux obstacles (460 puis 380)
    // Part minimale du plus grand écart de hauteur atteignable entre deux passages.
    franc: 0.55 + 0.05 * p1 + 0.05 * p2 + 0.05 * p3 + 0.05 * p4,
    probaMouvement:
      passes < 2
        ? 0
        : 0.3 + 0.1 * p2 + 0.1 * p3 + 0.05 * p4 + 0.05 * p5 + 0.04 * p6, // 0,3 au 2e passage, 0,6 à 240, vers 0,64
    amplitude: passes < 2 ? 0 : 24 + 8 * p2 + 8 * p3 + 6 * p4, // 24 puis 46
    omega: 1.1 + 0.2 * p2 + 0.15 * p3 + 0.05 * p4 + 0.1 * p6, // vitesse de balancement des obstacles mobiles
    // Passage fixe qui change de hauteur quand le drone approche (signe visible avant).
    probaBascule:
      passes < 4 ? 0 : 0.15 + 0.05 * p1 + 0.05 * p2 + 0.05 * p3 + 0.05 * p4, // 0,15 puis 0,35
    // Force des rafales du motif vent (accélération verticale ajoutée à la gravité).
    vent: GRAVITE * (0.08 + 0.02 * p3 + 0.02 * p4 + 0.02 * p6),
  };
}

/**
 * Motifs : séries de 3 à 6 obstacles qui changent la forme du parcours, tirés
 * au hasard parmi ceux débloqués (rang du premier obstacle), jamais deux fois
 * de suite le même. Mêmes immeubles et mêmes pièges qu'avant, assemblés
 * autrement :
 * - libre : hauteurs franches, le plus souvent en alternance ;
 * - zigzag : toujours à l'opposé, au plus grand écart atteignable ;
 * - escalier : passages fixes toujours dans le même sens (montée ou
 *   descente en marches), jusqu'au bord de l'écran ;
 * - vague : obstacles mobiles à la suite, balancements décalés en vague ;
 * - serre : immeubles rapprochés, passages fixes, marches plus petites,
 *   rythme plus rapide ;
 * - pieges : changements de hauteur au dernier moment un passage sur deux,
 *   passages fixes entre deux pièges ;
 * - large : immeubles espacés mais tous mobiles et plus amples ;
 * - colis : pluie de colis, un dans chaque passage, marches douces (répit) ;
 * - vent : rafale qui pousse le drone vers le haut ou vers le bas pendant
 *   toute la série (annoncée), écarts recalculés avec le vent ;
 * - couloir : immeubles collés les uns aux autres, passage qui serpente
 *   doucement sur toute la longueur ;
 * - portes : chaque passage est fermé par des volets qui s'ouvrent à
 *   l'approche, toujours grands ouverts avant l'entrée du drone.
 */
export const MOTIFS = {
  libre: 0,
  zigzag: 0,
  escalier: 8,
  vague: 12,
  colis: 12,
  vent: 15,
  serre: 20,
  couloir: 25,
  pieges: 30,
  portes: 35,
  large: 40,
};
// Motifs annoncés au joueur quand leur premier obstacle devient le prochain.
export const MOTIFS_ANNONCES = ['colis', 'vent', 'couloir', 'portes'];
// Motifs de répit, de plus en plus rares au fil de la partie.
const MOTIFS_REPIT = ['libre', 'colis'];
// Motifs à passages fixes (ni balancement ni changement au dernier moment).
const MOTIFS_FIXES = ['serre', 'escalier', 'colis', 'vent', 'couloir', 'portes'];
export const COULOIR_PAS = 18; // glissement maximal du passage d'un tronçon de couloir au suivant
export const COULOIR_MARGE = 30; // passage du couloir un peu plus haut (le drone chevauche deux tronçons)
// Portes : les volets s'ouvrent quand le bord avant est à TEMPS_PORTE (tiré
// entre MIN et MAX) secondes du drone, en DUREE_PORTE secondes.
export const TEMPS_PORTE_MIN = 0.6; // s
export const TEMPS_PORTE_MAX = 0.85; // s
export const DUREE_PORTE = 0.25; // s
export const VENT_HAUT = 0.75; // part de la force pour une rafale vers le haut
export const VENT_LISSAGE = 6; // le vent s'installe et retombe en environ 0,3 s
const SERRE = 0.85; // part de l'espacement normal dans le motif serre
const LARGE = 1.2; // part de l'espacement normal dans le motif large
const AMPLE = 1.25; // amplitude des obstacles du motif large (bornée par les réglages des niveaux suivants)

function tirerMotif(m, rang) {
  const ouverts = Object.keys(MOTIFS).filter(
    k => rang >= MOTIFS[k] && k !== m.motif,
  );
  // Plus la partie avance, moins les motifs de répit (libre, pluie de colis)
  // sortent : poids qui baisse en continu, sans jamais disparaître.
  const repit = 1 - 0.7 * (1 - Math.exp(-Math.max(0, rang - 40) / 200));
  const poids = ouverts.map(k => (MOTIFS_REPIT.includes(k) ? repit : 1));
  let tirage = aleatoire(m) * poids.reduce((a, b) => a + b, 0);
  let choisi = ouverts[ouverts.length - 1];
  for (let i = 0; i < ouverts.length; i += 1) {
    tirage -= poids[i];
    if (tirage < 0) {
      choisi = ouverts[i];
      break;
    }
  }
  m.motif = choisi || 'libre';
  m.motifReste =
    m.motif === 'couloir'
      ? 5 + Math.floor(aleatoire(m) * 4) // 5 à 8 tronçons collés
      : 3 + Math.floor(aleatoire(m) * 4);
  // Rafale : vers le haut ou vers le bas, tirée une fois pour la série.
  m.ventSens = m.motif === 'vent' ? (aleatoire(m) < 0.5 ? -1 : 1) : 0;
}

/** Abscisse fixe du drone (unités). */
export function positionDrone(largeur) {
  return Math.round(Math.max(110, largeur * 0.28));
}

export function creerMonde(largeur, graine = Date.now()) {
  const l = Math.max(400, largeur || 600);
  const yDepart = (HAUTEUR - SOL) * 0.45;
  return {
    largeur: l,
    graine: graine | 0,
    phase: 'pret',
    t: 0,
    decor: 0, // distance parcourue, pour la parallaxe
    score: 0,
    passes: 0, // obstacles franchis
    colis: 0,
    clients: 0,
    yDepart,
    drone: {x: positionDrone(l), y: yDepart, vy: 0, angle: 0},
    obstacles: [],
    prochainId: 1,
    dernierCentre: yDepart,
    dernierAmp: 0,
    dernierSens: 0, // -1 : le dernier passage montait, 1 : il descendait
    tempsChute: 0,
    // Bonus spéciaux (sauvegardés avec le monde).
    bouclier: false,
    aimant: 0, // secondes restantes
    double: 0, // secondes restantes
    invincible: 0, // secondes restantes après un choc encaissé
    bonusPris: 0,
    dernierBonus: -99, // rang du dernier obstacle portant un bonus
    motif: 'libre', // forme de la série d'obstacles en cours (voir MOTIFS)
    motifReste: 3, // obstacles restants dans le motif en cours
    dernierPhi: 0, // balancement du dernier obstacle (motif vague)
    dernierVent: 0, // vent du dernier obstacle généré
    ventSens: 0, // sens de la rafale du motif vent en cours (-1 haut, 1 bas)
    vent: 0, // vent ressenti (lissé), unités / s², positif vers le bas
    ventCible: 0, // vent du prochain obstacle
  };
}

/** Multiplicateur de points en cours (bonus points doublés). */
export function multiplicateur(m) {
  return (m.double || 0) > 0 ? 2 : 1;
}

/** Bonus actifs, pour le HUD : { id, ratio } (ratio de temps restant, 1 pour le bouclier). */
export function bonusActifs(m) {
  const l = [];
  if (m.bouclier) l.push({id: 'bouclier', ratio: 1});
  if ((m.aimant || 0) > 0)
    l.push({id: 'aimant', ratio: m.aimant / DUREE_AIMANT});
  if ((m.double || 0) > 0)
    l.push({id: 'double', ratio: m.double / DUREE_DOUBLE});
  return l;
}

export function changerLargeur(m, largeur) {
  m.largeur = Math.max(400, largeur || m.largeur);
  m.drone.x = positionDrone(m.largeur);
}

// Changement de hauteur au dernier moment : déclenché quand le bord avant
// de l'obstacle est à TEMPS_BASCULE secondes du drone, glissement en
// DUREE_BASCULE secondes, toujours fini avant que le drone n'entre.
export const TEMPS_BASCULE = 0.65; // s
export const DUREE_BASCULE = 0.3; // s
export const BASCULE_MIN = 50; // unités, pour que le changement se voie

/** Centre actuel du passage (obstacles mobiles et changements au dernier moment). */
export function centreObstacle(o, t) {
  let c = o.amp ? o.centre + o.amp * Math.sin(o.phi + t * o.omega) : o.centre;
  if (o.bascule && o.basculeT != null && t > o.basculeT) {
    const x = Math.min(1, (t - o.basculeT) / DUREE_BASCULE);
    c += o.bascule * x * x * (3 - 2 * x);
  }
  return c;
}

/** Ouverture des volets d'un passage à portes (0 fermé, 1 ouvert ; 1 sans porte). */
export function ouverturePorte(o, t) {
  if (!o || !o.porte) return 1;
  if (o.porteT == null) return 0;
  const x = borner((t - o.porteT) / DUREE_PORTE, 0, 1);
  return x * x * (3 - 2 * x);
}

/**
 * Plus grand écart vertical franchissable entre deux passages dont les bords
 * gauches sont espacés de `distance`, à la vitesse `vitesse`, pour un passage
 * de hauteur `ecart`. Temps utile : entre la sortie du premier obstacle et
 * l'entrée dans le second, plus un quart de la marge libre dans chaque
 * passage. Montée : 60 % de la montée humaine. Descente : plus large (la
 * gravité aide) mais bornée pour rester contrôlable.
 * Vent (motif vent) : `ventBas` (vers le bas, freine la montée) et
 * `ventHaut` (vers le haut, freine la descente), en unités / s², réduisent
 * les écarts en proportion.
 */
export function ecartAtteignable(distance, vitesse, ecart, ventBas = 0, ventHaut = 0) {
  const duree = Math.max(
    0.2,
    (distance - LARGEUR_OBSTACLE - 2 * DRONE_DX) / vitesse,
  );
  const jeu = 0.25 * Math.max(0, ecart - 2 * DRONE_DY);
  const monteeVent = Math.max(
    0,
    IMPULSION - ((GRAVITE + Math.max(0, ventBas)) * CADENCE_HUMAINE) / 2,
  );
  const facteurMontee = Math.min(1, monteeVent / MONTEE_HUMAINE);
  const facteurDescente = borner(1 - (3 * Math.max(0, ventHaut)) / GRAVITE, 0, 1);
  return {
    montee: 0.6 * MONTEE_HUMAINE * duree * facteurMontee + jeu,
    descente: 0.9 * MONTEE_HUMAINE * duree * facteurDescente + jeu,
  };
}

/** Bornes du centre d'un passage pour garder MARGE en haut et en bas. */
export function bornesCentre(ecart, amp) {
  return {
    min: MARGE + ecart / 2 + amp,
    max: HAUTEUR - SOL - MARGE - ecart / 2 - amp,
  };
}

/** Ajoute un obstacle à droite du dernier (ou juste hors écran s'il n'y en a aucun). */
export function nouvelObstacle(m) {
  const r = reglages(m.passes + m.obstacles.filter(o => !o.franchi).length);
  const precedent = m.obstacles[m.obstacles.length - 1];
  const rangObs = m.passes + m.obstacles.length;
  let debutMotif = false;
  if (!(m.motifReste > 0) || !MOTIFS.hasOwnProperty(m.motif)) {
    tirerMotif(m, rangObs);
    debutMotif = true;
  }
  const motif = m.motif;
  m.motifReste -= 1;
  const fixe = MOTIFS_FIXES.includes(motif);
  // Couloir : à partir du 2e tronçon, collé au précédent (passage fixe).
  const couloirSuite =
    motif === 'couloir' && !debutMotif && !!precedent && !!precedent.couloir;
  // Serre : seulement derrière un passage fixe (sortir d'un obstacle mobile
  // demande le temps normal).
  const serre = motif === 'serre' && !(precedent && precedent.amp);
  const espace = couloirSuite
    ? LARGEUR_OBSTACLE
    : r.espacement * (serre ? SERRE : motif === 'large' ? LARGE : 1);
  const x = precedent ? precedent.x + espace : m.largeur + 60;
  const ecartO = r.ecart + (motif === 'couloir' ? COULOIR_MARGE : 0);
  // Rafale vers le haut un peu plus douce (elle freine la descente, que le
  // joueur ne peut pas accélérer).
  const vent =
    motif === 'vent'
      ? (m.ventSens || 1) * (r.vent || 0) * (m.ventSens < 0 ? VENT_HAUT : 1)
      : 0;
  // Vent le plus gênant entre ce passage et le précédent (le vent ressenti
  // passe de l'un à l'autre en douceur).
  const ventAvant = m.dernierVent || 0;
  const ventBas = Math.max(0, vent, ventAvant);
  const ventHaut = Math.max(0, -vent, -ventAvant);
  const tirageForme = aleatoire(m);
  const basculeVoulue =
    rangObs >= 4 &&
    r.probaBascule > 0 &&
    !fixe &&
    motif !== 'vague' &&
    motif !== 'large' &&
    (motif === 'pieges'
      ? !(precedent && precedent.bascule) // un piège sur deux, jamais collés
      : tirageForme < r.probaBascule);
  const mobile =
    !basculeVoulue &&
    r.probaMouvement > 0 &&
    !fixe &&
    motif !== 'pieges' &&
    (motif === 'vague' ||
      motif === 'large' ||
      tirageForme < r.probaBascule + r.probaMouvement);
  const amp = mobile
    ? motif === 'large'
      ? Math.min(46, r.amplitude * AMPLE)
      : r.amplitude
    : 0;
  const {montee, descente} = ecartAtteignable(
    espace,
    r.vitesse,
    r.ecart,
    ventBas,
    ventHaut,
  );
  // Les obstacles mobiles réduisent la marge de toute leur amplitude (pire moment du balancement).
  const reserve = amp + (m.dernierAmp || 0);
  const limMontee = Math.max(20, montee - reserve);
  const limDescente = Math.max(20, descente - reserve);
  const b = bornesCentre(ecartO, amp);
  const depart = borner(m.dernierCentre, b.min, b.max);
  // Hauteurs franches : le plus souvent à l'opposé du passage précédent
  // (en haut puis en bas), d'au moins `franc` fois le plus grand écart atteignable.
  const place = sens =>
    sens < 0
      ? Math.min(limMontee, depart - b.min)
      : Math.min(limDescente, b.max - depart);
  const tirageSens = aleatoire(m);
  const garder =
    motif === 'escalier'
      ? 1
      : motif === 'couloir'
      ? 0.75
      : motif === 'zigzag'
      ? 0
      : 0.2; // chance de garder le sens
  let sens = m.dernierSens
    ? tirageSens < garder
      ? m.dernierSens
      : -m.dernierSens
    : tirageSens < 0.5
    ? -1
    : 1;
  // L'escalier tourne plus tôt, loin des bords (on n'arrive pas collé au toit).
  const assez = motif === 'escalier' ? 1 : 0.5;
  if (couloirSuite) {
    if (place(sens) < COULOIR_PAS) sens = -sens;
  } else if (place(sens) < assez * (sens < 0 ? limMontee : limDescente)) {
    sens = -sens;
    if (motif === 'escalier') m.motifReste = 0; // bout de l'escalier : motif suivant
  }
  const maxi = Math.max(0, place(sens));
  const franc =
    motif === 'zigzag' ? Math.max(r.franc, 0.85) : r.franc;
  // Motif serre : immeubles rapprochés, marches plus petites (couloir sinueux).
  // Escalier : marches régulières, plus de la moitié de l'écart atteignable.
  const tiragePart = aleatoire(m);
  const part =
    motif === 'serre' || motif === 'colis'
      ? 0.3 + 0.3 * tiragePart
      : motif === 'escalier'
      ? 0.5 + 0.3 * tiragePart
      : franc + (1 - franc) * tiragePart;
  // Couloir : petit glissement d'un tronçon au suivant (au plus COULOIR_PAS).
  const centre = couloirSuite
    ? depart + sens * Math.min(maxi, COULOIR_PAS) * (0.4 + 0.6 * tiragePart)
    : depart + sens * maxi * part;
  // Changement au dernier moment : le passage s'affiche à `centre - bascule`
  // et glisse jusqu'à `centre`. Les deux hauteurs restent atteignables depuis le
  // passage précédent, et le glissement reste rattrapable en TEMPS_BASCULE.
  let bascule = 0;
  if (basculeVoulue) {
    const rattrapage = ecartAtteignable(
      r.vitesse * TEMPS_BASCULE + LARGEUR_OBSTACLE + 2 * DRONE_DX,
      r.vitesse,
      r.ecart,
      ventBas,
      ventHaut,
    );
    const tirageB = aleatoire(m);
    const taille = 0.65 + 0.35 * aleatoire(m);
    for (const s of tirageB < 0.5 ? [-1, 1] : [1, -1]) {
      // s < 0 : le passage remonte au dernier moment (le drone doit monter).
      // Même marge prudente vers le haut et vers le bas (montée).
      const grand = rattrapage.montee * taille;
      const avant = centre - s * grand;
      const ecartAvant = avant - depart;
      const ok =
        grand >= BASCULE_MIN &&
        avant >= b.min &&
        avant <= b.max &&
        (ecartAvant < 0 ? -ecartAvant <= limMontee : ecartAvant <= limDescente);
      if (ok) {
        bascule = s * grand;
        break;
      }
    }
  }
  const rang = rangObs;
  const tirage = aleatoire(m);
  // Couloir et portes : ni client ni colis (le passage suffit). Pluie de
  // colis : un colis dans chaque passage.
  const sansExtra = motif === 'couloir' || motif === 'portes';
  const client = !sansExtra && motif !== 'colis' && rang >= 4 && tirage < 0.13;
  const colis =
    !sansExtra && (motif === 'colis' || (!client && rang >= 2 && tirage > 0.8));
  // Bonus spécial : jamais avec un colis, au plus un tous les BONUS_ECART obstacles.
  let bonus = null;
  const dernierBonus = m.dernierBonus ?? -99;
  if (
    !colis &&
    !sansExtra &&
    rang >= BONUS_RANG_MIN &&
    rang - dernierBonus >= BONUS_ECART &&
    aleatoire(m) < BONUS_PROBA
  ) {
    const b = aleatoire(m);
    bonus = b < 0.36 ? 'bouclier' : b < 0.7 ? 'aimant' : 'double';
    m.dernierBonus = rang;
  }
  const o = {
    id: m.prochainId,
    x,
    largeur: LARGEUR_OBSTACLE,
    centre: centre - bascule,
    ecart: ecartO,
    amp,
    bascule, // glissement au dernier moment (0 : aucun)
    basculeT: null, // instant du déclenchement
    dBascule: r.vitesse * TEMPS_BASCULE, // distance de déclenchement

    omega:
      motif === 'vague'
        ? (r.omega || 1) * 1.25 // même cadence pour toute la vague
        : (r.omega || 1) * (1.0 + aleatoire(m) * 0.5),
    phi:
      motif === 'vague'
        ? (m.dernierPhi || 0) + 0.9 + aleatoire(m) * 0.4
        : aleatoire(m) * Math.PI * 2,
    haut: TYPES_HAUT[Math.floor(aleatoire(m) * TYPES_HAUT.length)],
    teinte: Math.floor(aleatoire(m) * 4),
    colis,
    colisPris: false,
    bonus,
    bonusPris: false,
    client,
    livre: false,
    franchi: false,
    vent, // rafale ressentie en approchant ce passage (0 : aucune)
    couloir: motif === 'couloir',
    porte: motif === 'portes',
    porteT: null, // instant où les volets commencent à s'ouvrir
    dPorte:
      motif === 'portes'
        ? r.vitesse *
          (TEMPS_PORTE_MIN + (TEMPS_PORTE_MAX - TEMPS_PORTE_MIN) * aleatoire(m))
        : 0,
    annonce: debutMotif && MOTIFS_ANNONCES.includes(motif) ? motif : null,
    annonceFaite: false,
  };
  // Couloir : même immeuble et même haut d'un tronçon à l'autre.
  if (couloirSuite) {
    o.haut = precedent.haut;
    o.teinte = precedent.teinte;
  }
  m.prochainId += 1;
  m.dernierCentre = centre;
  m.dernierAmp = amp;
  m.dernierVent = vent;
  m.dernierSens = sens;
  m.dernierPhi = o.phi;
  m.obstacles.push(o);
  return o;
}

/** Toucher de l'écran. Rend true si le toucher a fait quelque chose. */
export function impulsion(m) {
  if (m.phase === 'pret') {
    m.phase = 'vol';
    m.dernierCentre = m.drone.y;
    nouvelObstacle(m);
  }
  if (m.phase !== 'vol') return false;
  m.drone.vy = -IMPULSION;
  return true;
}

function toucheObstacle(d, o, t) {
  if (d.x + DRONE_DX <= o.x || d.x - DRONE_DX >= o.x + o.largeur) return false;
  const c = centreObstacle(o, t);
  // Volets encore fermés : le passage est réduit d'autant.
  const demi = (o.ecart / 2) * ouverturePorte(o, t);
  return d.y - DRONE_DY < c - demi || d.y + DRONE_DY > c + demi;
}

function toucheColis(d, o, t, aimant = false) {
  const cx = o.x + o.largeur / 2;
  if (Math.abs(d.x - cx) >= DRONE_DX + TAILLE_BONUS / 2) return false;
  if (aimant) return true; // l'aimant attrape le colis à toute hauteur
  const cy = centreObstacle(o, t);
  return Math.abs(d.y - cy) < DRONE_DY + TAILLE_BONUS / 2;
}

function prendreBonus(m, type, ev) {
  if (type === 'bouclier') m.bouclier = true;
  else if (type === 'aimant') m.aimant = DUREE_AIMANT;
  else if (type === 'double') m.double = DUREE_DOUBLE;
  m.bonusPris = (m.bonusPris || 0) + 1;
  ev.push({type: 'bonus', bonus: type});
}

// Choc encaissé par le bouclier : il disparaît, courte invincibilité.
function encaisser(m, ev) {
  m.bouclier = false;
  m.invincible = DUREE_INVINCIBLE;
  ev.push({type: 'bouclierPerdu'});
}

function crash(m, ev) {
  m.phase = 'chute';
  m.tempsChute = 0;
  m.drone.vy = Math.min(m.drone.vy, -260); // petit sursaut avant de piquer
  ev.push({type: 'crash'});
}

/**
 * Avance le monde de `dt` secondes (borné à DT_MAX). Rend la liste des
 * événements : passage, colis, client (avec points), liste (obstacles
 * ajoutés ou retirés), crash, sol (fin de la chute).
 */
export function avancer(m, dtBrut) {
  const ev = [];
  const dt = borner(Number(dtBrut) || 0, 0, DT_MAX);
  const d = m.drone;
  m.t += dt;

  if (m.phase === 'pret') {
    d.y = m.yDepart + Math.sin(m.t * 3) * 14;
    d.vy = 0;
    d.angle = Math.sin(m.t * 3 + 1) * 3;
    m.decor += 80 * dt;
    return ev;
  }
  if (m.phase === 'fini') return ev;

  if (m.phase === 'chute') {
    m.tempsChute += dt;
    d.vy = Math.min(CHUTE_MAX * 1.2, d.vy + GRAVITE * 1.2 * dt);
    d.y += d.vy * dt;
    d.angle += (110 - d.angle) * Math.min(1, dt * 6);
    if (d.y + DRONE_DY >= HAUTEUR - SOL) {
      d.y = HAUTEUR - SOL - DRONE_DY;
      m.phase = 'fini';
      ev.push({type: 'sol'});
    }
    return ev;
  }

  // Vol
  const r = reglages(m.passes);
  // Rafale : vent du prochain passage, installé en douceur.
  const prochain = m.obstacles.find(o => !o.franchi);
  const ventCible = prochain ? Number(prochain.vent) || 0 : 0;
  if (Math.sign(ventCible) !== Math.sign(m.ventCible || 0)) {
    ev.push(
      ventCible
        ? {type: 'vent', sens: Math.sign(ventCible)}
        : {type: 'ventFin'},
    );
  }
  m.ventCible = ventCible;
  m.vent =
    (Number(m.vent) || 0) +
    (ventCible - (Number(m.vent) || 0)) * Math.min(1, dt * VENT_LISSAGE);
  if (prochain && prochain.annonce && !prochain.annonceFaite) {
    prochain.annonceFaite = true;
    ev.push({type: 'motif', motif: prochain.annonce});
  }
  d.vy = Math.min(CHUTE_MAX, d.vy + (GRAVITE + m.vent) * dt);
  d.y += d.vy * dt;
  // Inclinaison : nez levé en montée, piqué en chute, un peu bousculé par le vent.
  const cible =
    (d.vy < 0 ? -18 : Math.min(70, d.vy * 0.075)) + m.vent * 0.012;
  d.angle += (cible - d.angle) * Math.min(1, dt * 12);
  const pas = r.vitesse * dt;
  m.decor += pas;

  // Minuteurs des bonus (points doublés, aimant, invincibilité).
  const mult = multiplicateur(m);
  const aimant = (m.aimant || 0) > 0;
  if (m.double > 0) {
    m.double = Math.max(0, m.double - dt);
    if (m.double === 0) ev.push({type: 'finBonus', bonus: 'double'});
  }
  if (m.aimant > 0) {
    m.aimant = Math.max(0, m.aimant - dt);
    if (m.aimant === 0) ev.push({type: 'finBonus', bonus: 'aimant'});
  }

  let changement = false;
  for (const o of m.obstacles) {
    o.x -= pas;
    if (
      o.bascule &&
      o.basculeT == null &&
      o.x - (d.x + DRONE_DX) <= (o.dBascule || r.vitesse * TEMPS_BASCULE)
    ) {
      o.basculeT = m.t;
      changement = true; // le signe disparaît, le passage glisse
    }
    if (o.porte && o.porteT == null && o.x - (d.x + DRONE_DX) <= o.dPorte) {
      o.porteT = m.t; // les volets s'ouvrent
    }
    if (!o.franchi && d.x > o.x + o.largeur) {
      o.franchi = true;
      m.passes += 1;
      m.score += POINTS_PASSAGE * mult;
      ev.push({type: 'passage', points: POINTS_PASSAGE * mult});
      if (m.passes % PALIER === 0) {
        const niveau = niveauPalier(m.passes);
        ev.push({
          type: 'palier',
          niveau,
          medaille: medaille(niveau),
          decor: decorNiveau(niveau),
        });
      }
      if (o.client && !o.livre && (aimant || d.y > centreObstacle(o, m.t))) {
        o.livre = true;
        m.clients += 1;
        m.score += POINTS_CLIENT * mult;
        changement = true;
        ev.push({type: 'client', points: POINTS_CLIENT * mult, id: o.id});
      }
    }
    if (o.colis && !o.colisPris && toucheColis(d, o, m.t, aimant)) {
      o.colisPris = true;
      m.colis += 1;
      m.score += POINTS_COLIS * mult;
      changement = true;
      ev.push({type: 'colis', points: POINTS_COLIS * mult, id: o.id});
    }
    if (o.bonus && !o.bonusPris && toucheColis(d, o, m.t, aimant)) {
      o.bonusPris = true;
      changement = true;
      prendreBonus(m, o.bonus, ev);
    }
  }

  // Recyclage : on retire ce qui est sorti à gauche, on ajoute à droite.
  const avant = m.obstacles.length;
  m.obstacles = m.obstacles.filter(o => o.x + o.largeur > -40);
  if (m.obstacles.length !== avant) changement = true;
  let dernier = m.obstacles[m.obstacles.length - 1];
  while (!dernier || dernier.x < m.largeur + 140) {
    dernier = nouvelObstacle(m);
    changement = true;
  }
  if (changement) ev.push({type: 'liste'});

  // Collisions : haut, sol, obstacles. Bouclier : le choc est encaissé ;
  // invincible : le drone rebondit sur le haut et le sol et traverse les obstacles.
  const dedans = m.obstacles.some(o => toucheObstacle(d, o, m.t));
  const bord = d.y - DRONE_DY <= 0 || d.y + DRONE_DY >= HAUTEUR - SOL;
  if ((dedans || bord) && !(m.invincible > 0) && m.bouclier) encaisser(m, ev);
  if (m.invincible > 0) {
    if (d.y - DRONE_DY <= 0) {
      d.y = DRONE_DY;
      d.vy = Math.max(0, d.vy);
    } else if (d.y + DRONE_DY >= HAUTEUR - SOL) {
      d.y = HAUTEUR - SOL - DRONE_DY;
      d.vy = -IMPULSION;
    }
    // L'invincibilité ne finit jamais au milieu d'un obstacle.
    m.invincible = dedans
      ? Math.max(m.invincible - dt, 0.05)
      : Math.max(0, m.invincible - dt);
    return ev;
  }
  if (bord) {
    if (d.y - DRONE_DY <= 0) d.y = DRONE_DY;
    crash(m, ev);
    return ev;
  }
  if (dedans) crash(m, ev);
  return ev;
}

/**
 * Niveau affiché et envoyé au classement : 1 au départ, +1 tous les PALIER
 * passages (niveauPalier + 1).
 */
export function niveauJeu(passes) {
  return niveauPalier(passes) + 1;
}

// Plafond de score par niveau atteint (pire cas impossible : chaque passage
// avec colis et client, toujours points doublés).
export const SCORE_MAX_PAR_NIVEAU =
  PALIER * 2 * (POINTS_PASSAGE + POINTS_COLIS + POINTS_CLIENT);

/** Records locaux sûrs (valeurs abîmées remplacées). */
export function nettoyerRecords(brut) {
  const b =
    brut && typeof brut === 'object' && !Array.isArray(brut) ? brut : {};
  return {
    meilleurScore: entierJeu(b.meilleurScore),
    meilleurNiveau: Math.max(1, entierJeu(b.meilleurNiveau, 1)),
  };
}

/** Records après une partie (score et passages de la partie). */
export function recordsApres(records, score, passes) {
  const r = nettoyerRecords(records);
  const s = entierJeu(score);
  const n = niveauJeu(entierJeu(passes));
  return {
    meilleurScore: Math.max(r.meilleurScore, s),
    meilleurNiveau: Math.max(r.meilleurNiveau, n),
  };
}

/**
 * Monde relu depuis une sauvegarde de reprise : null s'il est abîmé ou
 * terminé. Les champs de bonus absents (ancienne sauvegarde) sont remis à zéro.
 */
export function nettoyerMonde(brut) {
  try {
    if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return null;
    if (brut.phase !== 'vol' && brut.phase !== 'pret') return null;
    const d = brut.drone;
    if (
      !d ||
      !Number.isFinite(d.x) ||
      !Number.isFinite(d.y) ||
      !Array.isArray(brut.obstacles)
    )
      return null;
    const ok = brut.obstacles.every(
      o =>
        o &&
        Number.isFinite(o.x) &&
        Number.isFinite(o.centre) &&
        Number.isFinite(o.ecart),
    );
    if (!ok) return null;
    const base = creerMonde(brut.largeur, brut.graine);
    const passes = entierJeu(brut.passes);
    const m = {
      ...base,
      ...brut,
      passes,
      score: Math.min(
        SCORE_MAX_PAR_NIVEAU * niveauJeu(passes),
        entierJeu(brut.score),
      ),
      colis: entierJeu(brut.colis),
      clients: entierJeu(brut.clients),
      bouclier: !!brut.bouclier,
      aimant: Math.max(0, Math.min(DUREE_AIMANT, Number(brut.aimant) || 0)),
      double: Math.max(0, Math.min(DUREE_DOUBLE, Number(brut.double) || 0)),
      invincible: Math.max(
        0,
        Math.min(DUREE_INVINCIBLE, Number(brut.invincible) || 0),
      ),
      bonusPris: entierJeu(brut.bonusPris),
      dernierBonus: Number.isFinite(brut.dernierBonus)
        ? brut.dernierBonus
        : -99,
      vent: Number.isFinite(brut.vent) ? brut.vent : 0,
      ventCible: Number.isFinite(brut.ventCible) ? brut.ventCible : 0,
      dernierVent: Number.isFinite(brut.dernierVent) ? brut.dernierVent : 0,
      ventSens: brut.ventSens === -1 || brut.ventSens === 1 ? brut.ventSens : 0,
      drone: {
        x: d.x,
        y: d.y,
        vy: Number(d.vy) || 0,
        angle: Number(d.angle) || 0,
      },
    };
    return m;
  } catch (e) {
    return null;
  }
}

/** Records du jeu par compte livreur sur le téléphone : USER_JEU_DRONE_V1_<idUser|local>. */
export function cleSauvegarde(idUser) {
  return cleSauvegardeJeu(JEU_DRONE, idUser);
}

export async function chargerRecords(cle) {
  try {
    const texte = await AsyncStorage.getItem(cle);
    return nettoyerRecords(texte ? JSON.parse(texte) : null);
  } catch (e) {
    return nettoyerRecords(null);
  }
}

export async function enregistrerRecords(cle, records) {
  try {
    await AsyncStorage.setItem(cle, JSON.stringify(nettoyerRecords(records)));
  } catch (e) {
    // Mémoire indisponible : le record sera réécrit à la prochaine partie.
  }
}
