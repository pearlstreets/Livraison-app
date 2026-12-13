/**
 * Mini-jeu « Tournée des toits » (clé toits) : logique pure (sans React), testée par
 * utils/__tests__/jeuToits.test.mjs. Copie de l'app client (AppUser, utils/jeux/toits.js),
 * avec la sauvegarde de la partie en fin de fichier.
 *
 * Monde en unités de jeu : x vers la droite, y vers le HAUT, y = 0 au niveau
 * du trottoir. Le livreur est une boîte (x, y) = coin bas gauche, LARGEUR x HAUTEUR.
 *
 * Plateformes :
 *  - colonnes (`flottante: false`) : trottoir, toit, benne. Pleines du sol
 *    jusqu'à leur dessus : on se pose dessus, on bute sur leurs côtés.
 *  - flottantes (`flottante: true`) : échafaudage, auvent. On les traverse
 *    par-dessous, on se pose dessus par le haut.
 * Boîtes aux lettres et caisses bonus : blocs pleins, à frapper par-dessous
 * (une fois). La boîte donne un colis, la caisse une amélioration (grand
 * livreur, drone qui soulève le livreur, étoile, chrono, points doublés).
 *
 * Toujours faisable : la portée et la hauteur réelles du saut sont mesurées
 * avec la physique du jeu (`mesurerSaut`). Chaque trou reste sous
 * ECART_MAX, chaque marche sous MONTEE_MAX (montée comme descente, pour
 * pouvoir revenir), et chaque saut est rejoué (`simulerSaut`) avec une marge
 * pour un saut déclenché trop tôt. Aucun gêneur à l'atterrissage.
 *
 * Reprise sûre (`pointDeReprise`) : après une chute ou un coup, le livreur
 * revient un peu en arrière, sur un sol plein, loin des bords et des gêneurs,
 * et reste immobile (invincible) jusqu'au prochain geste.
 *
 * Terrains (`TERRAINS`) : un terrain différent à chaque niveau (ruelles,
 * chantier, canal, terrasses, usine, tours, balcons, docks), chacun avec ses
 * passages : ascenseurs de chantier (montent et descendent, s'arrêtent en bas
 * et en haut), bassins, fontaines et canaux (on y nage : on flotte, on avance
 * moins vite, un geste vers le haut fait remonter ou sortir), gouttières (on
 * y grimpe à coups de gestes vers le haut), bouches d'aération (glisser vers
 * le bas dessus : on passe dans le conduit et on ressort plus loin), conduits
 * et balcons en hauteur. Difficulté (`reglagesNiveau`) : douce mais nette dès
 * le niveau 1, en hausse à chaque niveau, plafonnée (jamais impossible).
 *
 * Plus de choses à faire en course (15/11) : chats de gouttière qui
 * patrouillent en bondissant (on passe dessous pendant le bond, ou on les
 * écarte en leur sautant dessus), bâches tendues sur un toit large (elles
 * renvoient le livreur assez haut pour une rangée de colis hors de portée
 * d'un saut), et colis en arc au-dessus des trous, sur la courbe du saut.
 *
 * Niveaux conçus (13/12, « trop barbant, toujours la même chose ») :
 *  - Mondes (`CHAPITRES`, NIVEAUX_PAR_MONDE = 4) : chaque monde introduit UNE
 *    mécanique (toits fragiles, plateformes mobiles, eau, gouttières, vent,
 *    glace…), d'abord en douceur au niveau 1 du monde, puis mêlée aux
 *    précédentes ; le niveau 4 est le château : arène finale et drone géant
 *    (`boss`) à battre en lui sautant dessus quand il pique. Un nouveau gêneur
 *    par monde (chat qui bondit, rival qui fonce, mouette qui pique, arroseur
 *    qui lance des bombes à eau).
 *  - Morceaux (`MORCEAUX`) : 26 passages conçus à la main (cascade de toits
 *    fragiles, couloir de pigeons, trampolines, cachette au-dessus d'une
 *    bâche, montagnes russes de nacelles, escalade de gouttières, rafales…),
 *    tirés selon la graine de la partie avec un rythme tension / répit qui se
 *    resserre au fil des niveaux.
 *  - Drapeau de mi-parcours (`drapeaux`) : après une vie perdue, on repart du
 *    dernier drapeau pris (ou du départ). 3 colis dorés cachés (`speciaux`) et
 *    1 à 3 étoiles en fin de niveau (livré, 3 colis dorés, aucune vie perdue).
 */

import AsyncStorage from '@react-native-async-storage/async-storage';
import {cleSauvegardeJeu, entierJeu} from './commun';

export const JEU_TOITS = 'toits';

// ---- Physique (unités par seconde) ----
export const LARGEUR = 20;
export const HAUTEUR = 30;
export const HAUTEUR_ACCROUPI = 16; // accroupi : on passe sous les pigeons bas
export const FREIN_ACCROUPI = 0.55; // et on avance plus lentement
export const VITESSE = 165;
const ACCEL_SOL = 1500;
const ACCEL_AIR = 1000;
const FREIN_SOL = 1900;
const FREIN_AIR = 260;
const GRAVITE = 1900;
const GRAVITE_TENUE = 950; // saut maintenu : montée plus longue
const TENUE_MAX = 0.24;
const SAUT = 560;
const COUPE_SAUT = 220; // saut relâché tôt : petit saut
const CHUTE_MAX = 820;
const COYOTE = 0.09; // saut accepté juste après le bord
const TAMPON = 0.12; // saut demandé juste avant de toucher le sol
const REBOND = 420;
const REBOND_TENU = 560;
const PAS_MAX = 1 / 120;
// Drone (caisse bonus) : il soulève le livreur, chaque geste vers le haut relance, descente planée.
const GRAVITE_VOL = 700;
// Ressort posé sur un toit : il renvoie le livreur bien plus haut qu'un saut (geste tenu : encore plus haut).
export const RESSORT = 960;
export const RESSORT_TENU = 1060;
export const TAILLE_RESSORT = { w: 24, h: 14 };
// Étages : passerelles empilées au-dessus d'un toit, une marche franchissable d'un saut entre deux.
export const MARCHE_ETAGE = 70;
// Bâche tendue sur un toit large : renvoi plus haut qu'un saut, assez court pour retomber sur le même toit.
export const BACHE = 820;
export const TAILLE_BACHE = { w: 30, h: 10 };
export const DEGAGEMENT_BACHE = 150; // de chaque côté de la bâche : la retombée reste sur le toit
export const HAUT_COLIS_BACHE = 178; // colis au-dessus de la bâche : hors de portée d'un saut normal
// Chat de gouttière : il patrouille en bondissant ; pendant le bond, on passe dessous.
export const CHAT_SAUT = 40;
const CHUTE_VOL = 110;
const PLAFOND_VOL = 330;

// Nage : dans l'eau, le livreur flotte (poussée), avance moins vite ; un geste
// vers le haut le fait remonter (brasse) ou sortir de l'eau (tête dehors).
export const NAGE = {
  vitesse: 0.55, gravite: 520, poussee: 980, trainee: 2.4, plongeeMax: 110, brasse: 300, sortie: 560, plongee: 700,
};
export const GRIMPE = 420; // geste vers le haut contre une gouttière : le livreur grimpe
const GLISSE = 60; // contre une gouttière, il glisse lentement au lieu de tomber
export const PASSAGE = { duree: 0.7, sortie: 380 }; // bouche d'aération : durée du conduit, élan à la sortie
// Plongée (bassin profond entre deux immeubles) : tout entier sous l'eau, le livreur remonte
// lentement (poussée nette `flotte`) ; ouvertures des murs d'algues d'au moins `ouvertureMin` ;
// entrée et sortie du bassin toujours libres (`zoneEntree`, `zoneSortie`).
export const PLONGEE = { flotte: 140, profondeurMin: 150, ouvertureMin: 64, zoneEntree: 70, zoneSortie: 80, hautMin: 130 };
// Oxygène : il baisse tête sous l'eau (plein en `duree` secondes), remonte vite à la surface.
export const OXYGENE = { duree: 9, recharge: 2.5 };
// Plaque de glace (monde hiver) : on accélère et on freine moins bien, sans jamais filer au bord.
export const GLACE = { accel: 0.45, frein: 0.25, bord: 120 };
// Tornade (monde désert) : annoncée `alerte` secondes, elle pousse le livreur posé au sol, jamais au-delà du bord.
export const TORNADE = { w: 56, h: 260, poussee: 70, alerte: 1.8, duree: 8 };
export const TAILLES_POISSONS = { poisson: { w: 22, h: 12 }, requin: { w: 54, h: 22 } };

export const SOL_ECRAN = 40; // marge sous le trottoir à l'écran
export const LIMITE_CHUTE = -70; // en dessous : vie perdue
export const VIES = 3;
const RESERVE_TEMPS = 12; // secondes rendues après un chrono épuisé
export const MARGE_SAUT = 24; // saut faisable même déclenché 24 unités trop tôt

export const PALIER_PIECES = 25; // tous les 25 colis : une vie, sinon un aimant (10 rendait le jeu sans enjeu)
export const INVUL_REPRISE = 2; // secondes d'invincibilité après la reprise
export const DUREES = { aimant: 8, vol: 5, etoile: 6, double: 10, sprint: 6, doubleSaut: 10 };
export const BONUS_CAISSE = ['taille', 'vol', 'etoile', 'chrono', 'double'];
// Ordre des caisses : les pouvoirs forts (drone, étoile) une caisse sur quatre seulement.
const ORDRE_CAISSE = ['taille', 'chrono', 'double', 'vol', 'taille', 'etoile', 'chrono', 'double'];
// Boîte aux lettres : jamais vide. Un colis le plus souvent, et de temps en temps un petit pouvoir
// (sprint, double saut, aimant), chacun avec son objet qui jaillit de la boîte.
export const RECOMPENSES_BOITE = ['colis', 'sprint', 'colis', 'doubleSaut', 'colis', 'aimant'];
export const DUREE_SORTIE = 1.1; // secondes : objet qui jaillit d'une boîte ou d'une caisse
export const SPRINT = 1.35; // vitesse et accélération multipliées pendant le sprint
export const DOUBLE_SAUT = 0.92; // second saut en l'air : 92 % d'un saut normal
export const BONUS_CHRONO = 10; // secondes ajoutées au chrono par la caisse « chrono »
export const PROB_CAISSE = 0.45; // chance d'une caisse bonus sur un toit libre et assez large
const RAYON_AIMANT = 120;

// Reprise sûre et placement des gêneurs.
export const BORD_SUR = 36; // jamais à moins de 36 unités d'un bord
export const DISTANCE_SURE = 45; // aucun gêneur à moins de 45 unités
export const DEGAGEMENT_ATTERRISSAGE = 110; // début de toit sans gêneur
export const LARGEUR_MIN_GENEUR = 180;
// Premier trou du niveau, entre le trottoir de départ et le premier toit : court.
export const TROU_DEPART = { min: 32, max: 48 };
// Le trottoir de départ est reculé de 300 : le premier trou tombe avant x = 280, où commence le parcours.
export const DECALAGE_DEPART = 300;

export const POINTS = {
  colis: 10,
  boite: 50,
  caisse: 100,
  chien: 100,
  pigeon: 120,
  trottinette: 150,
  chat: 150,
  rival: 200,
  arroseur: 200,
  mouette: 150,
  livraison: 500,
  seconde: 20,
  special: 1000, // colis doré caché
  bossCoup: 300,
  boss: 2000,
  etoile: 500, // par étoile en plus de la première
};

export const TAILLES = {
  chien: { w: 26, h: 20 },
  pigeon: { w: 22, h: 16 },
  trottinette: { w: 28, h: 24 },
  chat: { w: 24, h: 18 },
  rival: { w: 28, h: 26 },
  arroseur: { w: 24, h: 30 },
  mouette: { w: 26, h: 16 },
  ballon: { w: 12, h: 12 },
  bombe: { w: 14, h: 14 },
  special: 20,
  colis: 18,
  boite: 22,
  porte: { w: 34, h: 50 },
};

// ---- Hasard reproductible ----
export function alea(graine) {
  let a = (Math.floor(graine) >>> 0) || 1;
  return () => {
    a = (a + 0x6D2B79F5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function borner(v, min, max) {
  return Math.max(min, Math.min(max, v));
}

// ---- Joueur ----
export function nouveauJoueur(x, y) {
  return {
    x, y, vx: 0, vy: 0, dir: 1, sol: null, coyote: 0, tampon: 0, tenue: 0,
    enSaut: false, recul: 0, course: 0, accroupi: false, vol: false,
    sprint: false, doubleSaut: false, sautAir: false, sautDouble: false,
  };
}

function recouvreX(j, s, marge) {
  return j.x + LARGEUR > s.x + marge && j.x < s.x + s.w - marge;
}

export function hautDe(s) {
  return s.boite ? s.y + s.h : s.y;
}

/**
 * Un pas de physique du livreur. `cmd` : { gauche, droite, sautTenu }.
 * Le saut demandé se pose avant via `j.tampon = TAMPON` (voir demanderSaut).
 * `j.vol` vrai : saut permis en l'air et descente planée.
 * `j.sprint` vrai : course plus rapide ; `j.doubleSaut` vrai : un second saut en l'air.
 * Rend la boîte frappée par-dessous, sinon null.
 * `env` (facultatif) : { eaux, gouttieres } du niveau. Sans `env`, tout est sec
 * (les simulations de saut de la génération).
 */
export function physiqueJoueur(j, plateformes, boites, cmd, dt, env) {
  const eau = env ? eauSous(j, env.eaux) : null;
  const gout = env && !j.sol && !eau ? gouttiereContre(j, env.gouttieres) : null;
  const algues = (env && env.algues) || [];
  j.dansEau = !!eau;
  j.eau = eau;
  // Plaque de glace sous le livreur : moins d'adhérence, à l'accélération comme au freinage.
  const cxGlace = j.x + LARGEUR / 2;
  const glace = !!(j.sol && j.sol.glace && cxGlace >= j.sol.glace.x1 && cxGlace <= j.sol.glace.x2);
  j.surGlace = glace;
  j.grimpe = false;
  const dir = (cmd.droite ? 1 : 0) - (cmd.gauche ? 1 : 0);
  if (j.recul > 0) j.recul -= dt;
  if (dir && j.recul <= 0) {
    const acc = (j.sol ? ACCEL_SOL : ACCEL_AIR) * (glace ? GLACE.accel : 1);
    // Demi-tour : freinage plus vif, plus nerveux.
    const bonus = Math.sign(j.vx) === -dir ? 1.6 : 1;
    let vmax = j.accroupi ? VITESSE * FREIN_ACCROUPI : VITESSE;
    const elan = j.sprint && !j.accroupi && !eau ? SPRINT : 1;
    vmax *= elan;
    if (eau) vmax = VITESSE * NAGE.vitesse;
    j.vx = borner(j.vx + dir * acc * bonus * elan * dt, -vmax, vmax);
    j.dir = dir;
  } else {
    const frein = (j.sol ? FREIN_SOL * (glace ? GLACE.frein : 1) : FREIN_AIR * (eau ? 2 : 1)) * dt;
    j.vx = Math.abs(j.vx) <= frein ? 0 : j.vx - Math.sign(j.vx) * frein;
  }
  if (eau) j.vx = borner(j.vx, -VITESSE * NAGE.vitesse, VITESSE * NAGE.vitesse); // l'eau absorbe l'élan

  // Saut (avec tolérance au bord et à l'appui anticipé).
  if (j.sol) j.coyote = COYOTE; else j.coyote -= dt;
  if (j.sol) j.sautAir = true; // posé : le second saut en l'air est rechargé
  j.sautDouble = false;
  if (j.tampon > 0) j.tampon -= dt;
  if (eau && j.tampon > 0) {
    // Dans l'eau : tête dehors, on sort d'un vrai saut ; sous l'eau, une brasse fait remonter.
    const tete = j.y + HAUTEUR > eau.eau + 4;
    j.vy = tete ? NAGE.sortie : Math.max(j.vy, NAGE.brasse);
    j.enSaut = tete;
    j.tenue = 0;
    j.coyote = 0;
    j.tampon = 0;
    j.sol = null;
  } else if (gout && j.tampon > 0) {
    // Contre une gouttière : chaque geste vers le haut fait grimper.
    j.vy = Math.max(j.vy, GRIMPE);
    j.enSaut = true;
    j.tenue = 0;
    j.coyote = 0;
    j.tampon = 0;
    j.grimpe = true;
  } else if (j.tampon > 0 && (j.coyote > 0 || j.vol)) {
    j.vy = j.vol && !j.sol ? Math.max(j.vy, SAUT * 0.8) : SAUT;
    j.tenue = 0;
    j.coyote = 0;
    j.tampon = 0;
    j.sol = null;
    j.enSaut = true;
  } else if (j.tampon > 0 && j.doubleSaut && j.sautAir && !j.sol) {
    // Double saut : un second élan en l'air, une fois par saut.
    j.vy = Math.max(j.vy, SAUT * DOUBLE_SAUT);
    j.sautAir = false;
    j.sautDouble = true;
    j.tenue = 0;
    j.tampon = 0;
    j.enSaut = true;
  }
  let g = GRAVITE;
  if (j.enSaut && j.vy > 0) {
    if (cmd.sautTenu && j.tenue < TENUE_MAX) {
      g = GRAVITE_TENUE;
      j.tenue += dt;
    } else if (!cmd.sautTenu) {
      j.vy = Math.min(j.vy, COUPE_SAUT);
      j.enSaut = false;
    }
  }
  if (j.vol && j.vy < 0) g = GRAVITE_VOL;
  if (eau && !(j.enSaut && j.vy > 0)) {
    // Flottaison : la poussée grandit avec la part du livreur sous l'eau ; glisser vers le bas : il plonge.
    const im = borner((eau.eau - j.y) / HAUTEUR, 0, 1);
    // Bassin profond, tout entier sous l'eau : il remonte lentement, on a le temps de viser une ouverture.
    j.vy += (eau.profond && im >= 1 ? PLONGEE.flotte : NAGE.poussee * im - NAGE.gravite) * dt;
    if (cmd.bas) j.vy -= NAGE.plongee * dt;
    j.vy -= j.vy * NAGE.trainee * dt;
    j.vy = Math.max(-NAGE.plongeeMax, j.vy);
  } else {
    j.vy = Math.max(j.vol ? -CHUTE_VOL : -CHUTE_MAX, j.vy - g * dt);
    if (gout && j.vy < -GLISSE) j.vy = -GLISSE;
  }

  // Horizontal : on bute sur les côtés des colonnes et des boîtes.
  j.x += j.vx * dt;
  for (let i = 0; i < plateformes.length; i += 1) {
    const s = plateformes[i];
    if (s.flottante || s.effondre) continue;
    if (j.y < s.y - 0.01 && recouvreX(j, s, 0)) {
      if (j.x + LARGEUR / 2 < s.x + s.w / 2) j.x = s.x - LARGEUR; else j.x = s.x + s.w;
      j.vx = 0;
    }
  }
  for (let i = 0; i < boites.length; i += 1) {
    const b = boites[i];
    if (j.y < b.y + b.h - 0.01 && j.y + HAUTEUR > b.y + 0.01 && recouvreX(j, b, 0)) {
      if (j.x + LARGEUR / 2 < b.x + b.w / 2) j.x = b.x - LARGEUR; else j.x = b.x + b.w;
      j.vx = 0;
    }
  }
  // Murs d'algues : pleins, on bute dessus de côté comme sur une boîte.
  for (let i = 0; i < algues.length; i += 1) {
    const a = algues[i];
    if (j.y < a.y + a.h - 0.01 && j.y + HAUTEUR > a.y + 0.01 && recouvreX(j, a, 0)) {
      if (j.x + LARGEUR / 2 < a.x + a.w / 2) j.x = a.x - LARGEUR; else j.x = a.x + a.w;
      j.vx = 0;
    }
  }

  // Vertical : on se pose par le haut, on frappe les boîtes par-dessous.
  const avant = j.y;
  j.y += j.vy * dt;
  if (j.vol && j.y > PLAFOND_VOL) {
    j.y = PLAFOND_VOL;
    j.vy = Math.min(0, j.vy);
  }
  j.sol = null;
  let frappee = null;
  if (j.vy <= 0) {
    let meilleur = null;
    const tester = (s) => {
      if (s.effondre) return;
      const haut = hautDe(s);
      if (recouvreX(j, s, 2) && avant >= haut - 0.01 && j.y <= haut && (!meilleur || haut > hautDe(meilleur))) {
        meilleur = s;
      }
    };
    plateformes.forEach(tester);
    boites.forEach(tester);
    if (meilleur) {
      j.y = hautDe(meilleur);
      j.vy = 0;
      j.sol = meilleur;
      j.enSaut = false;
    }
  } else {
    for (let i = 0; i < boites.length; i += 1) {
      const b = boites[i];
      if (recouvreX(j, b, 3) && avant + HAUTEUR <= b.y + 0.01 && j.y + HAUTEUR > b.y) {
        j.y = b.y - HAUTEUR;
        j.vy = 0;
        j.enSaut = false;
        frappee = b;
        break;
      }
    }
  }
  // Algues par-dessus ou par-dessous : on s'y arrête (sans s'y poser), la poussée de l'eau fait le reste.
  for (let i = 0; i < algues.length; i += 1) {
    const a = algues[i];
    if (!recouvreX(j, a, 0)) continue;
    if (j.vy <= 0 && avant >= a.y + a.h - 0.01 && j.y < a.y + a.h) {
      j.y = a.y + a.h;
      j.vy = 0;
    } else if (j.vy > 0 && avant + HAUTEUR <= a.y + 0.01 && j.y + HAUTEUR > a.y) {
      j.y = a.y - HAUTEUR;
      j.vy = 0;
    }
  }
  if (j.sol && Math.abs(j.vx) > 1) j.course += Math.abs(j.vx) * dt; else if (j.sol) j.course = 0;
  return frappee;
}

export function demanderSaut(j) {
  j.tampon = TAMPON;
}

/** Bassin dans lequel le livreur nage (centre au-dessus, pieds sous la surface), sinon null. */
export function eauSous(j, eaux) {
  if (!eaux || !eaux.length) return null;
  const cx = j.x + LARGEUR / 2;
  for (let i = 0; i < eaux.length; i += 1) {
    const e = eaux[i];
    if (cx > e.x && cx < e.x + e.w && j.y < e.eau && j.y > e.y - 2) return e;
  }
  return null;
}

/** Gouttière contre laquelle le livreur se tient (face gauche d'un immeuble), sinon null. */
export function gouttiereContre(j, gouttieres) {
  if (!gouttieres || !gouttieres.length) return null;
  for (let i = 0; i < gouttieres.length; i += 1) {
    const g = gouttieres[i];
    if (Math.abs(j.x + LARGEUR - g.x) < 3 && j.y < g.haut && j.y + HAUTEUR > g.bas) return g;
  }
  return null;
}

/**
 * Saut le plus long sur sol plat, élan pris, saut maintenu (le geste vers le
 * haut maintient le saut 0,3 s, plus que TENUE_MAX) : hauteur max atteinte
 * et distance parcourue avant de retomber à la même hauteur.
 */
export function mesurerSaut() {
  const sol = { x: -1e6, w: 2e6, y: 0 };
  const j = nouveauJoueur(0, 0);
  j.sol = sol;
  j.vx = VITESSE;
  demanderSaut(j);
  const cmd = { gauche: false, droite: true, sautTenu: true };
  let hauteur = 0;
  let duree = 0;
  for (let t = 0; t < 3; t += PAS_MAX) {
    physiqueJoueur(j, [sol], [], cmd, PAS_MAX);
    hauteur = Math.max(hauteur, j.y);
    if (t > 0.05 && j.sol) {
      duree = t;
      break;
    }
  }
  return { hauteur, portee: j.x, duree };
}

export const SAUT_MESURE = mesurerSaut();
// Bornes du niveau, avec marge : 72 % de la portée, 60 % de la hauteur.
export const ECART_MAX = Math.floor(SAUT_MESURE.portee * 0.72);
export const MONTEE_MAX = Math.floor(SAUT_MESURE.hauteur * 0.6);
export const RATIO_MAX = 0.72;

/**
 * Saut réel de `a` vers `b` : élan depuis `a`, droite maintenue, saut maintenu,
 * déclenché `avance` unités avant le dernier moment. Vrai si on se pose sur `b`.
 */
export function simulerSaut(a, b, avance = 0, plateformes = null, boites = []) {
  const liste = plateformes || [a, b];
  const j = nouveauJoueur(Math.max(a.x + 2, a.x + a.w - LARGEUR - 60), hautDe(a));
  j.sol = a;
  let declencheur = a.x + a.w - LARGEUR * 0.6 - avance;
  // Mur juste devant (marche collée, sortie de bassin) : on saute avant de le toucher.
  if (!b.flottante && b.y > hautDe(a)) declencheur = Math.min(declencheur, b.x - LARGEUR - 0.5 - avance);
  const cmd = { gauche: false, droite: true, sautTenu: true };
  let saute = false;
  const dt = PAS_MAX;
  for (let t = 0; t < 4; t += dt) {
    if (!saute && j.sol && j.x >= declencheur) {
      demanderSaut(j);
      saute = true;
    }
    // En descente au-dessus de `b` : on freine pour ne pas le dépasser.
    const centre = b.x + b.w / 2 - LARGEUR / 2;
    if (saute && j.vy < 0 && j.x >= centre - 4) {
      cmd.droite = false;
      cmd.gauche = j.vx > 0;
    } else {
      cmd.droite = true;
      cmd.gauche = false;
    }
    physiqueJoueur(j, liste, boites, cmd, dt);
    if (j.sol === b) return true;
    // Posé sur une boîte au-dessus de `b` : on est bien arrivé (on en redescend sur `b`).
    if (j.sol && j.sol.boite && j.sol.x >= b.x && j.sol.x + j.sol.w <= b.x + b.w) return true;
    if (saute && j.sol && j.sol !== a && j.sol !== b) return false;
    if (j.y < LIMITE_CHUTE) return false;
    // Coincé contre un mur sans avancer.
    if (saute && j.sol === a && j.vx === 0) return false;
  }
  return false;
}

export function peutSauter(a, b) {
  return simulerSaut(a, b, MARGE_SAUT) && simulerSaut(a, b, 0);
}

// Même trou vu dans l'autre sens (retour vers la gauche).
function miroir(p) {
  return { ...p, x: -(p.x + p.w) };
}
export function peutRevenir(a, b) {
  return peutSauter(miroir(b), miroir(a));
}

/**
 * Montée vers une passerelle au-dessus (étages) : départ arrêté sur `a`, juste
 * avant le bord gauche de `b`, saut maintenu vers la droite. Vrai si on se pose sur `b`.
 */
export function peutMonter(a, b) {
  const j = nouveauJoueur(Math.max(a.x + 2, b.x - LARGEUR - 10), hautDe(a));
  j.sol = a;
  demanderSaut(j);
  const cmd = { gauche: false, droite: true, sautTenu: true };
  for (let t = 0; t < 3; t += PAS_MAX) {
    const centre = b.x + b.w / 2 - LARGEUR / 2;
    if (j.vy < 0 && j.x >= centre - 4) {
      cmd.droite = false;
      cmd.gauche = j.vx > 0;
    }
    physiqueJoueur(j, [a, b], [], cmd, PAS_MAX);
    if (j.sol === b) return true;
    if (t > 0.05 && j.sol === a) return false;
    if (j.y < LIMITE_CHUTE) return false;
  }
  return false;
}

/**
 * Gouttière : `b` (immeuble plus haut, collé à `a`) porte une gouttière sur sa
 * face gauche. On avance vers la droite et on fait un geste vers le haut toutes
 * les 0,4 s. Vrai si on se pose sur le toit de `b`.
 */
export function peutGrimper(a, b) {
  const j = nouveauJoueur(Math.max(a.x + 2, b.x - LARGEUR - 40), hautDe(a));
  j.sol = a;
  const env = { eaux: [], gouttieres: [{ x: b.x, bas: hautDe(a), haut: b.y }] };
  const cmd = { gauche: false, droite: true, sautTenu: true };
  let geste = -1;
  for (let t = 0; t < 6; t += PAS_MAX) {
    if (t - geste >= 0.4) {
      demanderSaut(j);
      geste = t;
    }
    cmd.sautTenu = t - geste < 0.3;
    physiqueJoueur(j, [a, b], [], cmd, PAS_MAX, env);
    if (j.sol === b) return true;
    if (j.y < LIMITE_CHUTE) return false;
  }
  return false;
}

/**
 * Cachette : renvoyé par la bâche (debout dessus, à l'arrêt ou lancé), droite
 * maintenue puis freinée au-dessus de `plat`. Vrai si on se pose sur `plat`.
 */
export function peutRebondir(toit, bache, plat) {
  return [0, VITESSE].every((v0) => {
    const j = nouveauJoueur(bache.x + bache.w / 2 - LARGEUR / 2, hautDe(toit));
    j.vx = v0;
    j.vy = BACHE;
    const cmd = { gauche: false, droite: true, sautTenu: false };
    for (let t = 0; t < 3; t += PAS_MAX) {
      const centre = plat.x + plat.w / 2 - LARGEUR / 2;
      if (j.vy < 0 && j.x >= centre - 4) {
        cmd.droite = false;
        cmd.gauche = j.vx > 0;
      }
      physiqueJoueur(j, [toit, plat], [], cmd, PAS_MAX);
      if (j.sol === plat) return true;
      if (t > 0.05 && j.sol === toit) return false;
    }
    return false;
  });
}

/** Redescente d'une passerelle vers le toit dessous, en courant vers la droite : on retombe sur le toit. */
export function peutRedescendre(plat, toit) {
  const j = nouveauJoueur(plat.x + plat.w - LARGEUR - 2, plat.y);
  j.sol = plat;
  j.vx = VITESSE;
  for (let t = 0; t < 3; t += PAS_MAX) {
    physiqueJoueur(j, [toit, plat], [], { gauche: false, droite: true, sautTenu: false }, PAS_MAX);
    if (j.sol === toit) return j.x + LARGEUR <= toit.x + toit.w - 8;
    if (j.y < LIMITE_CHUTE) return false;
  }
  return false;
}

/** Intensité d'une rafale (0 à 1) à l'instant t : elle souffle la moitié de sa période. */
export function ventSouffle(v, t) {
  const u = (((t / v.periode + (v.phase || 0)) % 1) + 1) % 1;
  return u < 0.5 ? Math.sin((Math.PI * u) / 0.5) : 0;
}

/** Oxygène après `dt` : il baisse tête sous l'eau d'un bassin profond, remonte ailleurs. */
export function majOxygene(o, j, eau, dt) {
  const sous = !!(eau && eau.profond && j.y + HAUTEUR * 0.8 < eau.eau);
  return sous ? o - dt / OXYGENE.duree : Math.min(1, o + dt / OXYGENE.recharge);
}

/**
 * Plongée de `a` (rebord) vers `b` (immeuble d'en face, `b.plongee` : le bassin).
 * Livreur simulé avec la physique du jeu : il saute dans l'eau, reprend tout son
 * souffle à la surface avant chaque mur à passer sous l'eau, vise l'ouverture
 * (glisser vers le bas pour descendre, la poussée pour remonter), puis sort sur `b`
 * d'un geste vers le haut. Rend { ok, temps, oxygeneMin }.
 */
export function peutPlonger(a, b) {
  const pl = b && b.plongee;
  if (!pl) return { ok: false, temps: 0, oxygeneMin: 0 };
  const fond = { id: -1, x: pl.x, w: pl.w, y: pl.fond, flottante: false, type: 'fondPlongee' };
  const eau = { x: pl.x, w: pl.w, y: pl.fond, eau: pl.eau, profond: true };
  const env = { eaux: [eau], gouttieres: [], algues: pl.algues };
  const liste = [a, fond, b];
  const j = nouveauJoueur(a.x + a.w - LARGEUR - 40, hautDe(a));
  j.sol = a;
  const surface = pl.eau - 16;
  const tete = () => j.y + HAUTEUR > pl.eau - 4;
  let o = 1;
  let oMin = 1;
  let geste = -10;
  const pret = new Set();
  const dt = PAS_MAX;
  for (let t = 0; t < 60; t += dt) {
    const cmd = { gauche: false, droite: true, sautTenu: t - geste < 0.3, bas: false };
    const k = pl.murs.findIndex((w) => j.x < w.x + w.w);
    const mur = k >= 0 ? pl.murs[k] : null;
    if (j.dansEau) {
      if (mur && !mur.surface && !pret.has(k)) {
        // Avant de passer sous un mur : à la surface, oxygène plein, sans coller au mur.
        if (j.x + LARGEUR > mur.x - 30) cmd.droite = false;
        if (j.y < surface - 30 && j.vy < 40 && !tete()) {
          demanderSaut(j);
          geste = t;
        }
        if (tete() && o >= 0.999) pret.add(k);
      } else if (mur && !mur.surface) {
        if (j.y > mur.cible + 3) cmd.bas = true;
        else if (j.y < mur.cible - 40 && j.vy < 40 && !tete()) {
          demanderSaut(j);
          geste = t;
        }
      } else {
        // Mur à passer en surface, ou plus de mur : on remonte, puis on sort contre `b`.
        if (j.y < surface - 30 && j.vy < 40 && !tete()) {
          demanderSaut(j);
          geste = t;
        }
        if (!mur && tete() && j.x + LARGEUR > b.x - 40 && t - geste >= 0.4) {
          demanderSaut(j);
          geste = t;
        }
      }
    }
    cmd.sautTenu = t - geste < 0.3; // geste complet, comme à l'écran
    physiqueJoueur(j, liste, [], cmd, dt, env);
    o = majOxygene(o, j, j.eau, dt);
    oMin = Math.min(oMin, o);
    if (o <= 0) return { ok: false, temps: t, oxygeneMin: 0 };
    if (j.sol === b) return { ok: true, temps: t, oxygeneMin: oMin };
    if (j.y < LIMITE_CHUTE) return { ok: false, temps: t, oxygeneMin: oMin };
  }
  return { ok: false, temps: 60, oxygeneMin: oMin };
}

/**
 * Murs d'algues, poissons et colis d'un bassin profond entre x0 et x1 (surface
 * `eau`, fond `fond`). Murs : « fond » (on passe au-dessus, en surface),
 * « surface » (on passe dessous, au ras du fond), « milieu » (ouverture à
 * mi-hauteur). Poissons et requins patrouillent entre deux murs, jamais dans
 * une ouverture, jamais à l'entrée ni à la sortie, jamais près de la surface.
 */
function construireBassin(rng, x0, x1, eau, fond, diff, n, nbMurs) {
  const murs = [];
  const algues = [];
  const debut = x0 + PLONGEE.zoneEntree + 30;
  const finUtile = x1 - PLONGEE.zoneSortie - 30;
  const nb = Math.max(0, Math.min(nbMurs, Math.floor((finUtile - debut) / 120)));
  const pas = nb ? (finUtile - debut) / nb : 0;
  for (let k = 0; k < nb; k += 1) {
    const w = Math.round(entre(rng, 16, 22));
    const x = Math.round(debut + pas * (k + 0.5) + entre(rng, -0.15, 0.15) * pas - w / 2);
    const tirage = rng();
    const genre = k === 0 && n <= 2 ? 'fond' : tirage < 0.3 ? 'fond' : tirage < 0.65 ? 'surface' : 'milieu';
    const ouv = Math.round(entre(rng, PLONGEE.ouvertureMin, PLONGEE.ouvertureMin + 18));
    if (genre === 'fond') {
      const haut = Math.round(Math.max(fond + 40, eau - entre(rng, 56, 90)));
      murs.push({ x, w, genre, surface: true, cible: eau - 16 });
      algues.push({ x, y: fond, w, h: haut - fond, depuis: 'fond' });
    } else if (genre === 'surface') {
      const bas = fond + ouv;
      murs.push({ x, w, genre, surface: false, cible: fond });
      algues.push({ x, y: bas, w, h: eau - 2 - bas, depuis: 'surface' });
    } else {
      const a = Math.round(entre(rng, fond + 30, Math.max(fond + 30, eau - 2 - ouv - 30)));
      murs.push({ x, w, genre, surface: false, cible: a + (ouv - HAUTEUR) / 2 });
      algues.push({ x, y: fond, w, h: a - fond, depuis: 'fond' });
      algues.push({ x, y: a + ouv, w, h: eau - 2 - (a + ouv), depuis: 'surface' });
    }
  }
  // Tronçons d'eau libre entre l'entrée, les murs et la sortie.
  const bornes = [x0 + PLONGEE.zoneEntree];
  murs.forEach((m) => bornes.push(m.x, m.x + m.w));
  bornes.push(x1 - PLONGEE.zoneSortie);
  const troncons = [];
  for (let k = 0; k + 1 < bornes.length; k += 2) troncons.push([bornes[k], bornes[k + 1]]);
  const poissons = [];
  const colis = [];
  const hautMax = eau - 30; // bande de surface toujours sans poisson : on y reprend son souffle
  let requin = n >= 4 && rng() < 0.35 + 0.3 * diff;
  troncons.forEach(([g, d]) => {
    const largeur = d - g;
    if (largeur >= 60) {
      colis.push({ x: Math.round(g + largeur / 2 - TAILLES.colis / 2), y: Math.round(entre(rng, fond + 10, eau - 44)) });
    }
    const T = requin ? TAILLES_POISSONS.requin : TAILLES_POISSONS.poisson;
    const xa = g + 12;
    const xb = d - 12 - T.w;
    if (xb - xa < 30 || rng() > (requin ? 1 : 0.45 + 0.3 * diff)) return;
    const type = requin ? 'requin' : 'poisson';
    requin = false;
    const y = Math.round(entre(rng, fond + 8, hautMax - T.h - 4));
    const vit = type === 'requin' ? entre(rng, 60, 80) : entre(rng, 35, 55);
    poissons.push({
      type, x: Math.round(entre(rng, xa, xb)), y, base: y, x1: Math.round(xa), x2: Math.round(xb), w: T.w, h: T.h,
      dir: rng() < 0.5 ? 1 : -1, vit, phase: rng() * 6.28, charge: false, alerte: 0, repos: 0, temps: 0, actif: true,
    });
  });
  return { murs, algues, poissons, colis };
}

// ---- Génération des niveaux ----
function entre(rng, min, max) {
  return min + rng() * Math.max(0, max - min);
}

/**
 * Mondes visuels : ambiance de base (`decor` : jour, soir, nuit, pluie, lue par
 * la palette du décor), motifs des toits, couleurs propres (ciel, immeubles,
 * toits) et éléments de fond (`elements` : dessinés au loin ; `particules` :
 * à l'écran). L'ordre de jeu est celui des CHAPITRES.
 */
export const NIVEAUX_PAR_MONDE = 4; // 3 niveaux puis le château
export const MONDES = [
  { id: 'ville', decor: 'jour', motifs: ['tuiles', 'terrasse'], couleurs: {}, elements: [], particules: null },
  {
    id: 'port', decor: 'soir', motifs: ['briques', 'tuiles'],
    couleurs: { horizon: '#FBD0A6', loin: '#C98B7F', mer: '#3E6E8E', merClair: '#F6B07A' },
    elements: ['bateau'], particules: null,
  },
  {
    id: 'neons', decor: 'nuit', motifs: ['ardoise', 'terrasse'],
    couleurs: {
      ciel: '#170F33', cielHaut: '#110A28', horizon: '#3B2470', fond: '#24184A', fondHaut: '#2F2160',
      loin: '#2A1D55', fenetre: '#FF6FD8', nuage: '#2E2258',
    },
    elements: ['enseigne'], particules: null,
  },
  { id: 'pluie', decor: 'pluie', motifs: ['terrasse', 'ardoise'], couleurs: {}, elements: ['antenne'], particules: 'pluie' },
  {
    id: 'hiver', decor: 'jour', motifs: ['ardoise', 'tuiles'],
    couleurs: {
      ciel: '#DCE8F2', cielHaut: '#B8CEE2', horizon: '#F2F6FA', fond: '#B9C9D8', fondHaut: '#EEF4F9',
      loin: '#D3DFE9', toitBord: '#F4F8FB', trottoir: '#C6D0D9', bordure: '#FFFFFF', astre: '#FFE9A8', nuage: '#FFFFFF',
    },
    elements: ['sapin'], particules: 'neige', glace: true,
  },
  {
    id: 'chantier', decor: 'jour', motifs: ['briques', 'terrasse'],
    couleurs: {
      ciel: '#E8D6B0', cielHaut: '#D9BE8C', horizon: '#F6EAD0', fond: '#B9A88C', fondHaut: '#A8957A',
      loin: '#CDBFA6', planche: '#E8A33D', poteau: '#C98A1B', nuage: '#FBF3E2',
    },
    elements: ['grue'], particules: null,
  },
  {
    id: 'marche', decor: 'soir', motifs: ['tuiles', 'briques'],
    couleurs: {
      ciel: '#E9A15B', cielHaut: '#C9703F', horizon: '#F7D3A6', fond: '#9C5B3E', fondHaut: '#86472F',
      loin: '#C99474', toit: '#9E3D22', nuage: '#FFE2C4',
    },
    elements: ['arbre'], particules: 'feuilles', lampions: true,
  },
  {
    // Désert : ciel brûlant, dunes, toits en pisé, tempêtes de sable et tornades.
    id: 'desert', decor: 'jour', motifs: ['pise', 'terrasse'],
    couleurs: {
      ciel: '#F6C77A', cielHaut: '#E99A4B', horizon: '#FBE3B0', fond: '#D9A066', fondHaut: '#C98A55',
      loin: '#E8BC85', toit: '#B9733F', toitBord: '#E3B07A', trottoir: '#D8B07C', bordure: '#F1D2A2',
      astre: '#FFF3C4', nuage: '#FCEBD0', dune: '#E9B872', duneLoin: '#F2CD92',
    },
    elements: ['dune', 'cactus', 'palmier'], particules: 'sable', tornades: true, tempetes: true,
  },
  {
    // Jungle : végétation dense, lianes, cascades, temples au loin, eau verte.
    id: 'jungle', decor: 'jour', motifs: ['bambou', 'bois'],
    couleurs: {
      ciel: '#A8D8B0', cielHaut: '#6FB38A', horizon: '#D8F0C8', fond: '#3F7A4E', fondHaut: '#2F6640',
      loin: '#5E9A6A', toit: '#6B4A2B', toitBord: '#8DB255', trottoir: '#6E8B4E', bordure: '#9CC46A',
      astre: '#FFF6C9', nuage: '#E6F5E2',
    },
    elements: ['temple', 'cascade', 'palmier'], particules: 'lucioles', lianes: true, eauVerte: true,
  },
];

/**
 * Chapitres : l'ordre des mondes. Chaque monde introduit UNE mécanique
 * (`nouveaute`) et un gêneur (`geneur`, dès son niveau 2) ; `terrain` donne
 * les pierres de gué, le genre de bassin et la hauteur des immeubles. Après le
 * dernier, le tour recommence avec tout débloqué, toujours plus dur.
 */
export const CHAPITRES = [
  { monde: 'ville', terrain: 'ruelles', nouveaute: 'base', geneur: 'pigeon' },
  { monde: 'chantier', terrain: 'chantier', nouveaute: 'fragile', geneur: 'chat' },
  { monde: 'marche', terrain: 'docks', nouveaute: 'mobile', geneur: 'rival' },
  { monde: 'port', terrain: 'canal', nouveaute: 'eau', geneur: 'mouette' },
  { monde: 'pluie', terrain: 'usine', nouveaute: 'gouttiere', geneur: 'trottinette' },
  { monde: 'desert', terrain: 'terrasses', nouveaute: 'vent', geneur: 'arroseur' },
  { monde: 'hiver', terrain: 'balcons', nouveaute: 'glace', geneur: null },
  { monde: 'neons', terrain: 'tours', nouveaute: 'mixte', geneur: null },
  { monde: 'jungle', terrain: 'canal', nouveaute: 'tout', geneur: null },
];
export const MECANIQUES = ['base', 'fragile', 'mobile', 'eau', 'gouttiere', 'vent', 'glace', 'mixte', 'tout'];
const TOUS_GENEURS = ['chien', 'pigeon', 'chat', 'rival', 'mouette', 'trottinette', 'arroseur'];

/** Place du niveau dans les mondes : numéro du monde (sans fin), niveau 1 à 4, château, tour. */
export function chapitreNiveau(niveau) {
  const n = Math.max(1, Math.floor(niveau) || 1);
  const k = Math.floor((n - 1) / NIVEAUX_PAR_MONDE);
  const indice = k % CHAPITRES.length;
  const niveauDansMonde = ((n - 1) % NIVEAUX_PAR_MONDE) + 1;
  return {
    n, numero: k + 1, indice, tour: Math.floor(k / CHAPITRES.length), niveauDansMonde,
    chateau: niveauDansMonde === NIVEAUX_PAR_MONDE, def: CHAPITRES[indice],
  };
}

/** Mécaniques débloquées au niveau `n` (toutes dès le second tour). */
export function mecaniquesNiveau(niveau) {
  const c = chapitreNiveau(niveau);
  if (c.tour > 0) return new Set(MECANIQUES);
  return new Set(CHAPITRES.slice(0, c.indice + 1).map((x) => x.nouveaute));
}

/**
 * Plancher de gêneurs d'un niveau : 2 au niveau 1, un de plus à chaque monde
 * (tous les 4 niveaux, 8 au plus). Il ne redescend jamais d'un niveau au suivant.
 */
export function plancherGeneurs(niveau) {
  const n = Math.max(1, Math.floor(niveau) || 1);
  return Math.min(8, 2 + Math.floor((n - 1) / 4));
}

/**
 * Gêneurs visés (sur la place des toits) : le plancher, un de plus par monde passé et par niveau
 * dans le monde (un peu moins au début d'un monde, jamais sous le plancher).
 */
export function cibleGeneurs(niveau) {
  const c = chapitreNiveau(niveau);
  return plancherGeneurs(niveau) + Math.min(8, Math.floor((Math.max(1, Math.floor(niveau) || 1) - 1) / 4)) + c.niveauDansMonde - 1;
}

/** Toit qui peut porter une caisse ou une boîte du plancher : plein, large, ni bâche, ni étages, ni fragile, ni calme. */
function toitRecompense(p) {
  return !p.mobile && !p.flottante && !p.calme && !p.bache && !p.etage && !p.fragile && !p.arrivee
    && p.type !== 'benne' && p.type !== 'bassin' && p.w >= 170;
}

/** Places (x gauche d'une boîte) loin des bords : le milieu, ou deux places sur un toit de 300 et plus. */
function emplacementsRecompense(p) {
  const B = TAILLES.boite;
  const parts = p.w >= 300 ? [0.38, 0.7] : [0.5];
  return parts.map((u) => Math.round(p.x + p.w * u - B / 2));
}

/** Places de repli, si une boîte déjà posée gêne : décalées de 45, sur un toit assez large (loin des bords). */
function emplacementsRepli(p) {
  if (p.w < 230) return [];
  return emplacementsRecompense(p).flatMap((x) => [x - 45, x + 45]);
}

/** Récompenses minimales d'un niveau, hors caisse du départ. */
export const PLANCHER_CAISSES = 3;
export const PLANCHER_BOITES = 1;

/** Gêneurs du niveau : le chien d'abord, puis celui de chaque monde (dès son niveau 2). */
export function geneursNiveau(niveau) {
  const c = chapitreNiveau(niveau);
  if (c.tour > 0) return TOUS_GENEURS.slice();
  const types = ['chien'];
  CHAPITRES.slice(0, c.indice + 1).forEach((x, i) => {
    if (x.geneur && (i < c.indice || c.niveauDansMonde >= 2)) types.push(x.geneur);
  });
  return types;
}

/** Monde, ambiance et motif des toits d'un niveau, place dans le monde. */
export function decorNiveau(niveau) {
  const c = chapitreNiveau(niveau);
  const monde = mondeParId(c.def.monde);
  return {
    decor: monde.decor,
    motif: monde.motifs[(c.niveauDansMonde - 1 + c.tour) % monde.motifs.length],
    monde: monde.id,
    numeroMonde: c.numero,
    niveauDansMonde: c.niveauDansMonde,
    chateau: c.chateau,
    nouveaute: c.def.nouveaute,
  };
}

/** Monde (couleurs, éléments de fond, particules) d'après son id ; repli : la ville. */
export function mondeParId(id) {
  return MONDES.find((x) => x.id === id) || MONDES[0];
}

/**
 * Terrains : pierres de gué (`gue`), genre de bassin (`eau`) et hauteur
 * maximale des immeubles (`hautMax`) ; chaque monde a le sien (CHAPITRES).
 */
export const TERRAINS = [
  { id: 'ruelles', gue: ['auvent', 'balcon'], eau: 'fontaine', hautMax: 150 },
  { id: 'chantier', gue: ['echafaudage'], eau: 'bassin', hautMax: 200 },
  { id: 'canal', gue: ['auvent', 'conduit'], eau: 'canal', hautMax: 170 },
  { id: 'terrasses', gue: ['auvent'], eau: 'bassin', hautMax: 200 },
  { id: 'usine', gue: ['conduit'], eau: 'inonde', hautMax: 230 },
  { id: 'tours', gue: ['balcon', 'echafaudage'], eau: 'bassin', hautMax: 280 },
  { id: 'balcons', gue: ['balcon'], eau: 'inonde', hautMax: 240 },
  { id: 'docks', gue: ['conduit', 'auvent'], eau: 'canal', hautMax: 180 },
];

/** Terrain d'un niveau (celui de son monde) et mécanique mise en avant. */
export function terrainNiveau(niveau) {
  const c = chapitreNiveau(niveau);
  return { terrain: TERRAINS.find((t) => t.id === c.def.terrain) || TERRAINS[0], nouveaute: c.def.nouveaute };
}

/**
 * Difficulté raide et variée, jamais impossible. `diff` monte de 0,5 (niveau 1)
 * à 1 (niveau 8), `plus` (dur) ajoute une pente jusqu'au niveau 20, puis
 * `extra` une seconde pente jusqu'au niveau 40 (avant : plus rien ne bougeait
 * après le niveau 20) : trous plus larges, toits plus étroits, gêneurs plus
 * nombreux et plus rapides, toits fragiles qui cèdent plus vite, séries de
 * passages durs plus longues entre deux répits (`defis`), chrono plus serré,
 * drone du château plus résistant. Trous et marches restent sous les bornes
 * mesurées (RATIO_MAX, MONTEE_MAX, portée réelle du saut).
 */
export function reglagesNiveau(niveau) {
  const n = Math.max(1, Math.floor(niveau) || 1);
  const k = Math.min(1, (n - 1) / 7);
  const diff = 0.5 + 0.5 * (1 - (1 - k) ** 2);
  const plus = Math.min(1, Math.max(0, (n - 8) / 12));
  const extra = Math.min(1, Math.max(0, (n - 20) / 20));
  const longueur = Math.min(4300, 1700 + (n - 1) * 220);
  const facteur = 2.3 - 0.55 * diff - 0.25 * plus - 0.1 * extra;
  return {
    n,
    diff,
    dur: plus,
    extra,
    longueur,
    // Trous en part de la portée réelle du saut, jamais plus de RATIO_MAX.
    ratioMin: 0.3 + 0.3 * diff + 0.04 * plus + 0.02 * extra,
    ratioMax: Math.min(RATIO_MAX, 0.54 + 0.16 * diff + 0.02 * plus),
    // Marches (montée ou descente) entre deux plateformes.
    marche: Math.round(MONTEE_MAX * (0.65 + 0.35 * diff)),
    // Largeur des toits : de plus en plus étroits.
    largeurMin: Math.max(100, 190 - 75 * diff - 5 * plus - 10 * extra),
    // (assez larges en milieu de partie pour y loger un gêneur, voire deux)
    largeurMax: Math.max(220, 330 - 110 * diff),
    probMobile: 0.1 + 0.15 * diff + 0.05 * plus + 0.03 * extra,
    probFragile: 0.1 + 0.15 * diff + 0.05 * plus + 0.03 * extra,
    probEnchaine: 0.18 + 0.18 * diff + 0.05 * plus + 0.03 * extra,
    probGeneur: Math.min(0.95, 0.15 + 0.65 * diff + 0.12 * plus + 0.03 * extra),
    // Sections à étages (passerelles empilées et ressort) : une par niveau au moins, plus souvent ensuite.
    probEtage: 0.12 + 0.1 * diff,
    etagesMax: n >= 3 ? 3 : 2,
    vitesseGeneurs: 1 + 0.35 * diff + 0.2 * plus + 0.15 * extra,
    // Toits fragiles : répit après la traversée, de plus en plus court.
    repitFragile: Math.round((0.9 - 0.25 * diff - 0.05 * plus - 0.05 * extra) * 100) / 100,
    probCaisse: PROB_CAISSE,
    // Boîte aux lettres sur un toit large sans caisse ; colis en arc au-dessus d'un trou.
    probBoite: 0.72 + 0.1 * diff,
    probArc: 0.5 + 0.2 * diff,
    types: geneursNiveau(n),
    // Passages durs d'affilée en plus des deux de base entre deux répits (série = 2 + defis / 2).
    defis: n >= 2 ? Math.min(4 + Math.floor(extra * 2.5), 1 + Math.floor((n - 1) / 3)) : 0,
    // Drone du château : coups à lui porter.
    pvBoss: 3 + Math.floor(plus * 1.5 + extra * 1.5),
    // Chrono : le temps de course sans faute, fois un facteur qui se resserre
    // (genererNiveau ajoute le temps des ascenseurs, bassins, gouttières et du boss).
    limite: (longueur / VITESSE) * facteur + 15,
    facteur,
  };
}

/**
 * Morceaux de niveau conçus à la main, combinés selon la graine de la partie.
 * `meca` : mécaniques à avoir débloquées ; `tension` : 0 répit, 1 léger,
 * 2 moyen, 3 fort ; `min` : niveau minimum ; `geneur` : gêneur requis ;
 * `glace` : monde à glace seulement. Chacun est toujours faisable (chaque
 * saut passe par la vérification de genererNiveau).
 */
export const MORCEAUX = {
  toits: { meca: ['base'], tension: 1 }, // deux ou trois toits simples
  enchaine: { meca: ['base'], tension: 2 }, // petits toits rapprochés
  gue: { meca: ['base'], tension: 2 }, // auvents, balcons, échafaudages au-dessus du vide
  benne: { meca: ['base'], tension: 1 }, // benne sur le trottoir
  trampolines: { meca: ['base'], tension: 1, min: 2 }, // bâches en série
  gardes: { meca: ['base'], tension: 3, min: 3 }, // toit gardé par deux ou trois gêneurs
  couloirPigeons: { meca: ['base'], tension: 2, geneur: 'pigeon' }, // pigeons bas sur deux toits
  fragile: { meca: ['fragile'], tension: 2 }, // un à trois toits fragiles
  cascade: { meca: ['fragile'], tension: 3 }, // toits qui s'effondrent en cascade
  nacelle: { meca: ['mobile'], tension: 2 }, // nacelle au-dessus du vide
  nacelles: { meca: ['mobile'], tension: 3 }, // deux nacelles de suite
  ascenseur: { meca: ['mobile'], tension: 2 }, // ascenseur de chantier
  montagnes: { meca: ['mobile'], tension: 3 }, // plateformes qui montent et descendent
  mixte: { meca: ['fragile', 'mobile'], tension: 3 }, // tout mêlé, sans répit
  eau: { meca: ['eau'], tension: 1 }, // bassin, fontaine, canal
  plongee: { meca: ['eau'], tension: 3 }, // bassin profond, algues, poissons
  gouttiere: { meca: ['gouttiere'], tension: 2 }, // gouttière (liane dans la jungle)
  escalade: { meca: ['gouttiere'], tension: 3 }, // deux gouttières verticales
  bouche: { meca: ['gouttiere'], tension: 1 }, // passage secret par le conduit
  rafales: { meca: ['vent'], tension: 2 }, // vent qui pousse
  patinoire: { meca: ['glace'], tension: 2, glace: true }, // toits verglacés
  embuscade: { meca: ['mixte'], tension: 3, geneur: 'arroseur' }, // arroseur et rival
  repit: { meca: ['base'], tension: 0 }, // toit large et calme, caisse
  bache: { meca: ['base'], tension: 0 }, // bâche et colis en hauteur
  etage: { meca: ['base'], tension: 0 }, // passerelles empilées et ressort
  cachette: { meca: ['base'], tension: 0 }, // passerelle cachée au-dessus d'une bâche
};
// Morceaux mis en avant dans le monde de chaque mécanique (trois fois plus souvent, deux ou trois imposés).
export const SIGNATURES = {
  base: [],
  fragile: ['fragile', 'cascade'],
  mobile: ['nacelle', 'nacelles', 'ascenseur', 'montagnes'],
  eau: ['eau', 'plongee'],
  gouttiere: ['gouttiere', 'escalade', 'bouche'],
  vent: ['rafales'],
  glace: ['patinoire'],
  mixte: ['embuscade', 'mixte', 'gardes'],
  tout: ['escalade', 'plongee', 'mixte', 'cascade'],
};
// Première rencontre de chaque mécanique : le morceau qui l'introduit, en version douce.
export const DECOUVERTE = {
  fragile: 'fragile', mobile: 'nacelle', eau: 'eau', gouttiere: 'gouttiere', vent: 'rafales', glace: 'patinoire', mixte: 'embuscade', tout: 'escalade',
};
// Drone du château : en vol, hors de portée d'un saut (on ne le heurte pas en sautant) ; en bas, il frôle le sol.
export const HAUT_BOSS = Math.ceil(SAUT_MESURE.hauteur + HAUTEUR + 24);
export const BAS_BOSS = 24;
const GRAVITE_BALLON = 600;

// ---- Portée maximale d'un saut (physique réelle), mise en cache ----
const cachePortee = new Map();
function portee(a, b) {
  const dy = b.y - a.y;
  const cle = `${Math.round(a.w / 20)}_${Math.round(b.w / 20)}_${Math.round(dy / 6)}_${a.flottante ? 1 : 0}${b.flottante ? 1 : 0}`;
  if (cachePortee.has(cle)) return cachePortee.get(cle);
  const A = { x: 0, w: a.w, y: Math.max(0, -dy), flottante: !!a.flottante };
  let lo = 0;
  let hi = 175;
  const ok = (g) => peutSauter(A, { x: A.w + g, w: b.w, y: Math.max(0, dy), flottante: !!b.flottante });
  if (!ok(0)) {
    cachePortee.set(cle, 0);
    return 0;
  }
  for (let i = 0; i < 9; i += 1) {
    const mid = (lo + hi) / 2;
    if (ok(mid)) lo = mid; else hi = mid;
  }
  cachePortee.set(cle, lo);
  return lo;
}

// Positions extrêmes d'une plateforme mobile (sinon : elle-même).
export function etatsEntree(c) {
  const mo = c.mobile;
  if (!mo) return [c];
  if (mo.axe === 'x') return [{ ...c, x: mo.x0 - mo.amp, y: mo.y0 }];
  // Ascenseur : on y monte en bas, on en descend en haut.
  if (mo.ascenseur) return [{ ...c, x: mo.x0, y: mo.y0 - mo.amp }];
  return [{ ...c, x: mo.x0, y: mo.y0 - mo.amp }, { ...c, x: mo.x0, y: mo.y0 + mo.amp }];
}
export function etatsSortie(c) {
  const mo = c.mobile;
  if (!mo) return [c];
  if (mo.axe === 'x') return [{ ...c, x: mo.x0 + mo.amp, y: mo.y0 }];
  if (mo.ascenseur) return [{ ...c, x: mo.x0, y: mo.y0 + mo.amp }];
  return [{ ...c, x: mo.x0, y: mo.y0 - mo.amp }, { ...c, x: mo.x0, y: mo.y0 + mo.amp }];
}

/** Position d'une plateforme mobile à l'instant t (secondes de jeu). */
export function positionMobile(p, t) {
  const mo = p.mobile;
  // L'ascenseur marque un arrêt en bas et en haut (sinus écrêté).
  const o = mo.ascenseur
    ? borner(1.5 * Math.sin(t * mo.vit + mo.phase), -1, 1) * mo.amp
    : Math.sin(t * mo.vit + mo.phase) * mo.amp;
  return mo.axe === 'x' ? { x: mo.x0 + o, y: mo.y0 } : { x: mo.x0, y: mo.y0 + o };
}

/** Zone [debut, fin] balayée par un gêneur (sa patrouille complète). */
export function zoneGeneur(g) {
  if (g.type === 'pigeon' || g.type === 'mouette') return [g.cx - g.amp, g.cx + g.amp + g.w];
  return [g.x1, g.x2 + g.w];
}

/**
 * Point de reprise sûr : sur la dernière colonne pleine touchée (ou avant),
 * x le plus à droite qui reste à BORD_SUR des bords et à DISTANCE_SURE de
 * toute patrouille de gêneur encore active, sans dépasser `xMort`.
 * Repli : le trottoir de départ, toujours sans gêneur.
 */
export function pointDeReprise(m, xMort) {
  const solides = m.plateformes.filter((p) => !p.flottante && !p.mobile && !p.fragile && p.type !== 'benne' && p.type !== 'bassin' && p.type !== 'fondPlongee');
  let k = solides.indexOf(m.dernierSol);
  if (k < 0) {
    k = 0;
    solides.forEach((p, i) => { if (p.x <= xMort) k = i; });
  }
  const interdits = m.geneurs
    .filter((g) => g.actif && !(g.ecarte > 0))
    .map((g) => {
      const [a, b] = zoneGeneur(g);
      return [a - DISTANCE_SURE, b + DISTANCE_SURE];
    });
  // Jamais sur un ressort : il renverrait le livreur en l'air pendant l'attente.
  (m.ressorts || []).forEach((r) => interdits.push([r.x - BORD_SUR, r.x + r.w + BORD_SUR]));
  (m.baches || []).forEach((r) => interdits.push([r.x - BORD_SUR, r.x + r.w + BORD_SUR]));
  for (let i = k; i >= 0; i -= 1) {
    const p = solides[i];
    const lo = p.x + BORD_SUR;
    let hi = p.x + p.w - BORD_SUR - LARGEUR;
    if (xMort != null && i === k) hi = Math.min(hi, xMort - 10);
    for (let x = Math.floor(hi); x >= lo; x -= 2) {
      if (!interdits.some(([a, b]) => x + LARGEUR > a && x < b)) return { p, x };
    }
  }
  return { p: m.plateformes[0], x: m.depart.x };
}

/**
 * Forme d'une section à étages (`nb` passerelles, numérotées dans l'ordre du
 * chemin vers la droite) : escalier montant, escalier descendant, pyramide,
 * zigzag, passerelles éparses ou petite tour. Chaque forme est vérifiée (on
 * monte du toit à la première passerelle, puis de l'une à l'autre d'un saut,
 * loin des bords du toit) ; repli : l'escalier montant d'origine.
 * Rend { id, largeur (du toit), pile: [{ dx, dy, w }] }.
 */
const FORMES_ETAGES = ['montant', 'descendant', 'pyramide', 'zigzag', 'eparses', 'tour'];
function formeEtages(rng, nb) {
  const apres = (e, ecart) => e.dx + e.w + ecart;
  const construire = (id) => {
    const pile = [];
    const ajout = (dx, dy, w) => pile.push({ dx: Math.round(dx), dy: Math.round(dy), w });
    const x0 = entre(rng, 290, 320);
    const w = (k) => (k === nb - 1 ? 130 : 120);
    if (id === 'montant') {
      for (let k = 0; k < nb; k += 1) ajout(k ? pile[k - 1].dx + entre(rng, 60, 85) : x0, MARCHE_ETAGE * (k + 1), w(k));
    } else if (id === 'tour') {
      for (let k = 0; k < nb; k += 1) ajout(k ? pile[k - 1].dx + entre(rng, 25, 40) : x0, MARCHE_ETAGE * (k + 1), 84);
    } else if (id === 'descendant') {
      const dys = nb === 3 ? [110, 75, 40] : [105, 55];
      for (let k = 0; k < nb; k += 1) ajout(k ? apres(pile[k - 1], entre(rng, 0, 8)) : x0, dys[k], 110);
    } else if (id === 'pyramide') {
      ajout(x0, 70, 110);
      ajout(pile[0].dx + 70, 140, 120);
      if (nb === 3) ajout(apres(pile[1], entre(rng, 0, 8)), 70, 110);
    } else if (id === 'zigzag') {
      ajout(x0, 100, 110);
      ajout(apres(pile[0], entre(rng, 0, 8)), 50, 110);
      if (nb === 3) ajout(pile[1].dx + 70, 120, 120);
    } else {
      ajout(x0, entre(rng, 50, 105), 110);
      for (let k = 1; k < nb; k += 1) {
        const prec = pile[k - 1];
        const monte = prec.dy < 80 || (prec.dy < 170 && rng() < 0.5);
        if (monte) ajout(prec.dx + entre(rng, 55, 85), prec.dy + entre(rng, 40, 70), 115);
        else ajout(apres(prec, entre(rng, 0, 8)), Math.max(40, prec.dy - entre(rng, 40, 60)), 115);
      }
    }
    const droite = Math.max(...pile.map((e) => e.dx + e.w));
    const largeur = Math.round(borner(droite + 110 + entre(rng, 10, 50), 620, 780));
    return { id, largeur, pile };
  };
  const valide = (f) => {
    const toit = { x: 0, w: f.largeur, y: 0, flottante: false };
    const P = f.pile.map((e) => ({ x: e.dx, w: e.w, y: e.dy, flottante: true }));
    if (P.some((e) => e.x < 290 || e.x + e.w > toit.w - 110)) return false;
    if (!peutMonter(toit, P[0])) return false;
    for (let k = 0; k + 1 < P.length; k += 1) if (!peutMonter(P[k], P[k + 1])) return false;
    return true;
  };
  for (let essai = 0; essai < 4; essai += 1) {
    const f = construire(FORMES_ETAGES[Math.floor(rng() * FORMES_ETAGES.length)]);
    if (valide(f)) return f;
  }
  const pile = [];
  for (let k = 0; k < nb; k += 1) pile.push({ dx: 300 + 70 * k, dy: MARCHE_ETAGE * (k + 1), w: k === nb - 1 ? 130 : 120 });
  return { id: 'montant', largeur: nb === 3 ? 720 : 640, pile };
}

/** Niveau complet, reproductible pour un même (niveau, graine). */
export function genererNiveau(niveau, graine) {
  const r = reglagesNiveau(niveau);
  const { n, diff, longueur } = r;
  const { terrain } = terrainNiveau(n);
  const chap = chapitreNiveau(n);
  const mecas = mecaniquesNiveau(n);
  const rng = alea(graine != null ? graine : n * 7919 + 13);
  const plateformes = [];
  const sections = [];
  const segments = [];
  // Plongées : fonds des bassins profonds, murs d'algues, poissons, colis sous l'eau.
  const fonds = [];
  let rallonge = 0; // largeur des bassins profonds : elle ne compte pas dans la longueur prévue
  const plongees = [];
  const alguesNiv = [];
  const poissonsNiv = [];
  const colisPlongee = [];
  const mondeN = mondeParId(decorNiveau(n).monde);
  let id = 0;
  // Zone d'apprentissage : un long trottoir, un petit trou visible en entier, puis un bout de rue
  // calme jusqu'à x = 280 où le parcours commence (tirage à part : la suite du niveau ne change pas).
  const depart = { id: id++, x: -240 - DECALAGE_DEPART, w: 520, y: 0, type: 'sol', flottante: false };
  plateformes.push(depart);
  const rngDepart = alea((graine != null ? graine : n * 7919 + 13) + 104723);
  const trouDepart = Math.round(n === 1
    ? entre(rngDepart, TROU_DEPART.min, TROU_DEPART.min + 6)
    : entre(rngDepart, TROU_DEPART.min, TROU_DEPART.max));
  const xPremier = depart.x + depart.w + trouDepart;
  const premierToit = {
    id: id++, x: xPremier, w: 280 - xPremier, y: 0, type: 'sol', flottante: false, calme: true, repit: true, premier: true,
  };
  plateformes.push(premierToit);
  let prec = premierToit;

  const typeColonne = (y) => (y <= 0 ? 'sol' : 'toit');
  // Première rencontre de la mécanique du monde : version douce (trous courts, plus de temps).
  let doux = false;
  const ratio = () => (doux ? entre(rng, 0.3, 0.42) : entre(rng, r.ratioMin, r.ratioMax));
  const ajouter = (p) => {
    const cand = { ...p };
    const sources = prec.sorties || [prec];
    const srcMin = Math.min(...sources.map(hautDe));
    const srcMax = Math.max(...sources.map(hautDe));
    const ascenseur = !!(cand.mobile && cand.mobile.ascenseur);
    const faisable = () => {
      const entrees = etatsEntree(cand);
      return sources.every((a) => entrees.every((b) => {
        // Gouttière : on grimpe (plus haut qu'un saut), et on en redescend.
        if (cand.gouttiere) return peutGrimper(a, b) && peutRevenir(a, b);
        if (b.y - hautDe(a) > MONTEE_MAX || hautDe(a) - b.y > MONTEE_MAX) return false;
        if (b.x - (a.x + a.w) > ECART_MAX) return false;
        if (!peutSauter(a, b)) return false;
        // Entre deux colonnes fixes, le retour doit aussi passer.
        if (!a.flottante && !b.flottante && !a.mobile && !b.mobile && !peutRevenir(a, b)) return false;
        return true;
      }));
    };
    const placer = () => {
      if (cand.gouttiere) {
        // Gouttière : de MONTEE_MAX + 20 à 170 au-dessus du toit de départ.
        cand.y = borner(cand.y, srcMax + MONTEE_MAX + 20, srcMin + 170);
      } else if (ascenseur) {
        // Ascenseur : `cand.y` est sa position basse, à portée du toit de départ.
        cand.y = Math.max(24, borner(cand.y, srcMax - MONTEE_MAX, srcMin + MONTEE_MAX));
      } else {
        // Marche bornée : montée comme descente, sous MONTEE_MAX.
        const amp = cand.mobile && cand.mobile.axe === 'y' ? cand.mobile.amp : 0;
        cand.y = borner(cand.y, srcMax - MONTEE_MAX + amp, srcMin + MONTEE_MAX - amp);
        if (cand.mobile && cand.mobile.axe === 'y') cand.y = Math.max(cand.y, cand.mobile.amp + 28);
      }
      if (!cand.flottante) cand.y = Math.max(cand.type === 'bassin' ? -40 : 0, cand.y);
      cand.x = Math.round(prec.x + prec.w + cand.ecart);
      cand.y = Math.round(cand.y);
      if (cand.mobile) {
        cand.mobile.x0 = cand.mobile.axe === 'x' ? cand.x + cand.mobile.amp : cand.x;
        cand.mobile.y0 = ascenseur ? cand.y + cand.mobile.amp : cand.y;
      }
    };
    if (cand.ratio != null) {
      // Trou voulu : une part de la portée réelle du saut vers cette plateforme.
      cand.w = Math.round(cand.w);
      let lim = Infinity;
      cand.ecart = 0;
      placer();
      sources.forEach((a) => etatsEntree(cand).forEach((b) => { lim = Math.min(lim, portee(a, b)); }));
      cand.ecart = Math.min(ECART_MAX, Math.max(0, lim * Math.min(cand.ratio, RATIO_MAX)));
      delete cand.ratio;
    }
    let ok = false;
    for (let i = 0; i < 10 && !ok; i += 1) {
      placer();
      ok = faisable();
      if (!ok) {
        cand.ecart = Math.max(0, cand.ecart * 0.75 - 4);
        cand.y = prec.y + (cand.y - prec.y) * 0.65;
      }
    }
    if (!ok) {
      // Repli toujours faisable : plateforme fixe, même hauteur, petit trou.
      delete cand.mobile;
      delete cand.gouttiere;
      if (cand.type === 'nacelle' || cand.type === 'ascenseur') cand.type = 'echafaudage';
      if (cand.type === 'bassin') {
        delete cand.type;
        delete cand.variante;
      }
      cand.ecart = 18;
      // Un toit fragile reste au-dessus de la rue pour garder son effondrement.
      if (cand.flottante) cand.y = prec.y;
      else cand.y = cand.fragile ? Math.max(30, prec.y) : Math.max(0, prec.y);
      placer();
      if (!faisable()) {
        cand.ecart = 0;
        placer();
      }
    }
    if (!cand.flottante && cand.type !== 'benne' && cand.type !== 'bassin') cand.type = typeColonne(cand.y);
    if (cand.fragile) {
      if (cand.flottante || cand.y <= 0) {
        delete cand.fragile;
      } else {
        // Temps de traverser, plus un répit (plus long en découverte, plus court en cascade).
        const repit = cand.cascade ? Math.max(0.35, r.repitFragile * 0.6) : r.repitFragile + (cand.doux ? 0.5 : 0);
        cand.retard = Math.round((cand.w / VITESSE + repit) * 100) / 100;
        cand.tombe = 0;
        cand.effondre = false;
        cand.chute = 0;
        cand.reforme = 0;
      }
    }
    cand.w = Math.round(cand.w);
    delete cand.ecart;
    cand.id = id++;
    if (cand.mobile) {
      const pm = positionMobile(cand, 0);
      cand.x = Math.round(pm.x);
      cand.y = Math.round(pm.y);
      plateformes.push(cand);
      // La suite se place depuis la position de sortie de la plateforme mobile.
      prec = { ...etatsSortie(cand)[0], sorties: etatsSortie(cand) };
      return cand;
    }
    plateformes.push(cand);
    prec = cand;
    return cand;
  };

  // Gêneurs qu'un toit peut porter : toit gardé deux (trois dès le niveau 7 s'il est large), sinon un tous les 70.
  const capaciteGeneurs = (p) => (p.garde ? (n >= 7 && p.w >= 330 ? 3 : 2)
    : Math.max(1, Math.min(3, Math.floor((p.w - DEGAGEMENT_ATTERRISSAGE - 12) / 70))));
  const colonne = (extra) => ajouter({
    flottante: false,
    w: entre(rng, r.largeurMin, r.largeurMax),
    y: borner(prec.y + entre(rng, -r.marche, r.marche), 0, terrain.hautMax),
    ratio: ratio(),
    ...extra,
  });
  // Toit d'atterrissage après un passage. S'il manque de la place pour les gêneurs ou les récompenses
  // (renfort, décidé avant le passage), il s'élargit juste ce qu'il faut : toit gardé de 260 à 300
  // (deux gêneurs), ou toit de 300 à 330 (deux récompenses).
  let renfort = null;
  const atterrissage = (lo, hi, extra) => {
    const u = rng();
    const quoi = renfort;
    renfort = null;
    if (quoi === 'geneurs') return colonne({ w: Math.max(260 + u * 40, lo + u * (hi - lo)), garde: true, ...extra });
    if (quoi === 'recompenses') return colonne({ w: Math.max(300 + u * 30, lo + u * (hi - lo)), ...extra });
    return colonne({ w: lo + u * (hi - lo), ...extra });
  };
  // Petit toit d'un enchaînement, toit fragile, pierre de gué et nacelle : les briques des passages.
  const petit = () => colonne({
    w: entre(rng, 78 - 8 * diff, 104 - 12 * diff),
    y: borner(prec.y + entre(rng, -30 - 25 * diff, 30 + 25 * diff), 0, Math.min(170, terrain.hautMax)),
  });
  const cedant = (extra) => colonne({
    fragile: true, doux, w: entre(rng, 90 - 10 * diff, 120 - 10 * diff) + (doux ? 40 : 0),
    y: borner(prec.y + entre(rng, -25, 30 + 15 * diff), 25, Math.min(170, terrain.hautMax)), ...extra,
  });
  const pierre = () => ajouter({
    flottante: true,
    type: terrain.gue[Math.floor(rng() * terrain.gue.length)],
    w: entre(rng, 80, 110 - diff * 16),
    y: borner(prec.y + entre(rng, -25, 35), 50, Math.max(185, terrain.hautMax)),
    ratio: ratio(),
  });
  const poserNacelle = (part, axeVoulu) => {
    const axe = axeVoulu || (rng() < 0.6 ? 'x' : 'y');
    const amp = axe === 'x' ? entre(rng, 35, 60 + 10 * diff) : entre(rng, 20, 26);
    return ajouter({
      flottante: true,
      type: 'nacelle',
      mobile: { axe, amp, vit: doux ? entre(rng, 0.8, 1) : entre(rng, 1, 1.3 + diff * 0.6 + 0.2 * r.extra), phase: rng() * 6.28, x0: 0, y0: 0 },
      w: entre(rng, 76 - 6 * diff, 96 - 8 * diff) + (doux ? 20 : 0),
      y: borner(prec.y + entre(rng, -10, 30), 40, 150),
      ratio: ratio() * part,
    });
  };
  // Toit de départ simple et sûr pour les passages spéciaux.
  const fixe = (p) => !p.flottante && !p.mobile && !p.sorties && !p.fragile && p.type !== 'benne' && p.type !== 'bassin';
  const aide = (extra) => colonne({ w: entre(rng, 180, 240), ...extra });

  // Passages : chacun rend vrai s'il est posé, faux s'il a d'abord posé un toit d'aide.
  const passages = {
    enchaine() {
      // Sauts enchaînés : petits toits rapprochés, plus nombreux, plus étroits et plus décalés au fil des niveaux.
      const k = 2 + Math.floor(rng() * (1 + diff * 2.5));
      for (let i = 0; i < k; i += 1) petit();
      atterrissage(180, 260);
      return true;
    },
    nacelle() {
      // Nacelle : plateforme mobile, horizontale ou verticale.
      const p = poserNacelle(0.85);
      atterrissage(170, 250, { y: prec.y });
      return !!p.mobile;
    },
    nacelles() {
      // Deux nacelles de suite : on attend la seconde debout sur la première.
      const a = poserNacelle(0.8);
      const b = poserNacelle(0.75);
      atterrissage(170, 250, { y: prec.y });
      return !!(a.mobile || b.mobile);
    },
    fragile() {
      // Toits fragiles : ils s'effondrent un peu après qu'on s'y est posé (jusqu'à trois de suite).
      const k = 1 + (diff > 0.5 && rng() < 0.5 + 0.3 * diff ? 1 : 0) + (diff > 0.85 && rng() < 0.4 ? 1 : 0);
      for (let i = 0; i < k; i += 1) cedant();
      atterrissage(170, 240);
      return true;
    },
    mixte() {
      // Enchaînement sans répit : petits toits, toits fragiles, pierres de gué et nacelles mêlés,
      // dans un ordre tiré au hasard (jamais une nacelle juste après un toit fragile : on ne peut pas l'attendre).
      const k = 3 + Math.floor(rng() * (1 + diff * 2));
      let avant = null;
      for (let i = 0; i < k; i += 1) {
        const choix = ['petit', 'fragile', 'pierre', ...(mecas.has('mobile') && avant !== 'fragile' ? ['nacelle'] : [])].filter((c) => c !== avant);
        const c = choix[Math.floor(rng() * choix.length)];
        if (c === 'petit') petit();
        else if (c === 'fragile') cedant();
        else if (c === 'pierre') pierre();
        else poserNacelle(0.8);
        avant = c;
      }
      atterrissage(180, 250);
      return true;
    },
    gardes() {
      // Toit gardé : deux gêneurs (trois dès le niveau 7) qui patrouillent côte à côte, puis des sauts enchaînés.
      colonne({ w: entre(rng, n >= 7 ? 330 : 280, 345), garde: true });
      const k = 1 + Math.floor(rng() * (1 + diff * 1.5));
      for (let i = 0; i < k; i += 1) petit();
      atterrissage(180, 250);
      return true;
    },
    gue() {
      // Pierres de gué au-dessus d'un trou : auvents, échafaudages, balcons, conduits.
      const k = 1 + Math.floor(rng() * (1 + diff * 2));
      for (let i = 0; i < k; i += 1) pierre();
      atterrissage(180, 280);
      return true;
    },
    benne() {
      // Benne sur le trottoir : on monte dessus, on redescend.
      if (!fixe(prec) || prec.w < 120) return false;
      const base = prec.y;
      const benne = ajouter({ flottante: false, type: 'benne', base, w: entre(rng, 56, 78), y: base + 34, ecart: 0 });
      if (benne.y - base < 10) benne.type = typeColonne(benne.y);
      ajouter({ flottante: false, w: entre(rng, 170, 270), y: base, ecart: 0 });
      return true;
    },
    ascenseur() {
      // Ascenseur de chantier : il monte et descend, on le prend en bas, on descend en haut.
      if (!fixe(prec)) { aide(); return false; }
      const amp = entre(rng, 45, 70);
      if (prec.y + 2 * amp > terrain.hautMax + 60) { aide({ y: prec.y - r.marche }); return false; }
      const l = ajouter({
        flottante: true,
        type: 'ascenseur',
        mobile: { axe: 'y', amp, vit: entre(rng, 0.85, 1.05 + 0.25 * diff), phase: rng() * 6.28, x0: 0, y0: 0, ascenseur: true },
        w: entre(rng, 70, 84),
        y: prec.y + entre(rng, -20, 20),
        ratio: ratio() * 0.7,
      });
      atterrissage(180, 250, { y: prec.y });
      return !!l.mobile;
    },
    eau() {
      // Bassin : fontaine ou canal dans la rue, bassin ou terrasse inondée sur les toits. On y nage.
      const v = terrain.eau || 'bassin';
      const rue = v === 'fontaine' || v === 'canal';
      if (!fixe(prec) || prec.w < 120) { aide(); return false; }
      if (rue && prec.y > 40) { aide({ y: Math.max(0, prec.y - r.marche) }); return false; }
      if (!rue && prec.y < 50) { aide({ y: prec.y + r.marche }); return false; }
      const bord = prec.y;
      const largeur = { fontaine: [110, 140], bassin: [150, 220], inonde: [160, 240], canal: [220, 320] }[v];
      const fond = Math.max(-36, bord - entre(rng, 50, MONTEE_MAX - 4));
      const b = ajouter({ flottante: false, type: 'bassin', variante: v, w: entre(rng, largeur[0], largeur[1]), y: fond, ecart: 0 });
      if (b.type !== 'bassin') return false;
      if (bord - b.y < 30) {
        b.type = typeColonne(b.y);
        delete b.variante;
        return false;
      }
      b.eau = bord - 8;
      ajouter({ flottante: false, w: entre(rng, 170, 250), y: bord, ecart: 0 });
      return true;
    },
    gouttiere() {
      // Gouttière : immeuble plus haut qu'un saut, on grimpe le long du tuyau.
      if (!fixe(prec) || prec.w < 150) { aide(); return false; }
      if (terrain.hautMax - prec.y < MONTEE_MAX + 20) { aide({ y: prec.y - r.marche }); return false; }
      const montee = entre(rng, MONTEE_MAX + 20, Math.min(170, terrain.hautMax - prec.y));
      const b = ajouter({ flottante: false, gouttiere: true, w: entre(rng, 170, 240), y: prec.y + montee, ecart: 0 });
      return !!b.gouttiere;
    },
    bouche() {
      // Bouche d'aération : glisser vers le bas dessus, le conduit mène quelques toits plus loin.
      if (!fixe(prec)) { aide(); return false; }
      const entree = colonne({ w: entre(rng, 230, 290) });
      const k = 2 + (rng() < 0.5 ? 1 : 0);
      // Toits au-dessus du conduit : plus larges au fil des niveaux, avec des gêneurs (le conduit reste le chemin à l'abri).
      for (let i = 0; i < k; i += 1) colonne({ w: entre(rng, 110, 160 + 80 * diff) });
      const sortie = colonne({ w: entre(rng, 200, 260) });
      entree.calme = true;
      sortie.calme = true;
      sortie.sortieConduit = true;
      entree.bouche = { x: Math.round(entree.x + entree.w * 0.55), w: 30, vers: { x: sortie.x + 50, y: sortie.y } };
      return true;
    },
  };
  // Plongée : rebord assez haut, bassin profond et large jusqu'à l'immeuble d'en face (même hauteur).
  // Murs d'algues, poissons et requins dedans ; la plongée simulée (peutPlonger) doit passer, sinon on retire des murs.
  passages.plongee = () => {
    if (!fixe(prec)) { aide(); return false; }
    if (prec.y < PLONGEE.hautMin) { aide({ y: Math.min(terrain.hautMax, prec.y + r.marche) }); return false; }
    const A = colonne({ w: entre(rng, 200, 260), y: borner(prec.y + entre(rng, -15, 25), PLONGEE.hautMin, Math.max(PLONGEE.hautMin, terrain.hautMax)) });
    if (!fixe(A) || A.y < PLONGEE.hautMin) return false;
    const eau = A.y - 8;
    const fond = Math.round(Math.max(-36, eau - entre(rng, PLONGEE.profondeurMin, 210)));
    if (eau - fond < PLONGEE.profondeurMin) return false;
    const W = Math.round(entre(rng, 500, 560 + 340 * diff));
    const x0 = A.x + A.w;
    const x1 = x0 + W;
    const B = { flottante: false, x: x1, w: Math.round(entre(rng, 200, 260)), y: A.y, type: typeColonne(A.y), id: id++ };
    let nbMurs = 1 + Math.floor(diff * 2.2) + (rng() < 0.4 ? 1 : 0);
    let bassin = null;
    for (;;) {
      bassin = construireBassin(rng, x0, x1, eau, fond, diff, n, nbMurs);
      B.plongee = { x: x0, w: W, eau, fond, murs: bassin.murs, algues: bassin.algues };
      const essai = peutPlonger(A, B);
      if ((essai.ok && essai.oxygeneMin >= 0.3) || nbMurs <= 0) break;
      nbMurs = Math.min(nbMurs, bassin.murs.length) - 1;
    }
    if (!bassin.murs.length) {
      B.plongee.algues = [];
      bassin.poissons.length = 0;
    }
    A.calme = true;
    A.rebord = true;
    const k = plongees.length;
    const pid = `pl${k}`;
    plongees.push({ id: pid, x: x0, w: W, fond, eau, vert: !!mondeN.eauVerte });
    fonds.push({ id: 2000 + k, x: x0, w: W, y: fond, flottante: false, type: 'fondPlongee' });
    bassin.algues.forEach((a) => alguesNiv.push({ ...a, id: `${pid}a${alguesNiv.length}` }));
    bassin.poissons.forEach((f) => poissonsNiv.push({ ...f, id: `${pid}p${poissonsNiv.length}` }));
    colisPlongee.push(...bassin.colis);
    B.plongee.id = pid;
    rallonge += W;
    plateformes.push(B);
    prec = B;
    return true;
  };
  // Bâche tendue : toit large, la bâche au milieu, loin des deux bords (voir DEGAGEMENT_BACHE).
  passages.bache = () => {
    const toit = colonne({ w: entre(rng, 360, 420) });
    toit.bache = true;
    return true;
  };
  // ---- Morceaux conçus (13/12) : ils s'ajoutent aux passages d'origine ----
  passages.toits = () => {
    // Toits simples : deux ou trois sauts ordinaires.
    const k = 2 + (rng() < 0.5 ? 1 : 0);
    for (let i = 0; i < k; i += 1) atterrissage(r.largeurMin, r.largeurMax);
    return true;
  };
  passages.repit = () => {
    // Répit : toit large sans gêneur, avec une caisse ou une boîte et des colis.
    colonne({ w: entre(rng, 260, 320), y: borner(prec.y + entre(rng, -20, 20), 0, terrain.hautMax) }).repit = true;
    return true;
  };
  passages.etage = () => {
    // Section à étages : passerelles empilées au-dessus d'un toit large, ressort, colis en haut.
    if (!fixe(prec)) return false;
    const nb = Math.min(r.etagesMax, 2 + (r.etagesMax > 2 && rng() < 0.5 + diff * 0.3 ? 1 : 0));
    const forme = formeEtages(rng, nb);
    const toit = colonne({ w: forme.largeur, y: borner(prec.y + entre(rng, -r.marche, r.marche), 0, 110) });
    toit.etage = true;
    sections.push({ toit, nb, forme });
    return true;
  };
  passages.cascade = () => {
    // Toits qui s'effondrent en cascade : 3 à 5 toits fragiles serrés, chacun cède vite.
    const k = 3 + (diff > 0.8 ? 1 : 0) + (r.dur > 0.5 ? 1 : 0);
    for (let i = 0; i < k; i += 1) cedant({ cascade: !doux, w: entre(rng, 80, 105) + (doux ? 30 : 0) });
    atterrissage(180, 250);
    return true;
  };
  passages.couloirPigeons = () => {
    // Couloir de pigeons : deux toits gardés par des pigeons bas (s'accroupir ou leur sauter dessus).
    for (let i = 0; i < 2; i += 1) {
      const p = colonne({ w: entre(rng, 300, 360), y: borner(prec.y + entre(rng, -20, 20), 0, terrain.hautMax) });
      p.garde = true;
      p.typesGeneurs = ['pigeon'];
    }
    atterrissage(180, 240);
    return true;
  };
  passages.trampolines = () => {
    // Trampolines en série : deux ou trois toits à bâche, colis tout en haut.
    const k = 2 + (diff > 0.85 && rng() < 0.5 ? 1 : 0);
    for (let i = 0; i < k; i += 1) colonne({ w: entre(rng, 340, 380) }).bache = true;
    atterrissage(170, 240);
    return true;
  };
  passages.cachette = () => {
    // Cachette : bâche sur un toit large et passerelle cachée au-dessus (colis doré), voir placement.
    // (assez large pour loger la passerelle à 130 du bord droit : à 440-480, elle ne tenait jamais)
    const p = colonne({ w: entre(rng, 500, 540) });
    p.bache = true;
    p.cachette = true;
    atterrissage(170, 240);
    return true;
  };
  passages.montagnes = () => {
    // Montagnes russes : plateformes qui montent et descendent, à la suite.
    const k = 2 + (diff > 0.8 && rng() < 0.6 ? 1 : 0);
    let ok = false;
    for (let i = 0; i < k; i += 1) ok = !!poserNacelle(0.75, 'y').mobile || ok;
    atterrissage(170, 250, { y: prec.y });
    return ok;
  };
  passages.escalade = () => {
    // Escalade : une gouttière (ou liane), deux toits qui redescendent, une seconde gouttière.
    if (!passages.gouttiere()) return false;
    colonne({ w: entre(rng, 160, 200), y: Math.max(0, prec.y - r.marche) });
    colonne({ w: entre(rng, 170, 220), y: Math.max(0, prec.y - r.marche) });
    passages.gouttiere();
    return true;
  };
  passages.rafales = () => {
    // Rafales : toits larges balayés par le vent (il pousse au sol, jamais hors du toit).
    const k = 1 + (diff > 0.75 && !doux ? 1 : 0);
    for (let i = 0; i < k; i += 1) {
      const p = colonne({ w: entre(rng, 380, 470), y: borner(prec.y + entre(rng, -20, 20), 0, terrain.hautMax) });
      const dir = !doux && diff > 0.8 && rng() < 0.3 ? 1 : -1;
      p.vent = { dir, force: doux ? 55 : Math.round(entre(rng, 65, 85 + 25 * r.dur)), periode: entre(rng, 2.4, 3.4), phase: rng() };
    }
    atterrissage(170, 240);
    return true;
  };
  passages.patinoire = () => {
    // Patinoire : toits verglacés (plaque de glace loin des bords), monde hiver.
    if (!mondeN.glace) return false;
    const k = 1 + (diff > 0.7 && !doux ? 1 : 0);
    for (let i = 0; i < k; i += 1) colonne({ w: entre(rng, 300, 380) }).glaceForcee = true;
    atterrissage(170, 240);
    return true;
  };
  passages.embuscade = () => {
    // Embuscade : toit tenu par un arroseur et un rival, puis des sauts enchaînés.
    const p = colonne({ w: entre(rng, 340, 380) });
    p.garde = true;
    p.typesGeneurs = ['arroseur', 'rival'];
    for (let i = 0; i < 2; i += 1) petit();
    atterrissage(180, 250);
    return true;
  };

  const tenter = (nom) => {
    const ok = passages[nom]();
    if (ok) segments.push(nom);
    return ok;
  };
  const compte = (nom) => segments.filter((s) => s === nom).length;

  // Morceaux permis : mécaniques débloquées, gêneur présent, monde.
  const pool = Object.keys(MORCEAUX).filter((nom) => {
    const mo = MORCEAUX[nom];
    if (!mo.meca.every((x) => mecas.has(x))) return false;
    if (mo.min && n < mo.min) return false;
    if (mo.geneur && !r.types.includes(mo.geneur)) return false;
    if (mo.glace && !mondeN.glace) return false;
    return true;
  });
  const tensions = pool.filter((x) => MORCEAUX[x].tension > 0);
  const nv = chap.def.nouveaute;
  const signature = (SIGNATURES[nv] || []).filter((x) => pool.includes(x));
  // Couleur du niveau : un morceau vedette et un discret, tirés selon la graine de la partie.
  const vedette = tensions[Math.floor(rng() * tensions.length)];
  const discret = tensions[Math.floor(rng() * tensions.length)];
  const poids = (nom) => {
    const mo = MORCEAUX[nom];
    let w = signature.includes(nom) ? 3 : 1;
    if (nom === vedette) w *= 2.5;
    else if (nom === discret) w *= 0.3;
    // Plus le niveau est dur, plus les morceaux forts sortent.
    if (mo.tension === 3) w *= 0.4 + diff + r.dur + r.extra;
    if (mo.tension === 1) w *= 1.6 - 0.8 * diff;
    return w;
  };
  const tirer = (liste) => {
    const dernier = segments[segments.length - 1];
    // (le morceau de découverte n'est jamais tiré avant d'avoir été posé dans sa version douce)
    const cand = liste.filter((x) => x !== dernier && compte(x) < (x === 'toits' || x === 'enchaine' || x === 'gue' ? 5 : 2)
      && !aPoser.some((a) => a.doux && a.nom === x));
    if (!cand.length) return null;
    // Un morceau déjà posé dans le niveau sort quatre fois moins : plus de sortes différentes par niveau.
    const p = (x) => poids(x) * (compte(x) ? 0.25 : 1);
    let u = rng() * cand.reduce((t, x) => t + p(x), 0);
    for (let i = 0; i < cand.length; i += 1) {
      u -= p(cand[i]);
      if (u < 0) return cand[i];
    }
    return cand[cand.length - 1];
  };
  // Morceaux de la mécanique du monde à poser à coup sûr, répartis sur le niveau ;
  // au niveau 1 du monde, le premier est sa version douce (découverte).
  const aPoser = [];
  if (signature.length) {
    if (chap.niveauDansMonde === 1 && pool.includes(DECOUVERTE[nv])) aPoser.push({ nom: DECOUVERTE[nv], doux: chap.tour === 0 });
    if (nv === 'eau' && pool.includes('plongee')) aPoser.push({ nom: 'plongee' });
    const nb = aPoser.length + (chap.chateau ? 3 : 2);
    // Morceaux de la signature tirés sans remise (puis on recommence) : pas deux fois le même d'affilée.
    let sac = [];
    while (aPoser.length < nb) {
      if (!sac.length) sac = signature.slice().sort(() => rng() - 0.5);
      aPoser.push({ nom: sac.pop() });
    }
  }
  // Longueur prévue des passages, plus la place des étages, du drapeau et de la bâche (≈ 900).
  const longueurUtile = (chap.chateau ? longueur * 0.8 : longueur) + 900;
  aPoser.forEach((a, i) => { a.x = longueurUtile * (0.1 + (0.7 * (i + 0.3)) / aPoser.length); a.essais = 0; });
  // Morceau sans lequel le niveau ne montre pas sa mécanique : la découverte, la plongée du monde de l'eau.
  const premierePlongee = nv === 'eau' ? aPoser.find((a) => a.nom === 'plongee') : null;
  aPoser.forEach((a) => { a.requis = !!a.doux || a === premierePlongee || a === aPoser[0]; });
  // Étages et bâche : places tirées selon la graine (avant ou après le drapeau, dans un ordre ou l'autre),
  // pour que ces morceaux ne se suivent pas toujours dans le même ordre ni ne rallongent le niveau.
  const places = [entre(rng, 0.08, 0.18), entre(rng, 0.24, 0.34), entre(rng, 0.58, 0.68)];
  for (let i = places.length - 1; i > 0; i -= 1) {
    const k = Math.floor(rng() * (i + 1));
    [places[i], places[k]] = [places[k], places[i]];
  }
  const placeEtage = longueurUtile * places[0];
  const placeBache = longueurUtile * places[1];
  const placeDrapeau = longueurUtile * entre(rng, 0.42, 0.52);
  // Rythme : une série de passages durs, puis un répit ; la série s'allonge au fil des niveaux.
  const serie = 2 + Math.floor(r.defis / 2);
  let enSerie = 0;
  let drapeau = null;
  const bache = () => plateformes.some((p) => p.bache);
  // Passé la longueur prévue, seuls les morceaux requis prolongent encore le niveau.
  const manque = () => aPoser.some((a) => a.requis) || sections.length === 0 || !bache();

  // Gêneurs que les toits posés peuvent accueillir (même règle que le plancher, plus loin).
  const placeGeneurs = () => plateformes.reduce((t, p, i) => {
    if (i === 0 || p.mobile || p.flottante || p.calme || p.bache || p.etage || p.fragile || p.repit || p.type === 'benne' || p.type === 'bassin' || p.w < 170) return t;
    return t + capaciteGeneurs(p);
  }, 0);
  const placeRecompenses = () => plateformes.reduce((t, p, i) => t + (i > 0 && toitRecompense(p) ? emplacementsRecompense(p).length : 0), 0);
  while (prec.x + prec.w < longueurUtile || (manque() && prec.x + prec.w < longueurUtile * 3 + rallonge)) {
    const bout = prec.x + prec.w;
    if (bout >= longueurUtile) {
      // Au-delà de la longueur prévue : on abandonne les morceaux imposés facultatifs.
      for (let i = aPoser.length - 1; i >= 0; i -= 1) if (!aPoser[i].requis) aPoser.splice(i, 1);
    }
    // Drapeau de mi-parcours : un toit calme vers le milieu du niveau.
    if (!drapeau && fixe(prec) && bout >= placeDrapeau) {
      drapeau = colonne({ w: entre(rng, 240, 280), y: borner(prec.y + entre(rng, -20, 20), 0, terrain.hautMax) });
      drapeau.calme = true;
      drapeau.drapeau = true;
      segments.push('drapeau');
      enSerie = 0;
      continue;
    }
    // Place pour les gêneurs ou les récompenses en retard sur les planchers (niveaux de toits fragiles,
    // de nacelles) : le prochain toit d'atterrissage s'élargit.
    const avance = Math.min(1, (bout + 400) / longueurUtile);
    if (placeGeneurs() < Math.floor(plancherGeneurs(n) * avance)) renfort = 'geneurs';
    else if (placeRecompenses() < Math.floor((PLANCHER_CAISSES + PLANCHER_BOITES) * avance)) renfort = 'recompenses';
    else renfort = null;
    let nom = null;
    let estDoux = false;
    let oblige = false;
    if (sections.length === 0 && bout > placeEtage) {
      // Section à étages : au moins une par niveau, à sa place tirée.
      if (!fixe(prec)) { colonne(); continue; }
      nom = 'etage';
    } else if (!bache() && bout > placeBache && segments[segments.length - 1] !== 'bache') {
      // Une bâche par niveau au moins (un colis doré l'attend) ; une fois sur deux, avec sa cachette.
      nom = rng() < 0.5 ? 'cachette' : 'bache';
    } else if (aPoser.length && bout >= aPoser[0].x && enSerie <= serie
      && aPoser.some((x) => x.nom !== segments[segments.length - 1])) {
      // Jamais deux fois de suite le même morceau : un autre morceau imposé passe devant si besoin
      // (sinon un morceau tiré au hasard s'intercale, au tour suivant).
      // Morceau imposé déjà posé (tiré au hasard plus tôt) : un autre de la signature à la place, s'il en reste.
      if (!aPoser[0].doux && compte(aPoser[0].nom)) {
        const autre = signature.find((x) => !compte(x) && x !== segments[segments.length - 1]);
        if (autre) aPoser[0].nom = autre;
      }
      if (aPoser[0].nom === segments[segments.length - 1]) {
        const k = aPoser.findIndex((x) => x.nom !== aPoser[0].nom);
        [aPoser[0], aPoser[k]] = [aPoser[k], aPoser[0]];
      }
      nom = aPoser[0].nom;
      estDoux = !!aPoser[0].doux;
      oblige = true;
    } else if (enSerie >= serie) {
      // Répit : bâche d'abord s'il n'y en a pas encore (colis doré), étages s'il en manque.
      const repits = ['repit', 'cachette', ...(sections.length < 3 && fixe(prec) ? ['etage'] : []), ...(bache() ? ['bache'] : [])];
      nom = tirer(repits);
    } else {
      nom = tirer(tensions);
    }
    if (!nom) { colonne(); continue; }
    doux = estDoux;
    const ok = tenter(nom);
    doux = false;
    if (oblige) {
      aPoser[0].essais += 1;
      if (ok || aPoser[0].essais >= (aPoser[0].requis ? 6 : 3)) aPoser.shift();
    }
    if (MORCEAUX[nom].tension === 0) enSerie = 0;
    else enSerie += 1;
  }
  // Planchers encore hors d'atteinte au bout du niveau : des toits larges en plus (gardés s'il manque des gêneurs).
  for (let k = 0; k < 8; k += 1) {
    if (placeGeneurs() < plancherGeneurs(n)) renfort = 'geneurs';
    else if (placeRecompenses() < PLANCHER_CAISSES + PLANCHER_BOITES) renfort = 'recompenses';
    else break;
    atterrissage(0, 0, { y: borner(prec.y + entre(rng, -20, 20), 0, terrain.hautMax) });
  }
  renfort = null;
  // Château : toit calme avec le second drapeau, puis l'arène du drone géant (toit d'arrivée large).
  if (chap.chateau) {
    const entree = colonne({ w: entre(rng, 220, 260), y: borner(prec.y, 0, 150) });
    entree.calme = true;
    entree.drapeau = true;
    segments.push('arene');
  }
  // Arrivée : le trottoir devant la porte du client.
  const fin = ajouter({
    flottante: false,
    w: chap.chateau ? 860 : 380,
    y: prec.y,
    ratio: Math.min(ratio(), 0.6),
  });
  delete fin.fragile;
  fin.arrivee = true;
  if (chap.chateau) fin.arene = true;
  const porte = { x: fin.x + fin.w - 110, y: fin.y, ...TAILLES.porte, fermee: chap.chateau };
  // Drone géant du château : il survole l'arène, lâche des colis piégés et pique ; on lui saute dessus.
  let boss = null;
  if (chap.chateau) {
    const x1 = fin.x + 40;
    const x2 = porte.x - 30;
    boss = {
      type: 'drone', w: 64, h: 34, x: Math.round((x1 + x2) / 2 - 32), y: fin.y + HAUT_BOSS,
      pv: r.pvBoss, pvMax: r.pvBoss, etat: 'veille', age: 0, arene: { x1, x2, y: fin.y },
      vitesse: 110 + 50 * diff + 40 * r.extra,
      periodeBombe: Math.round(Math.max(0.8, 1.9 - 0.5 * diff - 0.4 * r.dur - 0.2 * r.extra) * 100) / 100,
      dureeVol: Math.round((4.6 - 0.6 * diff - 0.6 * r.dur) * 100) / 100,
      dureeBas: Math.round((2 - 0.5 * diff - 0.3 * r.dur) * 100) / 100,
      salve: chap.tour > 0 || r.dur > 0.3, bombe: 1.2, cibleX: 0, cible: Math.round(x1),
    };
  }

  // Étages : passerelles en escalier au-dessus du toit, ressort sur le toit
  // (assez loin des bords pour que le rebond retombe toujours sur ce toit ou
  // sur une passerelle), colis en récompense en haut. Le chemin du bas reste libre.
  const etages = [];
  const ressorts = [];
  const colisEtages = [];
  // Places possibles des 3 colis dorés, par genre : cachette, étages, bâche, plongée, arc, secours.
  const candidats = { cachette: [], etage: [], bache: [], plongee: [], arc: [], secours: [] };
  sections.forEach(({ toit, nb, forme }) => {
    const pile = forme.pile.map((e, k) => ({
      id: 1000 + etages.length + k, x: Math.round(toit.x + e.dx), w: e.w, y: toit.y + e.dy,
      flottante: true, type: 'passerelle', etage: k + 1, appui: toit.y, forme: forme.id,
    }));
    etages.push(...pile);
    // Colis en récompense sur la passerelle la plus haute, un autre sur la deuxième plus haute.
    const parHauteur = pile.slice().sort((a, b) => b.y - a.y);
    const haut = parHauteur[0];
    const nbColis = nb === 3 ? 3 : 2;
    for (let k = 0; k < nbColis; k += 1) {
      colisEtages.push({ x: haut.x + haut.w / 2 - (nbColis * 28) / 2 + k * 28, y: haut.y + 40 });
    }
    const milieu = parHauteur[1];
    colisEtages.push({ x: milieu.x + 20, y: milieu.y + 40 });
    // Colis doré possible : au-dessus de la plus haute passerelle (saut depuis elle), ou sur la deuxième.
    candidats.etage.push({ x: haut.x + haut.w / 2 - TAILLES.special / 2, y: haut.y + 72 });
    candidats.secours.push({ x: milieu.x + milieu.w - 40, y: milieu.y + 40 });
    ressorts.push({ id: ressorts.length, x: toit.x + 230, y: toit.y, ...TAILLE_RESSORT, comp: 0 });
  });

  // Objets : colis, boîtes aux lettres, caisses bonus, gêneurs.
  const colis = [];
  const baches = [];
  const boites = [];
  const geneurs = [];
  const C = TAILLES.colis;
  const B = TAILLES.boite;
  let nbCaisses = 0;
  const caisse = (x, y) => {
    boites.push({ x: Math.round(x), y, w: B, h: B, boite: true, frappee: false, bonus: ORDRE_CAISSE[(n + nbCaisses) % ORDRE_CAISSE.length] });
    nbCaisses += 1;
  };
  let nbBoites = 0;
  const boite = (x, y) => {
    boites.push({ x: Math.round(x), y, w: B, h: B, boite: true, frappee: false, recompense: RECOMPENSES_BOITE[(n + nbBoites) % RECOMPENSES_BOITE.length] });
    nbBoites += 1;
  };
  // Un gêneur de type `type` sur le toit `p`, patrouille entre x1 et x2 (tirages pris dans `rnd`).
  const poserGeneur = (type, p, x1, x2, x, allure, rnd) => {
    const t = TAILLES[type];
    if (type === 'pigeon') {
      const haut = 46 - Math.min(12, diff * 16);
      geneurs.push({
        type, x, y: p.y + haut, base: p.y + haut, cx: (x1 + x2) / 2, amp: (x2 - x1) / 2,
        vitesse: (1.1 + diff * 0.8) * allure, phase: rnd() * 6.28, w: t.w, h: t.h, dir: -1,
      });
    } else if (type === 'chat') {
      // Chat : patrouille comme le chien, en bondissant (bonds plus fréquents au fil des niveaux).
      const v = (55 + diff * 40) * allure;
      geneurs.push({
        type, x, y: p.y, base: p.y, x1, x2, vx: -v, w: t.w, h: t.h, dir: -1,
        bond: 2.4 + diff * 1.2, phase: rnd() * 6.28,
      });
    } else if (type === 'mouette') {
      // Mouette : vole haut au-dessus du toit, pique sur le livreur qui passe dessous.
      const haut = 92;
      geneurs.push({
        type, x, y: p.y + haut, base: p.y + haut, toit: p.y, cx: (x1 + x2) / 2, amp: (x2 - x1) / 2,
        vitesse: (0.8 + diff * 0.5) * allure, phase: rnd() * 6.28, w: t.w, h: t.h, dir: -1,
        etat: 'haut', repos: entre(rnd, 0.4, 1.2), age: 0,
      });
    } else if (type === 'rival') {
      // Rival : patrouille lentement, repère le livreur devant lui, prévient (« ! ») puis fonce.
      const v = (40 + diff * 30) * allure;
      geneurs.push({
        type, x, y: p.y, base: p.y, x1, x2, vx: -v, vBase: v, vCharge: Math.round(170 + 60 * diff + 40 * r.dur + 30 * r.extra),
        w: t.w, h: t.h, dir: -1, etat: 'patrouille', age: 0,
      });
    } else if (type === 'arroseur') {
      // Arroseur : posté au bout de sa zone, il lance des bombes à eau en cloche vers le livreur.
      geneurs.push({
        type, x: x2, y: p.y, base: p.y, x1: Math.max(x1, x2 - 40), x2, vx: -18, w: t.w, h: t.h, dir: -1,
        recharge: entre(rnd, 0.8, 1.6), periode: Math.round(Math.max(1.3, 2.8 - 0.8 * diff - 0.4 * r.dur - 0.3 * r.extra) * 100) / 100,
        lance: 0, portee: Math.round(240 + 40 * diff),
      });
    } else {
      const v = (type === 'chien' ? 45 + diff * 45 : 90 + diff * 50) * allure;
      geneurs.push({ type, x, y: p.y, x1, x2, vx: -v, w: t.w, h: t.h, dir: -1 });
    }
  };
  // Une caisse bonus sur le trottoir de départ, à chaque niveau : un pouvoir doux, jamais le drone ni l'étoile.
  boites.push({ x: 130, y: 66, w: B, h: B, boite: true, frappee: false, bonus: ['taille', 'chrono', 'double'][n % 3] });
  for (let i = 0; i < plateformes.length; i += 1) {
    const p = plateformes[i];
    const suivante = plateformes[i + 1];
    const debut = Math.max(p.x, -120);
    const largeurUtile = p.x + p.w - debut;
    if (p.mobile) continue;
    if (p.type === 'bassin') {
      // Bassin : colis sous l'eau, à mi-profondeur.
      if (rng() < 0.7) colis.push({ x: p.x + p.w / 2 - C / 2, y: p.y + (p.eau - p.y) / 2 - C / 2 });
    } else if (p.flottante) {
      if (rng() < 0.5) colis.push({ x: p.x + p.w / 2 - C / 2, y: p.y + 34 });
    } else if (p.bache) {
      // Toit à bâche : la bâche au milieu, colis en hauteur au-dessus (seul le renvoi les atteint), rien d'autre.
      const bx = Math.round(p.x + p.w / 2 - TAILLE_BACHE.w / 2);
      const laBache = { id: baches.length, x: bx, y: p.y, ...TAILLE_BACHE, comp: 0 };
      baches.push(laBache);
      for (let k = 0; k < 3; k += 1) colis.push({ x: bx + 24 + k * 26, y: p.y + HAUT_COLIS_BACHE });
      // Colis doré possible : juste au-dessus de la bâche, au sommet du rebond sur place.
      candidats.bache.push({ x: bx + TAILLE_BACHE.w / 2 - TAILLES.special / 2 - 14, y: p.y + HAUT_COLIS_BACHE });
      if (p.cachette) {
        // Cachette : passerelle au-dessus, atteinte en rebondissant sur la bâche (rejoué), redescente sur le toit.
        const essais = [[60, 150], [45, 140], [75, 160], [50, 128], [20, 120], [30, 100]];
        for (let q = 0; q < essais.length; q += 1) {
          const plat = { x: bx + essais[q][0], w: 100, y: p.y + essais[q][1], flottante: true };
          if (plat.x + plat.w > p.x + p.w - 130) continue;
          if (!peutRebondir(p, laBache, plat) || !peutRedescendre(plat, p)) continue;
          etages.push({ id: 3000 + etages.length, ...plat, type: 'passerelle', etage: 1, appui: p.y, forme: 'cachette', cachee: true });
          colis.push({ x: plat.x + 10, y: plat.y + 40 }, { x: plat.x + 72, y: plat.y + 40 });
          candidats.cachette.push({ x: plat.x + plat.w / 2 - TAILLES.special / 2, y: plat.y + 38 });
          break;
        }
      }
    } else if (p.etage) {
      // Toit à étages : colis au départ, ni gêneur ni boîte (le ressort et les passerelles y sont).
      colis.push({ x: p.x + 60, y: p.y + 40 }, { x: p.x + 88, y: p.y + 40 });
    } else if (p.type !== 'benne' && !p.arrivee && !p.fragile) {
      const objetsAvant = colis.length + boites.length;
      // Colis en rangée, en vague ou en petit escalier, au milieu ou décalés : jamais deux toits pareils.
      const rangee = (centre, nb) => {
        const forme = rng();
        const x0 = centre - (nb * 28) / 2;
        for (let k = 0; k < nb; k += 1) {
          const dy = forme < 0.4 ? 0 : forme < 0.7 ? (k % 2) * 6 : k * 4;
          colis.push({ x: x0 + k * 28, y: p.y + 40 + dy });
        }
      };
      if (largeurUtile >= 110 && rng() < 0.65) {
        const nb = largeurUtile >= 220 ? 3 : 2;
        const decale = largeurUtile >= 260 ? entre(rng, -0.12, 0.12) * largeurUtile : 0;
        rangee(debut + largeurUtile / 2 + decale, nb);
      }
      // Hiver : plaque de glace au milieu d'un toit large, loin des deux bords.
      if (mondeN.glace && i > 0 && suivante && !p.calme && !p.bouche && !p.gouttiere && !p.plongee && p.w >= 240 && (p.glaceForcee || rng() < 0.5)) {
        p.glace = { x1: p.x + GLACE.bord - 10, x2: p.x + p.w - GLACE.bord };
      }
      let geneurPose = false;
      // Gêneurs : jamais sur les DEGAGEMENT_ATTERRISSAGE premières unités (on y atterrit).
      if (i > 0 && suivante && !p.calme && !p.repit && p.w >= LARGEUR_MIN_GENEUR && (p.garde || rng() < r.probGeneur)) {
        // Gêneurs du toit : imposés par le morceau, sinon ceux du niveau ; le nouveau gêneur du monde sort deux fois plus.
        let types = p.typesGeneurs || (p.garde ? r.types.filter((x) => x !== 'mouette') : r.types);
        if (!p.typesGeneurs && chap.tour === 0 && types.includes(chap.def.geneur)) types = types.concat(chap.def.geneur);
        // Deux gêneurs sur un toit large dès le niveau 2, plus souvent dès le 3 ; toit gardé : deux, trois dès le niveau 7.
        const nb = p.garde ? (n >= 7 && p.w >= 330 ? 3 : 2) : n >= 2 && p.w >= (n >= 3 ? 220 : 250) ? 2 : 1;
        const zx1 = p.x + DEGAGEMENT_ATTERRISSAGE;
        const zx2 = p.x + p.w - 12; // patrouille jusqu'au bord de départ : on saute par-dessus pour repartir
        for (let k = 0; k < nb; k += 1) {
          const type = types[Math.floor(rng() * types.length)];
          const t = TAILLES[type];
          // Allure propre à chaque gêneur : jamais deux patrouilles au même rythme.
          const allure = r.vitesseGeneurs * entre(rng, 0.85, 1.15);
          const x1 = zx1 + (k * (zx2 - zx1)) / nb;
          const x2 = zx1 + ((k + 1) * (zx2 - zx1)) / nb - t.w - (k < nb - 1 ? 8 : 0);
          if (x2 - x1 < 30) continue;
          const x = x1 + rng() * (x2 - x1);
          geneurPose = true;
          poserGeneur(type, p, x1, x2, x, allure, rng);
        }
      }
      // Caisse bonus ou boîte aux lettres, au milieu du toit, loin des bords.
      if (p.calme) {
        // Bouche d'aération et sortie du conduit : ni caisse ni boîte.
      } else if (i > 0 && suivante && !geneurPose && p.w >= 170 && (p.repit || rng() < r.probCaisse)) {
        caisse(p.x + p.w / 2 - B / 2, p.y + 66);
      } else if (i > 0 && suivante && largeurUtile >= 210 && rng() < r.probBoite) {
        // Boîtes aux lettres plus nombreuses : dès 210 de large, loin de l'atterrissage et du bord de départ.
        const bx = debut + 120 + rng() * Math.max(0, largeurUtile - 200 - B);
        boite(bx, p.y + 66);
      }
      // Aucun toit vide : au moins deux colis, et un second groupe sur les toits larges.
      if (colis.length + boites.length === objetsAvant && !geneurPose && largeurUtile >= 80) {
        rangee(debut + largeurUtile / 2, 2);
      }
      if (largeurUtile >= 300 && rng() < 0.5) rangee(debut + largeurUtile * 0.8, 2);
    }
    // Colis sur la trajectoire d'un saut : un seul, ou en arc (3 à 5) au-dessus d'un trou assez large.
    const trou = suivante ? suivante.x - (p.x + p.w) : 0;
    if (suivante && !suivante.mobile && !suivante.plongee && trou >= 40 && rng() < 0.45 + 0.2 * diff) {
      const base = Math.max(hautDe(p), suivante.y);
      if (trou >= 60 && rng() < r.probArc) {
        const nb = trou >= 85 ? 5 : trou >= 70 ? 4 : 3;
        for (let k = 0; k < nb; k += 1) {
          const u = (k + 0.5) / nb;
          // Arc sous le sommet du saut mesuré : pris en sautant, sans détour.
          colis.push({ x: p.x + p.w + u * trou - C / 2, y: base + 30 + Math.sin(Math.PI * u) * 46 });
        }
        // Colis doré possible : au sommet de l'arc, sur la courbe du saut.
        candidats.arc.push({ x: p.x + p.w + trou / 2 - TAILLES.special / 2, y: base + 30 + 46 - 1, trou });
      } else {
        colis.push({ x: (p.x + p.w + suivante.x) / 2 - C / 2, y: base + 52 });
      }
    }
  }
  // Planchers : jamais un niveau sans gêneur ni sans récompense, quelle que soit la graine.
  // Tirages à part : le reste du niveau (toits, colis, colis dorés) ne change pas.
  const rngP = alea((graine != null ? graine : n * 7919 + 13) + 104729);
  const surToit = (o, p, haut) => o.x >= p.x && o.x <= p.x + p.w && o.y >= p.y - 0.5 && o.y < p.y + haut;
  const geneursSur = (p) => geneurs.filter((e) => surToit(e, p, 120)).length;
  const boitesSur = (p) => boites.filter((b) => surToit(b, p, 120)).length;
  // Toits pleins et calmes du parcours : ni départ, ni arrivée, ni bâche, ni étages, ni fragile, ni bouche.
  const toitsLibres = plateformes.filter((p, i) => i > 0 && plateformes[i + 1] && !p.mobile && !p.flottante && !p.calme
    && !p.bache && !p.etage && !p.fragile && !p.arrivee && p.type !== 'benne' && p.type !== 'bassin');
  // Gêneurs : toits les moins occupés et les plus larges d'abord, hors toit de répit.
  const typesP = chap.tour === 0 && r.types.includes(chap.def.geneur) ? r.types.concat(chap.def.geneur) : r.types;
  const visee = cibleGeneurs(n);
  // (patrouille de 20 au moins : un toit de 170 loge un gêneur, un de 262 deux, un de 332 trois)
  // Un toit déjà occupé mais qui a de la place : ses gêneurs sont reposés, plus nombreux (toit gardé : tel quel).
  toitsLibres.filter((p) => !p.repit && !p.garde && p.w >= 170 && geneursSur(p) < capaciteGeneurs(p))
    .sort((u, v) => (geneursSur(u) - geneursSur(v)) || (v.w - u.w))
    .forEach((p) => {
      const deja = geneursSur(p);
      const nb = Math.min(capaciteGeneurs(p), deja + visee - geneurs.length);
      if (nb <= deja) return;
      for (let k = geneurs.length - 1; k >= 0; k -= 1) if (surToit(geneurs[k], p, 120)) geneurs.splice(k, 1);
      const zx1 = p.x + DEGAGEMENT_ATTERRISSAGE;
      const zx2 = p.x + p.w - 12;
      for (let k = 0; k < nb; k += 1) {
        const type = typesP[Math.floor(rngP() * typesP.length)];
        const t = TAILLES[type];
        const allure = r.vitesseGeneurs * entre(rngP, 0.85, 1.15);
        const x1 = zx1 + (k * (zx2 - zx1)) / nb;
        const x2 = zx1 + ((k + 1) * (zx2 - zx1)) / nb - t.w - (k < nb - 1 ? 8 : 0);
        if (x2 - x1 < 20) continue;
        poserGeneur(type, p, x1, x2, x1 + rngP() * (x2 - x1), allure, rngP);
      }
    });
  // Caisses bonus puis boîte aux lettres : places libres des toits larges, sans gêneur de préférence.
  const placesLibres = () => {
    const l = [];
    toitsLibres.filter(toitRecompense).forEach((p) => {
      // Une boîte posée avant prend une place ; sinon la place se décale.
      const libre = (x) => !boites.some((b) => surToit(b, p, 120) && Math.abs(b.x - x) < 40);
      let reste = emplacementsRecompense(p).length - boitesSur(p);
      emplacementsRecompense(p).concat(emplacementsRepli(p)).forEach((x) => {
        if (reste > 0 && libre(x) && !l.some((o) => o.p === p && Math.abs(o.x - x) < 40)) {
          l.push({ p, x });
          reste -= 1;
        }
      });
    });
    return l.sort((u, v) => (geneursSur(u.p) - geneursSur(v.p)) || (boitesSur(u.p) - boitesSur(v.p)) || (v.p.w - u.p.w));
  };
  // Plus de place : une boîte en trop devient une caisse (la boîte du plancher reste).
  for (let k = boites.length - 1; k > 0 && nbCaisses + placesLibres().length < PLANCHER_CAISSES && nbBoites > PLANCHER_BOITES; k -= 1) {
    if (!boites[k].recompense) continue;
    delete boites[k].recompense;
    boites[k].bonus = ORDRE_CAISSE[(n + nbCaisses) % ORDRE_CAISSE.length];
    nbCaisses += 1;
    nbBoites -= 1;
  }
  while (nbCaisses < PLANCHER_CAISSES) {
    const pl = placesLibres()[0];
    if (!pl) break;
    caisse(pl.x, pl.p.y + 66);
  }
  while (nbBoites < PLANCHER_BOITES) {
    const pl = placesLibres()[0];
    if (!pl) break;
    boite(pl.x, pl.p.y + 66);
  }
  colis.push(...colisEtages, ...colisPlongee);
  // Plongée : un colis sous l'eau peut devenir le colis doré.
  colisPlongee.forEach((c) => candidats.plongee.push({ x: c.x - 1, y: c.y - 1 }));
  // 3 colis dorés cachés, chacun d'un genre différent si possible : en hauteur (cachette ou étages),
  // au sommet d'une bâche, puis sous l'eau ou au sommet d'un arc au-dessus du plus large trou.
  const melanger = (l) => l.map((v) => [rng(), v]).sort((u, v) => u[0] - v[0]).map((x) => x[1]);
  const arcs = candidats.arc.slice().sort((u, v) => v.trou - u.trou);
  const ordre = [
    melanger(candidats.cachette).concat(melanger(candidats.etage)),
    melanger(candidats.bache),
    melanger(candidats.plongee).concat(arcs),
    melanger(candidats.etage).concat(melanger(candidats.secours), melanger(candidats.bache), melanger(candidats.cachette)),
  ];
  const speciaux = [];
  const libre = (c) => !speciaux.some((o) => Math.abs(o.x - c.x) < 30 && Math.abs(o.y - c.y) < 30);
  ordre.forEach((liste) => {
    if (speciaux.length >= 3) return;
    const c = liste.find(libre);
    if (c) speciaux.push({ id: speciaux.length, x: Math.round(c.x), y: Math.round(c.y), pris: false });
  });
  ordre[3].forEach((c) => { if (speciaux.length < 3 && libre(c)) speciaux.push({ id: speciaux.length, x: Math.round(c.x), y: Math.round(c.y), pris: false }); });
  // Aucun colis ordinaire sous un colis doré.
  for (let k = colis.length - 1; k >= 0; k -= 1) {
    const c = colis[k];
    if (speciaux.some((o) => Math.abs(o.x - c.x) < 22 && Math.abs(o.y - c.y) < 22)) colis.splice(k, 1);
  }
  colis.forEach((c, k) => { c.id = k; c.pris = false; });
  boites.forEach((b, k) => { b.id = k; b.choc = 0; });
  geneurs.forEach((g, k) => { g.id = k; g.actif = true; g.ecarte = 0; g.temps = 0; });

  // Gouttières (face gauche de l'immeuble haut) et bassins, lus par la physique et le décor.
  const gouttieres = [];
  plateformes.forEach((p, i) => {
    if (p.gouttiere) gouttieres.push({ x: p.x, bas: hautDe(plateformes[i - 1]), haut: p.y, id: p.id });
  });
  const eaux = plateformes.filter((p) => p.type === 'bassin').map((p) => ({ x: p.x, w: p.w, y: p.y, eau: p.eau, variante: p.variante, id: p.id, vert: !!mondeN.eauVerte }));
  plongees.forEach((pl) => eaux.push({ x: pl.x, w: pl.w, y: pl.fond, eau: pl.eau, profond: true, vert: pl.vert, id: pl.id }));
  // Désert : tornades annoncées (elles partent quand le livreur passe le déclencheur) et tempêtes de sable.
  const tornades = [];
  const tempetes = [];
  if (mondeN.tornades) {
    const nbT = diff > 0.6 ? 2 : 1;
    const candidats = plateformes.filter((p) => !p.flottante && !p.mobile && !p.fragile && !p.arrivee && p.type !== 'benne' && p.type !== 'bassin' && p.x > 300);
    for (let k = 0; k < nbT && candidats.length; k += 1) {
      const cible = fin.x * (nbT === 1 ? 0.5 : 0.3 + 0.4 * k) + entre(rng, -0.08, 0.08) * fin.x;
      const p = candidats.reduce((a, b) => (Math.abs(b.x - cible) < Math.abs(a.x - cible) ? b : a));
      if (tornades.some((t) => Math.abs(t.declencheur - (p.x + 40)) < 400)) continue;
      tornades.push({
        id: `tor${k}`, declencheur: p.x + 40, x: p.x + 40 + 380, y: hautDe(p), w: TORNADE.w, h: TORNADE.h,
        dir: -1, vit: 45 + 20 * diff, duree: TORNADE.duree, etat: 'attente', age: 0,
      });
    }
  }
  if (mondeN.tempetes) {
    tempetes.push({ debut: entre(rng, 10, 20), duree: 7, annoncee: false });
    tempetes.push({ debut: entre(rng, 40, 55), duree: 7, annoncee: false });
  }
  const bouches = plateformes.filter((p) => p.bouche).map((p) => ({ ...p.bouche, y: p.y, sol: p.id }));
  // Rafales de vent (au-dessus des toits venteux) et drapeaux (mi-parcours, entrée de l'arène).
  const vents = plateformes.filter((p) => p.vent).map((p, k) => ({
    id: `v${k}`, x1: p.x + 20, x2: p.x + p.w - 20, y: p.y, sol: p.id, ...p.vent, annonce: false,
  }));
  const drapeaux = plateformes.filter((p) => p.drapeau).map((p, k) => ({ id: k, x: Math.round(p.x + p.w / 2), y: p.y, sol: p.id, pris: false }));
  // Chrono : du temps en plus pour attendre l'ascenseur, nager et grimper.
  const nbAsc = plateformes.filter((p) => p.mobile && p.mobile.ascenseur).length;
  const course = Math.round(((fin.x + fin.w) / VITESSE) * r.facteur + 15);
  const nbEauxSimples = eaux.filter((e) => !e.profond).length;
  // Plongée : le temps d'attendre son souffle et de passer chaque mur d'algues.
  const tempsPlongees = plateformes.filter((p) => p.plongee).reduce((t, p) => t + 6 + p.plongee.w / 30 + 3 * p.plongee.murs.length, 0);
  // Château : le temps de battre le drone.
  const tempsBoss = boss ? 10 + 6 * boss.pv : 0;
  const limite = Math.round(Math.max(r.limite, course) + 6 * nbAsc + 3 * nbEauxSimples + 3 * gouttieres.length + tempsPlongees + tempsBoss);

  const { decor, motif, monde } = decorNiveau(n);
  return {
    niveau: n,
    longueur: fin.x + fin.w,
    plateformes,
    etages,
    ressorts,
    baches,
    boites,
    colis,
    geneurs,
    porte,
    depart: { x: 20 - DECALAGE_DEPART, y: 0 },
    decor,
    motif,
    monde,
    limite,
    tempsCible: limite,
    terrain: terrain.id,
    segments,
    gouttieres,
    eaux,
    bouches,
    fonds,
    plongees,
    algues: alguesNiv,
    poissons: poissonsNiv,
    tornades,
    tempetes,
    drapeaux,
    speciaux,
    vents,
    boss,
    chapitre: { numero: chap.numero, niveauDansMonde: chap.niveauDansMonde, chateau: chap.chateau, nouveaute: nv, monde },
  };
}

// ---- Partie ----
/** Monde d'un niveau. `report` : { score, vies, pieces, grand } de la partie en cours. */
export function creerMonde(niveau, report = {}, graine) {
  const niv = genererNiveau(niveau, graine);
  const m = {
    ...niv,
    // Physique : chaîne du niveau et passerelles des étages ; décor fixe : la chaîne seule.
    plateformes: niv.plateformes.concat(niv.etages, niv.fonds),
    plateformesDecor: niv.plateformes,
    env: { eaux: niv.eaux, gouttieres: niv.gouttieres, algues: niv.algues },
    poissons: niv.poissons.map((f) => ({ ...f })),
    tornades: niv.tornades.map((t) => ({ ...t })),
    tempetes: niv.tempetes.map((t) => ({ ...t })),
    drapeaux: niv.drapeaux.map((d) => ({ ...d })),
    speciaux: niv.speciaux.map((c) => ({ ...c })),
    vents: niv.vents.map((v) => ({ ...v })),
    boss: niv.boss ? { ...niv.boss, arene: { ...niv.boss.arene } } : null,
    porte: { ...niv.porte },
    projectiles: [],
    compteurProjectiles: 0,
    reprise: null, // dernier drapeau pris : { sol, x, reste }
    speciauxPris: 0,
    viesPerduesNiveau: 0,
    etoilesNiveau: 0,
    porteAnnonce: 0,
    oxygene: 1,
    tempete: 0,
    passage: null,
    joueur: nouveauJoueur(niv.depart.x, niv.depart.y),
    vies: report.vies != null ? report.vies : VIES,
    score: report.score || 0,
    pieces: Math.max(0, Math.floor(Number(report.pieces) || 0)),
    grand: !!report.grand,
    colisNiveau: 0,
    ecartesNiveau: 0,
    temps: 0,
    invul: 0,
    attente: false,
    attenteArmee: false,
    vol: 0,
    etoile: 0,
    aimant: 0,
    double: 0,
    sprint: 0,
    doubleSaut: 0,
    etat: 'jeu', // jeu | livre | perdu
    bonusTemps: 0,
    dernierSol: niv.plateformes[0],
    reste: niv.limite,
    cause: null,
    popups: [],
    sorties: [],
    annonce: null,
    horloge: 0,
  };
  // Premier niveau d'un monde : la nouvelle mécanique est annoncée au départ.
  const nv = niv.chapitre.nouveaute;
  if (niv.chapitre.niveauDansMonde === 1 && ANNONCES[`nouveaute_${nv}`]) annoncer(m, `nouveaute_${nv}`);
  return m;
}

function popup(m, x, y, texte) {
  m.popups.push({ x, y, texte, age: 0, id: `${m.horloge.toFixed(3)}_${m.popups.length}` });
  if (m.popups.length > 8) m.popups.shift();
}

// Annonce en haut de la scène, sous le score : clé de texte (sous jeuToits.), durée 1,8 s.
const ANNONCES = {
  vie: { cle: 'bonusVie', icone: 'heart', couleur: '#E74C3C' },
  aimant: { cle: 'bonusAimant', icone: 'magnet', couleur: '#8E44AD', n: DUREES.aimant },
  taille: { cle: 'bonusTaille', icone: 'shield-star', couleur: '#0A9A78' },
  vol: { cle: 'bonusVol', icone: 'quadcopter', couleur: '#2D7FD3', n: DUREES.vol },
  etoile: { cle: 'bonusEtoile', icone: 'star', couleur: '#E0A100', n: DUREES.etoile },
  chrono: { cle: 'bonusChrono', icone: 'clock-plus-outline', couleur: '#16A34A', n: BONUS_CHRONO },
  double: { cle: 'bonusDouble', icone: 'numeric-2-circle', couleur: '#E8650F', n: DUREES.double },
  sprint: { cle: 'bonusSprint', icone: 'run-fast', couleur: '#D6336C', n: DUREES.sprint },
  doubleSaut: { cle: 'bonusDoubleSaut', icone: 'chevron-double-up', couleur: '#0E8C9C', n: DUREES.doubleSaut },
  encaisse: { cle: 'coupEncaisse', icone: 'shield-check', couleur: '#0A9A78' },
  tornade: { cle: 'tornade', icone: 'weather-tornado', couleur: '#B7791F' },
  tempete: { cle: 'tempeteSable', icone: 'weather-windy', couleur: '#C98A55' },
  drapeau: { cle: 'drapeau', icone: 'flag-variant', couleur: '#FF6A13' },
  special: { cle: 'colisSpecial', icone: 'package-variant-closed', couleur: '#D99A00' },
  bossArrive: { cle: 'bossArrive', icone: 'quadcopter', couleur: '#C0392B' },
  bossTouche: { cle: 'bossTouche', icone: 'quadcopter', couleur: '#E8650F' },
  bossVaincu: { cle: 'bossVaincu', icone: 'trophy', couleur: '#D99A00' },
  porteFermee: { cle: 'porteFermee', icone: 'lock', couleur: '#5E6872' },
  rafale: { cle: 'rafale', icone: 'weather-windy', couleur: '#4A90C2' },
  nouveaute_fragile: { cle: 'nouveauteFragile', icone: 'home-alert', couleur: '#FF6A13' },
  nouveaute_mobile: { cle: 'nouveauteMobile', icone: 'elevator-passenger', couleur: '#FF6A13' },
  nouveaute_eau: { cle: 'nouveauteEau', icone: 'waves', couleur: '#FF6A13' },
  nouveaute_gouttiere: { cle: 'nouveauteGouttiere', icone: 'pipe', couleur: '#FF6A13' },
  nouveaute_vent: { cle: 'nouveauteVent', icone: 'weather-windy', couleur: '#FF6A13' },
  nouveaute_glace: { cle: 'nouveauteGlace', icone: 'snowflake', couleur: '#FF6A13' },
  nouveaute_mixte: { cle: 'nouveauteMixte', icone: 'shuffle-variant', couleur: '#FF6A13' },
  nouveaute_tout: { cle: 'nouveauteTout', icone: 'pine-tree', couleur: '#FF6A13' },
};
function annoncer(m, type) {
  m.annonce = { ...ANNONCES[type], type, age: 0, id: `${type}_${m.horloge.toFixed(3)}` };
}

// Un colis de plus : tous les PALIER_PIECES, une vie (si il en manque), sinon un aimant.
function gagnerPiece(m, evenements) {
  m.pieces += 1;
  if (m.pieces % PALIER_PIECES !== 0) return;
  if (m.vies < VIES) {
    m.vies += 1;
    annoncer(m, 'vie');
  } else {
    m.aimant = DUREES.aimant;
    annoncer(m, 'aimant');
  }
  evenements.push({ type: 'bonus' });
}

function appliquerCaisse(m, b, evenements) {
  const type = b.bonus;
  if (type === 'taille') m.grand = true;
  else if (type === 'vol') m.vol = DUREES.vol;
  else if (type === 'etoile') m.etoile = DUREES.etoile;
  else if (type === 'chrono') m.reste += BONUS_CHRONO;
  else if (type === 'double') m.double = DUREES.double;
  m.score += POINTS.caisse;
  m.sorties.push({ type, x: b.x + b.w / 2, y: b.y + b.h, age: 0, id: `s${b.id}` });
  annoncer(m, type);
  evenements.push({ type: 'bonus' });
}

// Boîte aux lettres frappée : toujours un colis (points et compte), et parfois un petit pouvoir en plus.
function appliquerBoite(m, b, evenements) {
  const pts = points(m, POINTS.boite);
  m.score += pts;
  m.colisNiveau += 1;
  popup(m, b.x + b.w / 2, b.y + b.h + 6, `+${pts}`);
  const type = b.recompense && b.recompense !== 'colis' ? b.recompense : null;
  m.sorties.push({ type: type || 'colis', x: b.x + b.w / 2, y: b.y + b.h, age: 0, id: `s${b.id}` });
  evenements.push({ type: 'boite' });
  gagnerPiece(m, evenements);
  if (type) {
    m[type] = DUREES[type];
    annoncer(m, type);
    evenements.push({ type: 'bonus' });
  }
}

// Points d'un objet ramassé ou d'un gêneur écarté : doublés pendant le bonus « double ».
function points(m, base) {
  return m.double > 0 ? base * 2 : base;
}

function chevauche(j, e, marge) {
  const h = j.accroupi ? HAUTEUR_ACCROUPI : HAUTEUR;
  return j.x + LARGEUR - marge > e.x && j.x + marge < e.x + e.w
    && j.y + h - marge > e.y && j.y + marge < e.y + e.h;
}

function perdreVie(m, evenements, cause) {
  m.vies -= 1;
  m.viesPerduesNiveau = (m.viesPerduesNiveau || 0) + 1;
  evenements.push({ type: cause });
  if (m.vies <= 0) {
    m.vies = 0;
    m.etat = 'perdu';
  }
}

/**
 * Coup reçu (gêneur, projectile, drone) : rien sous l'étoile ni pendant
 * l'invincibilité ; le grand livreur perd sa taille ; sinon une vie et la
 * reprise. Vrai si le livreur a été replacé (le sous-pas s'arrête là).
 */
function coup(m, evenements, j) {
  if (m.etoile > 0 || m.invul > 0) return false;
  if (m.grand) {
    m.grand = false;
    m.invul = INVUL_REPRISE;
    annoncer(m, 'encaisse');
    evenements.push({ type: 'encaisse' });
    return false;
  }
  perdreVie(m, evenements, 'touche');
  if (m.etat === 'jeu') reapparaitre(m, j.x);
  return true;
}

// Mouette : vole haut en va-et-vient, pique droit sur le livreur passé dessous, reste un instant au ras du toit, remonte.
function majMouette(m, e, j, dt, evenements) {
  e.age += dt;
  if (e.repos > 0) e.repos -= dt;
  const dx = j.x + LARGEUR / 2 - (e.x + e.w / 2);
  if (e.etat === 'haut') {
    const nx = e.cx + Math.sin(e.temps * e.vitesse + e.phase) * e.amp;
    e.dir = nx >= e.x ? 1 : -1;
    e.x = nx;
    e.y = e.base + Math.sin(e.temps * 2 + e.phase) * 5;
    if (!m.attente && e.repos <= 0 && Math.abs(dx) < 40 && j.y < e.y && j.y >= e.toit - 2) {
      e.etat = 'descente';
      e.age = 0;
      evenements.push({ type: 'pique' });
    }
    return;
  }
  // Pendant le piqué, le va-et-vient est suspendu (il reprend là où il s'était arrêté).
  e.temps -= dt;
  const xmin = e.cx - e.amp;
  const xmax = e.cx + e.amp;
  if (e.etat === 'descente') {
    e.x = borner(e.x + Math.sign(dx) * 60 * dt, xmin, xmax);
    e.y = Math.max(e.toit + 2, e.y - 230 * dt);
    if (e.y <= e.toit + 2) { e.etat = 'bas'; e.age = 0; }
  } else if (e.etat === 'bas') {
    if (e.age > 0.35) { e.etat = 'montee'; e.age = 0; }
  } else {
    e.y = Math.min(e.base, e.y + 120 * dt);
    // Retour en douceur vers sa trajectoire.
    const nx = e.cx + Math.sin(e.temps * e.vitesse + e.phase) * e.amp;
    e.x += borner(nx - e.x, -80 * dt, 80 * dt);
    if (e.y >= e.base && Math.abs(nx - e.x) < 1) { e.etat = 'haut'; e.repos = 1.6; }
  }
}

// Rival : patrouille ; livreur devant lui sur son toit → alerte (« ! », 0,5 s) → charge jusqu'au bout → repos 1 s.
function majRival(m, e, j, dt, evenements) {
  e.age += dt;
  if (e.etat === 'patrouille') {
    e.x += e.vx * dt;
    if (e.x < e.x1) { e.x = e.x1; e.vx = Math.abs(e.vx); }
    if (e.x > e.x2) { e.x = e.x2; e.vx = -Math.abs(e.vx); }
    e.dir = e.vx >= 0 ? 1 : -1;
    const dx = j.x + LARGEUR / 2 - (e.x + e.w / 2);
    const surSonToit = Math.abs(j.y - e.base) < 14 && j.x + LARGEUR > e.x1 - 60 && j.x < e.x2 + e.w + 30;
    if (!m.attente && surSonToit && dx * e.dir > 0 && Math.abs(dx) < 180) {
      e.etat = 'alerte';
      e.age = 0;
      evenements.push({ type: 'charge' });
    }
  } else if (e.etat === 'alerte') {
    if (e.age >= 0.5) { e.etat = 'charge'; e.age = 0; }
  } else if (e.etat === 'charge') {
    e.x += e.dir * e.vCharge * dt;
    if (e.x <= e.x1 || e.x >= e.x2) {
      e.x = borner(e.x, e.x1, e.x2);
      e.etat = 'repos';
      e.age = 0;
    }
  } else if (e.age >= 1) {
    e.etat = 'patrouille';
    e.vx = -e.dir * e.vBase;
  }
}

// Arroseur : fait les cent pas, se tourne vers le livreur et lance une bombe à eau en cloche (visée sur sa position).
function majArroseur(m, e, j, dt, evenements) {
  e.x += e.vx * dt;
  if (e.x < e.x1) { e.x = e.x1; e.vx = Math.abs(e.vx); }
  if (e.x > e.x2) { e.x = e.x2; e.vx = -Math.abs(e.vx); }
  if (e.lance > 0) e.lance = Math.max(0, e.lance - dt * 1.5);
  e.recharge -= dt;
  const dx = j.x + LARGEUR / 2 - (e.x + e.w / 2);
  e.dir = dx >= 0 ? 1 : -1;
  if (e.recharge > 0 || m.attente || Math.abs(dx) > e.portee || Math.abs(j.y - e.base) > 140 || m.projectiles.length >= 8) return;
  e.recharge = e.periode;
  e.lance = 1;
  const T = 0.9;
  const depart = e.y + e.h;
  m.projectiles.push({
    id: `p${(m.compteurProjectiles = (m.compteurProjectiles || 0) + 1)}`, type: 'ballon', ...TAILLES.ballon,
    x: e.x + e.w / 2 - TAILLES.ballon.w / 2, y: depart,
    vx: borner(dx / T, -260, 260), vy: borner((j.y - depart) / T + 0.5 * GRAVITE_BALLON * T, 120, 520), age: 0,
  });
  evenements.push({ type: 'lance' });
}

// Hauteur du toit plein sous x (décor fixe), sinon null (trou).
function solSous(m, x) {
  const liste = m.plateformesDecor || m.plateformes;
  let y = null;
  for (let i = 0; i < liste.length; i += 1) {
    const p = liste[i];
    if (!p.flottante && !p.mobile && x >= p.x && x <= p.x + p.w) y = y == null ? p.y : Math.max(y, p.y);
  }
  return y;
}

// Bombes à eau et colis piégés : ils tombent, éclatent au sol ; rend vrai si le livreur est touché.
function majProjectiles(m, j, dt, evenements) {
  const liste = m.projectiles || [];
  let touche = false;
  for (let i = liste.length - 1; i >= 0; i -= 1) {
    const b = liste[i];
    b.age += dt;
    b.vy -= (b.type === 'bombe' ? 520 : GRAVITE_BALLON) * dt;
    b.x += b.vx * dt;
    b.y += b.vy * dt;
    let fini = b.age > 4 || b.y < LIMITE_CHUTE;
    if (!fini && b.vy < 0) {
      const sol = b.sol != null ? b.sol : solSous(m, b.x + b.w / 2);
      if (sol != null && b.y <= sol) {
        fini = true;
        if (b.type === 'bombe') evenements.push({ type: 'bombe' });
      }
    }
    if (!fini && !m.attente && Math.abs(b.x - j.x) < 40 && chevauche(j, b, 2)) {
      fini = true;
      touche = true;
    }
    if (fini) liste.splice(i, 1);
  }
  return touche;
}

/**
 * Drone géant du château : en veille jusqu'à l'entrée dans l'arène, puis vol
 * (va-et-vient hors de portée, colis piégés lâchés à intervalle), alerte
 * (clignote au-dessus du livreur), piqué, reste en bas (on lui saute dessus),
 * remonte. Rend 'touche' si le livreur le heurte autrement que par-dessus.
 */
function majBoss(m, j, dt, evenements, avantY, cmd) {
  const b = m.boss;
  if (!b) return null;
  b.age += dt;
  if (b.etat === 'vaincu') {
    b.y -= 90 * dt;
    return null;
  }
  const A = b.arene;
  const haut = A.y + HAUT_BOSS;
  if (b.etat === 'veille') {
    if (!m.attente && j.x >= A.x1 + 30) {
      b.etat = 'vol';
      b.age = 0;
      annoncer(m, 'bossArrive');
    }
    return null;
  }
  if (b.etat === 'vol') {
    // Va-et-vient d'un bout à l'autre de l'arène.
    if (Math.abs(b.x - b.cible) < 4) b.cible = b.cible <= (A.x1 + A.x2) / 2 - b.w / 2 ? A.x2 - b.w : A.x1;
    b.x += borner(b.cible - b.x, -b.vitesse * dt, b.vitesse * dt);
    b.y += (haut + Math.sin(b.age * 2.2) * 6 - b.y) * Math.min(1, dt * 3);
    b.bombe -= dt;
    if (b.bombe <= 0) {
      b.bombe = b.periodeBombe;
      const salve = b.salve && b.pv < b.pvMax ? [-70, 0, 70] : [0];
      salve.forEach((vx) => m.projectiles.push({
        id: `p${(m.compteurProjectiles = (m.compteurProjectiles || 0) + 1)}`, type: 'bombe', ...TAILLES.bombe,
        x: b.x + b.w / 2 - TAILLES.bombe.w / 2, y: b.y - TAILLES.bombe.h, vx, vy: -30, sol: A.y, age: 0,
      }));
    }
    if (b.age >= b.dureeVol) {
      b.etat = 'alerte';
      b.age = 0;
      b.cibleX = borner(j.x + LARGEUR / 2 - b.w / 2, A.x1, A.x2 - b.w);
      evenements.push({ type: 'pique' });
    }
  } else if (b.etat === 'alerte') {
    b.x += borner(b.cibleX - b.x, -220 * dt, 220 * dt);
    if (b.age >= 0.8) { b.etat = 'pique'; b.age = 0; }
  } else if (b.etat === 'pique') {
    b.y = Math.max(A.y + BAS_BOSS, b.y - 300 * dt);
    if (b.y <= A.y + BAS_BOSS) { b.etat = 'bas'; b.age = 0; }
  } else if (b.etat === 'bas') {
    if (b.age >= b.dureeBas) { b.etat = 'remonte'; b.age = 0; }
  } else if (b.etat === 'touche') {
    b.y = Math.min(haut, b.y + 200 * dt);
    if (b.age >= 0.6) { b.etat = 'remonte'; b.age = 0; }
  } else {
    b.y = Math.min(haut, b.y + 150 * dt);
    if (b.y >= haut) { b.etat = 'vol'; b.age = 0; }
  }
  if (m.attente || b.etat === 'touche' || !chevauche(j, b, 4)) return null;
  const parDessus = j.vy < 0 && avantY >= b.y + b.h - 12;
  if (!parDessus && !(m.etoile > 0)) return 'touche';
  if (parDessus) {
    j.vy = cmd.sautTenu ? REBOND_TENU : REBOND;
    j.enSaut = !!cmd.sautTenu;
    j.tenue = TENUE_MAX;
  }
  b.pv -= 1;
  const pts = points(m, POINTS.bossCoup);
  m.score += pts;
  popup(m, b.x + b.w / 2, b.y + b.h, `+${pts}`);
  if (b.pv <= 0) {
    b.etat = 'vaincu';
    b.age = 0;
    m.porte.fermee = false;
    m.score += points(m, POINTS.boss);
    m.projectiles = m.projectiles.filter((p) => p.type !== 'bombe');
    annoncer(m, 'bossVaincu');
    evenements.push({ type: 'bossVaincu' });
  } else {
    b.etat = 'touche';
    b.age = 0;
    annoncer(m, 'bossTouche');
    evenements.push({ type: 'bossTouche' });
  }
  return null;
}

/**
 * Reprise sûre après une chute ou un coup : point sûr (pointDeReprise),
 * livreur immobile et invincible jusqu'au prochain geste, puis encore
 * INVUL_REPRISE secondes.
 */
export function reapparaitre(m, xMort) {
  m.plateformes.forEach((p) => {
    if (p.fragile) {
      p.tombe = 0;
      p.effondre = false;
      p.chute = 0;
      p.reforme = 0;
    }
  });
  // Reprise au dernier drapeau pris, sinon au départ ; le chrono revient au moins à celui du drapeau.
  let limiteX = xMort;
  if (m.drapeaux) {
    const cp = m.reprise;
    const sol = cp && m.plateformes.find((q) => q.id === cp.sol);
    m.dernierSol = sol || m.plateformes[0];
    limiteX = Math.min(xMort, (sol ? cp.x : m.depart.x + 80) + LARGEUR);
    m.reste = Math.max(m.reste, cp ? cp.reste : m.limite);
  }
  if (m.boss && m.boss.etat !== 'vaincu') {
    const b = m.boss;
    b.etat = 'veille';
    b.age = 0;
    b.y = b.arene.y + HAUT_BOSS;
    b.x = Math.round((b.arene.x1 + b.arene.x2) / 2 - b.w / 2);
  }
  if (m.projectiles) m.projectiles.length = 0;
  const { p, x } = pointDeReprise(m, limiteX);
  m.joueur = nouveauJoueur(x, hautDe(p));
  m.joueur.sol = p;
  m.dernierSol = p;
  m.attente = true;
  m.attenteArmee = false;
  m.invul = INVUL_REPRISE;
  m.vol = 0;
  m.oxygene = 1;
}

const CMD_VIDE = { gauche: false, droite: false, sautTenu: false, sautAppui: false, bas: false };

/**
 * Avance le monde de `dt` secondes (borné, découpé en petits pas).
 * `cmd` : { gauche, droite, sautTenu, sautAppui, bas, geste } (sautAppui :
 * appui neuf, bas : accroupi demandé, geste : nouveau geste gauche, droite ou
 * haut ce tour-ci, il relance le livreur après une reprise).
 * Rend la liste des événements : colis, boite, bonus, ecarte, encaisse,
 * touche, chute, temps, livre, reprise, plouf, grimpe, conduit, sortieConduit, doubleSaut, ressort, noyade, tornade.
 */
export function pas(m, dtBrut, cmd) {
  const evenements = [];
  if (m.etat !== 'jeu') return evenements;
  const dtTotal = borner(dtBrut || 0, 0, 0.05);
  if (m.attente && m.attenteArmee && (cmd.geste || cmd.sautAppui)) {
    m.attente = false;
    m.invul = INVUL_REPRISE;
    evenements.push({ type: 'reprise' });
  }
  if (cmd.sautAppui && !m.attente) demanderSaut(m.joueur);
  const n = Math.max(1, Math.ceil(dtTotal / PAS_MAX));
  const dt = dtTotal / n;
  for (let k = 0; k < n && m.etat === 'jeu'; k += 1) sousPas(m, dt, m.attente ? CMD_VIDE : cmd, evenements);
  if (m.attente) m.attenteArmee = true;
  for (let i = m.popups.length - 1; i >= 0; i -= 1) {
    m.popups[i].age += dtTotal;
    if (m.popups[i].age > 0.9) m.popups.splice(i, 1);
  }
  for (let i = m.sorties.length - 1; i >= 0; i -= 1) {
    m.sorties[i].age += dtTotal;
    if (m.sorties[i].age > DUREE_SORTIE) m.sorties.splice(i, 1);
  }
  if (m.annonce) {
    m.annonce.age += dtTotal;
    if (m.annonce.age > 1.8) m.annonce = null;
  }
  return evenements;
}

function sousPas(m, dtPas, cmdBrut, evenements) {
  const dt = dtPas;
  let cmd = cmdBrut;
  const j = m.joueur;
  m.temps += dt;
  m.horloge += dt;
  if (m.invul > 0 && !m.attente) m.invul -= dt;
  if (m.vol > 0) m.vol = Math.max(0, m.vol - dt);
  if (m.etoile > 0) m.etoile = Math.max(0, m.etoile - dt);
  if (m.aimant > 0) m.aimant = Math.max(0, m.aimant - dt);
  if (m.double > 0 && !m.attente) m.double = Math.max(0, m.double - dt);
  if (m.sprint > 0 && !m.attente) m.sprint = Math.max(0, m.sprint - dt);
  if (m.doubleSaut > 0 && !m.attente) m.doubleSaut = Math.max(0, m.doubleSaut - dt);
  j.vol = m.vol > 0;
  j.sprint = m.sprint > 0;
  j.doubleSaut = m.doubleSaut > 0;
  const avantY = j.y;

  // Plateformes mobiles (elles emportent le livreur) et toits qui s'effondrent.
  for (let i = 0; i < m.plateformes.length; i += 1) {
    const p = m.plateformes[i];
    if (p.mobile) {
      const np = positionMobile(p, m.horloge);
      if (j.sol === p) {
        j.x += np.x - p.x;
        j.y = np.y;
      }
      p.x = np.x;
      p.y = np.y;
    } else if (p.fragile) {
      if (p.effondre) {
        p.chute += (160 + p.chute * 2) * dt;
        // Le toit se reforme : on n'est jamais bloqué devant un trou devenu trop grand.
        p.reforme += dt;
        if (p.reforme > 3.5 && !(j.x + LARGEUR > p.x && j.x < p.x + p.w)) {
          p.effondre = false;
          p.tombe = 0;
          p.chute = 0;
          p.reforme = 0;
        }
      } else if (p.tombe > 0) {
        p.tombe += dt;
        if (p.tombe >= p.retard) p.effondre = true;
      }
    }
  }
  if (j.sol && j.sol.fragile && !j.sol.effondre && !(j.sol.tombe > 0)) j.sol.tombe = 0.0001;

  // Chrono (arrêté pendant l'attente de reprise) : à zéro, une vie est perdue.
  if (!m.attente) m.reste -= dt;
  if (m.reste <= 0) {
    m.reste = RESERVE_TEMPS;
    m.invul = INVUL_REPRISE;
    perdreVie(m, evenements, 'temps');
    if (m.etat !== 'jeu') return;
  }

  // Dans le conduit d'une bouche d'aération : le livreur file sous les toits, à l'abri.
  if (m.passage) {
    const ps = m.passage;
    ps.t += dt;
    const u = Math.min(1, ps.t / ps.duree);
    j.x = ps.de.x + (ps.vers.x - ps.de.x) * u;
    j.y = ps.de.y + (ps.vers.y - ps.de.y) * u;
    j.vx = 0;
    j.vy = 0;
    if (u >= 1) {
      m.passage = null;
      j.y = ps.vers.y;
      j.vy = PASSAGE.sortie;
      j.sol = null;
      j.enSaut = false;
      j.accroupi = false;
      m.invul = Math.max(m.invul, 0.6);
      evenements.push({ type: 'sortieConduit' });
    }
    return;
  }

  // Accroupi : seulement au sol, jamais en plein saut.
  const etaitAccroupi = j.accroupi;
  j.accroupi = !!(cmd.bas && j.sol && !(j.tampon > 0));
  if (j.accroupi && !etaitAccroupi) evenements.push({ type: 'accroupi' });
  if (m.attente) cmd = CMD_VIDE;
  const etaitDansEau = !!j.dansEau;
  const frappee = physiqueJoueur(j, m.plateformes, m.boites, cmd, dt, m.env);
  if (j.dansEau && !etaitDansEau) evenements.push({ type: 'plouf' });
  // Oxygène (bassin profond) : à zéro, une vie est perdue et on reprend hors de l'eau.
  m.oxygene = majOxygene(m.oxygene == null ? 1 : m.oxygene, j, j.eau, dt);
  if (m.oxygene <= 0) {
    m.oxygene = 1;
    perdreVie(m, evenements, 'noyade');
    if (m.etat !== 'jeu') return;
    reapparaitre(m, j.x);
    return;
  }
  // Tempêtes de sable : le voile monte et redescend doucement, jamais opaque (rendu borné à l'écran).
  const tempetes = m.tempetes || [];
  let voile = 0;
  for (let i = 0; i < tempetes.length; i += 1) {
    const tp = tempetes[i];
    const u = m.temps - tp.debut;
    if (u < 0 || u > tp.duree) continue;
    if (!tp.annoncee) {
      tp.annoncee = true;
      annoncer(m, 'tempete');
    }
    voile = Math.max(voile, Math.min(1, u / 1.2, (tp.duree - u) / 1.2));
  }
  m.tempete = voile;
  // Tornades : annoncées quand le livreur passe le déclencheur, elles poussent de côté
  // un livreur au sol sans jamais le faire tomber de son toit.
  const tornades = m.tornades || [];
  for (let i = 0; i < tornades.length; i += 1) {
    const t = tornades[i];
    if (t.etat === 'finie') continue;
    t.age += dt;
    if (t.etat === 'attente') {
      if (j.x >= t.declencheur && !m.attente) {
        t.etat = 'alerte';
        t.age = 0;
        annoncer(m, 'tornade');
        evenements.push({ type: 'tornade' });
      }
      continue;
    }
    if (t.etat === 'alerte') {
      if (t.age >= TORNADE.alerte) {
        t.etat = 'active';
        t.age = 0;
      }
      continue;
    }
    t.x += t.vit * t.dir * dt;
    const dessous = m.plateformesDecor.find((p) => !p.flottante && !p.mobile && t.x >= p.x && t.x <= p.x + p.w);
    t.y = dessous ? hautDe(dessous) : 0;
    if (t.age >= t.duree) {
      t.etat = 'finie';
      t.age = 0;
      continue;
    }
    const s = j.sol;
    if (m.attente || !s || j.dansEau || Math.abs(j.x + LARGEUR / 2 - t.x) > t.w / 2 + 10 || Math.abs(j.y - t.y) > t.h) continue;
    const lo = s.x + 6;
    const hi = s.x + s.w - LARGEUR - 6;
    const nx = j.x + TORNADE.poussee * t.dir * dt;
    if (t.dir < 0 && j.x > lo) j.x = Math.max(lo, nx);
    else if (t.dir > 0 && j.x < hi) j.x = Math.min(hi, nx);
  }
  // Rafales : au sol sur un toit venteux, le livreur est poussé, jamais hors du toit.
  const vents = m.vents || [];
  for (let i = 0; i < vents.length; i += 1) {
    const v = vents[i];
    const f = ventSouffle(v, m.horloge);
    if (f > 0.05 && !v.annonce && !m.attente && j.x + LARGEUR > v.x1 - 120 && j.x < v.x2) {
      v.annonce = true;
      annoncer(m, 'rafale');
      evenements.push({ type: 'rafale' });
    }
    const s = j.sol;
    if (f <= 0 || m.attente || !s || s.id !== v.sol || j.dansEau || j.x + LARGEUR < v.x1 || j.x > v.x2) continue;
    const lo = s.x + 6;
    const hi = s.x + s.w - LARGEUR - 6;
    const nx = j.x + v.force * f * v.dir * dt;
    if (v.dir < 0 && j.x > lo) j.x = Math.max(lo, nx);
    else if (v.dir > 0 && j.x < hi) j.x = Math.min(hi, nx);
  }
  // Drapeaux : passé le mât, la reprise se fait là (chrono du moment gardé).
  const drapeaux = m.drapeaux || [];
  for (let i = 0; i < drapeaux.length; i += 1) {
    const d = drapeaux[i];
    if (d.pris || m.attente || j.x + LARGEUR / 2 < d.x) continue;
    d.pris = true;
    m.reprise = { sol: d.sol, x: d.x, reste: m.reste };
    annoncer(m, 'drapeau');
    evenements.push({ type: 'drapeau' });
  }
  if (j.sautDouble) evenements.push({ type: 'doubleSaut' });
  if (j.grimpe) evenements.push({ type: 'grimpe' });
  // Glisser vers le bas sur une bouche d'aération : on entre dans le conduit.
  const bouche = j.sol && j.sol.bouche;
  if (bouche && cmd.bas && !m.attente && Math.abs(j.x + LARGEUR / 2 - (bouche.x + bouche.w / 2)) < bouche.w / 2 + 6) {
    m.passage = { t: 0, duree: PASSAGE.duree, de: { x: j.x, y: j.y }, vers: { x: bouche.vers.x, y: bouche.vers.y } };
    j.accroupi = true;
    evenements.push({ type: 'conduit' });
  }
  if (frappee && !frappee.frappee) {
    frappee.frappee = true;
    frappee.choc = 0.25;
    if (frappee.bonus) appliquerCaisse(m, frappee, evenements);
    else appliquerBoite(m, frappee, evenements);
  } else if (frappee) {
    frappee.choc = 0.15;
  }
  m.boites.forEach((b) => { if (b.choc > 0) b.choc -= dt; });
  // Ressort : posé dessus, le livreur est renvoyé très haut (jamais pendant l'attente de reprise).
  const ressorts = m.ressorts || [];
  for (let i = 0; i < ressorts.length; i += 1) {
    const r = ressorts[i];
    if (r.comp > 0) r.comp = Math.max(0, r.comp - dt * 3);
    if (!m.attente && j.sol && j.vy <= 0 && Math.abs(j.y - r.y) < 0.5 && j.x + LARGEUR > r.x + 2 && j.x < r.x + r.w - 2) {
      j.vy = cmd.sautTenu ? RESSORT_TENU : RESSORT;
      j.sol = null;
      j.enSaut = false;
      j.coyote = 0;
      j.tampon = 0;
      r.comp = 1;
      evenements.push({ type: 'ressort' });
    }
  }
  // Bâche tendue : même déclenchement que le ressort, renvoi fixe (on retombe sur le même toit).
  const baches = m.baches || [];
  for (let i = 0; i < baches.length; i += 1) {
    const r = baches[i];
    if (r.comp > 0) r.comp = Math.max(0, r.comp - dt * 3);
    if (!m.attente && j.sol && j.vy <= 0 && Math.abs(j.y - r.y) < 0.5 && j.x + LARGEUR > r.x + 2 && j.x < r.x + r.w - 2) {
      j.vy = BACHE;
      j.sol = null;
      j.enSaut = false;
      j.coyote = 0;
      j.tampon = 0;
      r.comp = 1;
      evenements.push({ type: 'ressort' });
    }
  }
  if (j.sol && !j.sol.flottante && !j.sol.boite && !j.sol.fragile && !j.sol.mobile && j.sol.type !== 'benne' && j.sol.type !== 'bassin' && j.sol.type !== 'fondPlongee') m.dernierSol = j.sol;

  // Colis (attirés par l'aimant).
  const C = TAILLES.colis;
  for (let i = 0; i < m.colis.length; i += 1) {
    const c = m.colis[i];
    if (c.pris) continue;
    if (m.aimant > 0) {
      const dx = j.x + LARGEUR / 2 - (c.x + C / 2);
      const dy = j.y + HAUTEUR / 2 - (c.y + C / 2);
      const d = Math.hypot(dx, dy);
      if (d < RAYON_AIMANT && d > 1) {
        const v = Math.min(d, 320 * dt);
        c.x += (dx / d) * v;
        c.y += (dy / d) * v;
      }
    }
    if (Math.abs(c.x - j.x) > 60) continue;
    if (chevauche(j, { x: c.x, y: c.y, w: C, h: C }, 1)) {
      c.pris = true;
      const pts = points(m, POINTS.colis);
      m.score += pts;
      m.colisNiveau += 1;
      popup(m, c.x + C / 2, c.y + C, `+${pts}`);
      evenements.push({ type: 'colis' });
      gagnerPiece(m, evenements);
    }
  }

  // Colis dorés cachés.
  const S = TAILLES.special;
  const speciaux = m.speciaux || [];
  for (let i = 0; i < speciaux.length; i += 1) {
    const c = speciaux[i];
    if (c.pris || Math.abs(c.x - j.x) > 60 || !chevauche(j, { x: c.x, y: c.y, w: S, h: S }, 1)) continue;
    c.pris = true;
    m.speciauxPris += 1;
    const pts = points(m, POINTS.special);
    m.score += pts;
    popup(m, c.x + S / 2, c.y + S, `+${pts}`);
    annoncer(m, 'special');
    m.annonce.n = m.speciauxPris;
    evenements.push({ type: 'special' });
  }

  // Gêneurs.
  for (let i = 0; i < m.geneurs.length; i += 1) {
    const e = m.geneurs[i];
    if (!e.actif) continue;
    e.temps += dt;
    if (e.ecarte > 0) {
      e.ecarte += dt;
      e.y += 120 * dt;
      e.x += 90 * dt * (e.dir || 1);
      if (e.ecarte > 0.7) e.actif = false;
      continue;
    }
    if (e.type === 'pigeon') {
      const nx = e.cx + Math.sin(e.temps * e.vitesse + e.phase) * e.amp;
      e.dir = nx >= e.x ? 1 : -1;
      e.x = nx;
      e.y = e.base + Math.sin(e.temps * 2.3 + e.phase) * 6;
    } else if (e.type === 'mouette') {
      majMouette(m, e, j, dt, evenements);
    } else if (e.type === 'rival') {
      majRival(m, e, j, dt, evenements);
    } else if (e.type === 'arroseur') {
      majArroseur(m, e, j, dt, evenements);
    } else {
      e.x += e.vx * dt;
      if (e.x < e.x1) { e.x = e.x1; e.vx = Math.abs(e.vx); }
      if (e.x > e.x2) { e.x = e.x2; e.vx = -Math.abs(e.vx); }
      e.dir = e.vx >= 0 ? 1 : -1;
      // Chat : bonds réguliers ; en haut du bond, le livreur passe dessous.
      if (e.type === 'chat') e.y = e.base + Math.max(0, Math.sin(e.temps * (e.bond || 2.4) + (e.phase || 0))) * CHAT_SAUT;
    }
    if (m.joueur !== j || Math.abs(e.x - j.x) > 80 || !chevauche(j, e, 3)) continue;
    const parDessus = j.vy < 0 && avantY >= e.y + e.h - 10;
    if (parDessus || m.etoile > 0) {
      // Par-dessus (ou avec l'étoile) : le gêneur est écarté.
      e.ecarte = 0.001;
      if (parDessus) {
        j.vy = cmd.sautTenu ? REBOND_TENU : REBOND;
        j.enSaut = !!cmd.sautTenu;
        j.tenue = TENUE_MAX;
      }
      const pts = points(m, POINTS[e.type] || 100);
      m.score += pts;
      m.ecartesNiveau += 1;
      popup(m, e.x + e.w / 2, e.y + e.h, `+${pts}`);
      evenements.push({ type: 'ecarte' });
    } else if (m.invul <= 0) {
      // Grand livreur : il perd sa taille au lieu d'une vie, et reste en place.
      if (coup(m, evenements, j) || m.etat !== 'jeu') return;
    }
  }

  // Bombes à eau et colis piégés, puis drone du château.
  if (m.projectiles && m.projectiles.length && majProjectiles(m, j, dt, evenements)) {
    if (coup(m, evenements, j) || m.etat !== 'jeu') return;
  }
  if (m.boss && majBoss(m, j, dt, evenements, avantY, cmd) === 'touche') {
    if (coup(m, evenements, j) || m.etat !== 'jeu') return;
  }

  // Poissons et requins du bassin profond. Le requin prévient (alerte) avant de foncer.
  const poissons = m.poissons || [];
  for (let i = 0; i < poissons.length; i += 1) {
    const f = poissons[i];
    if (!f.actif) continue;
    f.temps += dt;
    if (f.repos > 0) f.repos -= dt;
    if (f.type === 'requin' && !f.charge) {
      const devant = (j.x + LARGEUR / 2 - (f.x + f.w / 2)) * f.dir;
      const voit = j.dansEau && !m.attente && f.repos <= 0 && Math.abs(j.y + HAUTEUR / 2 - (f.y + f.h / 2)) < 18 && devant > 0 && devant < 160;
      f.alerte = voit ? Math.min(1, f.alerte + dt / 0.8) : Math.max(0, f.alerte - dt);
      if (f.alerte >= 1) f.charge = true;
    }
    const v = f.vit * (f.charge ? 2.2 : f.alerte > 0 ? 0.3 : 1);
    f.x += v * f.dir * dt;
    const bord = f.x < f.x1 || f.x > f.x2;
    if (f.x < f.x1) { f.x = f.x1; f.dir = 1; }
    if (f.x > f.x2) { f.x = f.x2; f.dir = -1; }
    if (bord && f.charge) {
      f.charge = false;
      f.alerte = 0;
      f.repos = 1.5;
    }
    if (f.type === 'poisson') f.y = f.base + Math.sin(f.temps * 2 + f.phase) * 3;
    if (m.joueur !== j || Math.abs(f.x - j.x) > 80 || !chevauche(j, f, 3)) continue;
    if (m.etoile > 0) {
      f.actif = false;
      const pts = points(m, POINTS[f.type] || 100);
      m.score += pts;
      popup(m, f.x + f.w / 2, f.y + f.h, `+${pts}`);
      evenements.push({ type: 'ecarte' });
    } else if (m.invul <= 0) {
      if (m.grand) {
        m.grand = false;
        m.invul = INVUL_REPRISE;
        annoncer(m, 'encaisse');
        evenements.push({ type: 'encaisse' });
        continue;
      }
      perdreVie(m, evenements, 'touche');
      if (m.etat !== 'jeu') return;
      reapparaitre(m, j.x);
      return;
    }
  }

  // Chute dans un trou.
  if (j.y < LIMITE_CHUTE) {
    perdreVie(m, evenements, 'chute');
    if (m.etat !== 'jeu') return;
    reapparaitre(m, j.x);
    return;
  }

  // Porte du client.
  if (m.porteAnnonce > 0) m.porteAnnonce -= dt;
  if (j.sol && j.sol.arrivee && j.x + LARGEUR >= m.porte.x + 10 && m.porte.fermee) {
    // Château : rideau baissé tant que le drone vole.
    j.x = m.porte.x + 10 - LARGEUR - 0.5;
    j.vx = Math.min(0, j.vx);
    if (!(m.porteAnnonce > 0)) {
      m.porteAnnonce = 3;
      annoncer(m, 'porteFermee');
    }
  } else if (j.sol && j.sol.arrivee && j.x + LARGEUR >= m.porte.x + 10) {
    m.etat = 'livre';
    const restant = Math.max(0, Math.floor(m.reste));
    m.bonusTemps = restant * POINTS.seconde;
    // Étoiles : livré, les 3 colis dorés, aucune vie perdue dans le niveau.
    const tous = (m.speciaux || []).length > 0 && m.speciauxPris >= m.speciaux.length;
    m.etoilesNiveau = 1 + (tous ? 1 : 0) + (m.viesPerduesNiveau ? 0 : 1);
    m.score += POINTS.livraison + m.bonusTemps + (m.etoilesNiveau - 1) * POINTS.etoile;
    evenements.push({ type: 'livre' });
  }
}

/** Avancée dans le niveau, de 0 à 1. */
export function avancee(m) {
  const debut = m.depart.x;
  return borner((m.joueur.x - debut) / Math.max(1, m.porte.x - debut), 0, 1);
}

/** Éléments dont l'étendue [x, x + w] croise la fenêtre [x1, x2]. */
export function visibles(liste, x1, x2) {
  const r = [];
  for (let i = 0; i < liste.length; i += 1) {
    const o = liste[i];
    const w = o.w || TAILLES.colis;
    if (o.x + w >= x1 && o.x <= x2) r.push(o);
  }
  return r;
}

// ---- Cadrage de la vue ----
// Au moins 180 unités de large (le prochain toit est vu avant le saut) et 290 de haut
// (un saut entier au-dessus du livreur, le toit plus bas en dessous) : l'échelle est la plus
// grande qui garde ces deux minimums, l'action remplit un téléphone en portrait.
export const LARGEUR_VUE_MIN = 180;
export const HAUTEUR_VUE_CIBLE = 290;
export const REGARD = 0.25; // centre du livreur à 25 % de la largeur, la course devant lui
export const BAS_VUE = MONTEE_MAX + 20; // vu sous le toit du livreur : la marche plus basse

/** Échelle (points par unité) et taille du monde visible pour une zone de jeu l × h points. */
export function cadrageVue(l, h) {
  if (!l || !h) return null;
  const s = Math.min(l / LARGEUR_VUE_MIN, h / HAUTEUR_VUE_CIBLE);
  return { s, visW: l / s, visH: h / s };
}

/**
 * Position visée par la caméra (coin bas gauche du monde visible, hors SOL_ECRAN).
 * `regard` de -1 (course à gauche) à 1 (course à droite) : la vue s'ouvre devant le livreur.
 * `base` : hauteur du dernier sol foulé ; la caméra monte et descend avec les étages,
 * et garde toujours le livreur entier à l'écran (saut, ressort, vol).
 */
export function cibleCamera(m, vue, regard = 1, base = 0) {
  const j = m.joueur;
  const frac = 0.5 - (0.5 - REGARD) * borner(regard, -1, 1);
  const xMax = m.longueur - vue.visW;
  const xMin = m.plateformes && m.plateformes.length ? m.plateformes[0].x : -240;
  const x = Math.max(xMin, Math.min(xMax, j.x + LARGEUR / 2 - vue.visW * frac));
  let y = base + SOL_ECRAN - BAS_VUE;
  y = Math.max(y, j.y + HAUTEUR + 20 - (vue.visH - SOL_ECRAN));
  y = Math.min(y, j.y + SOL_ECRAN - 10);
  return { x, y: Math.max(0, y) };
}

/** Immeubles du fond (décor, défilement plus lent). */
export function genererFond(niveau, longueur) {
  const rng = alea(niveau * 104729 + 7);
  const fond = [];
  let x = -400;
  while (x < longueur * 0.6 + 800) {
    const w = 50 + rng() * 70;
    fond.push({ id: fond.length, x, w, h: 90 + rng() * 150 });
    x += w + 4 + rng() * 20;
  }
  return fond;
}

/**
 * Éléments de fond propres au monde du niveau (grues, bateaux, enseignes,
 * sapins...), au loin : positions calculées une fois par niveau, reproductibles.
 */
export function genererElementsMonde(niveau, longueur) {
  const { monde } = decorNiveau(niveau);
  const types = mondeParId(monde).elements;
  if (!types.length) return [];
  const rng = alea(niveau * 7349 + 3);
  const liste = [];
  let x = -200 + rng() * 120;
  while (x < longueur * 0.2 + 900) {
    liste.push({ id: liste.length, type: types[Math.floor(rng() * types.length)], x: Math.round(x), w: 60, h: 40 + Math.round(rng() * 50), v: rng() });
    x += 170 + rng() * 160;
  }
  return liste;
}

// ---- Sauvegarde de la partie (une par compte client sur le téléphone) ----
const VERSION = 1;
const PHASES = ['accueil', 'jeu', 'pause', 'livre', 'perdu'];
// Un niveau rapporte moins de 40 000 points, même tout doublé (test « plafond »).
export const SCORE_MAX_PAR_NIVEAU = 40000;

/** Report d'un niveau à l'autre : score, vies, colis, grand livreur. */
export function reportPropre(brut = {}, niveau = 1) {
  const plafond = SCORE_MAX_PAR_NIVEAU * Math.max(1, niveau);
  return {
    score: Math.min(plafond, entierJeu(brut?.score)),
    vies: brut?.vies == null ? VIES : Math.max(1, Math.min(VIES, entierJeu(brut.vies, 1))),
    pieces: entierJeu(brut?.pieces),
    grand: !!brut?.grand,
  };
}

/** Partie neuve, records gardés. `debut` : report au départ du niveau en cours. */
export function partieNeuve(records = {}) {
  return {
    v: VERSION,
    phase: 'accueil',
    niveau: 1,
    graine: 1,
    debut: {score: 0, vies: VIES, pieces: 0, grand: false},
    score: 0,
    meilleurScore: entierJeu(records?.meilleurScore),
    meilleurNiveau: Math.max(1, entierJeu(records?.meilleurNiveau, 1)),
  };
}

/**
 * Sauvegarde relue : valeurs bornées, jamais de plantage. Une partie en cours
 * (ou un colis livré) revient en pause, au départ du niveau à jouer ; une
 * partie perdue revient à l'accueil.
 */
export function nettoyerSauvegarde(brut) {
  try {
    if (!brut || typeof brut !== 'object' || Array.isArray(brut)) return partieNeuve();
    const base = partieNeuve(brut);
    let phase = PHASES.includes(brut.phase) ? brut.phase : 'accueil';
    if (phase === 'jeu' || phase === 'livre') phase = 'pause';
    if (phase === 'perdu') phase = 'accueil';
    if (phase === 'accueil') return base;
    const niveau = Math.max(1, entierJeu(brut.niveau, 1));
    const debut = reportPropre(brut.debut, niveau);
    return {
      ...base,
      phase,
      niveau,
      graine: entierJeu(brut.graine, 1),
      debut,
      score: debut.score,
      meilleurScore: Math.max(base.meilleurScore, debut.score),
      meilleurNiveau: Math.max(base.meilleurNiveau, niveau),
    };
  } catch (e) {
    return partieNeuve();
  }
}

/** Une partie par compte client sur le téléphone : USER_JEU_TOITS_V1_<idUser|local>. */
export function cleSauvegarde(idUser) {
  return cleSauvegardeJeu(JEU_TOITS, idUser);
}

export async function chargerPartie(cle) {
  try {
    const texte = await AsyncStorage.getItem(cle);
    if (!texte) return partieNeuve();
    let brut = null;
    try {
      brut = JSON.parse(texte);
    } catch (e) {
      brut = null;
    }
    const propre = nettoyerSauvegarde(brut);
    if (!brut || typeof brut !== 'object') enregistrerPartie(cle, propre);
    return propre;
  } catch (e) {
    return partieNeuve();
  }
}

export async function enregistrerPartie(cle, etat) {
  try {
    await AsyncStorage.setItem(cle, JSON.stringify(etat));
  } catch (e) {
    // Mémoire pleine ou indisponible : la partie continue, nouvel essai à la pause suivante.
  }
}
