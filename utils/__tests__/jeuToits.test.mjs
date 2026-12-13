// node --experimental-detect-module --test utils/__tests__/jeuToits.test.mjs
// Mini-jeu « Tournée des toits » (utils/jeux/toits.js, logique pure) : mêmes tests que
// l'app client (AppUser/__tests__/jeuToits.test.js), sauvegarde comprise.
//
// utils/jeux/toits.js importe AsyncStorage et ./commun (React) : sous node, sans
// node_modules, ces deux modules sont remplacés par des doublures (hook de chargement).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

const DOUBLURES = {
  '@react-native-async-storage/async-storage':
    'const m = new Map(); export default { getItem: async (k) => (m.has(k) ? m.get(k) : null), setItem: async (k, v) => { m.set(k, v); } };',
  './commun':
    "export function cleSauvegardeJeu(jeu, idUser) { const s = idUser != null && idUser !== '' ? String(idUser) : 'local'; return 'USER_JEU_' + String(jeu).toUpperCase() + '_V1_' + s; }\n"
    + 'export function entierJeu(x, min = 0) { const n = Math.floor(Number(x)); return Number.isFinite(n) && n >= min ? n : min; }',
};
const HOOKS = `
const D = ${JSON.stringify(DOUBLURES)};
export async function resolve(spec, ctx, next) {
  if (Object.prototype.hasOwnProperty.call(D, spec)) return { url: 'data:text/javascript,' + encodeURIComponent(D[spec]), shortCircuit: true };
  return next(spec, ctx);
}`;
register('data:text/javascript,' + encodeURIComponent(HOOKS));

const {
  SAUT_MESURE, ECART_MAX, MONTEE_MAX, LARGEUR, VIES, PALIER_PIECES, DISTANCE_SURE, BORD_SUR,
  DEGAGEMENT_ATTERRISSAGE, genererNiveau, creerMonde, pas, etatsEntree, etatsSortie, hautDe,
  peutSauter, simulerSaut, MARGE_SAUT, pointDeReprise, reapparaitre, zoneGeneur, reglagesNiveau,
  BONUS_CAISSE, BONUS_CHRONO, DUREES, POINTS, SCORE_MAX_PAR_NIVEAU,
  partieNeuve, nettoyerSauvegarde, cleSauvegarde, JEU_TOITS,
  RESSORT, MARCHE_ETAGE, peutMonter, decorNiveau, mondeParId, MONDES, NIVEAUX_PAR_MONDE,
  genererElementsMonde, peutGrimper, physiqueJoueur, nouveauJoueur, demanderSaut, NAGE, VITESSE,
  TERRAINS, terrainNiveau, HAUTEUR,
  peutPlonger, PLONGEE, OXYGENE, majOxygene, GLACE, TORNADE, TAILLES_POISSONS,
  chapitreNiveau, mecaniquesNiveau, geneursNiveau, CHAPITRES, SIGNATURES, DECOUVERTE,
  peutRebondir, peutRedescendre, HAUT_COLIS_BACHE, TAILLES, ventSouffle, BAS_BOSS,
  plancherGeneurs, cibleGeneurs, PLANCHER_CAISSES, PLANCHER_BOITES,
} = await import('../jeux/toits.js');


const ECART = ECART_MAX;

const NIVEAUX = Array.from({ length: 15 }, (_, i) => i + 1);
const GRAINES = [1, 7, 42, 999, 31337, 123456];

function chaqueNiveau(fn) {
  NIVEAUX.forEach((n) => GRAINES.forEach((g) => fn(genererNiveau(n, g * 97 + n), n, g)));
}

test('saut mesuré avec la physique du jeu, bornes avec marge', () => {
  assert.ok(SAUT_MESURE.portee > 100 && SAUT_MESURE.portee < 200, `portée ${SAUT_MESURE.portee}`);
  assert.ok(SAUT_MESURE.hauteur > 100 && SAUT_MESURE.hauteur < 200, `hauteur ${SAUT_MESURE.hauteur}`);
  assert.ok(ECART_MAX <= SAUT_MESURE.portee * 0.75);
  assert.ok(MONTEE_MAX <= SAUT_MESURE.hauteur * 0.65);
});

test('chaque saut obligatoire est sous les bornes et faisable, même déclenché tôt', () => {
  chaqueNiveau((niv, n, g) => {
    const P = niv.plateformes;
    for (let i = 0; i + 1 < P.length; i += 1) {
      if (P[i + 1].gouttiere) {
        assert.ok(peutGrimper(P[i], P[i + 1]), `niveau ${n} graine ${g} plateforme ${i} : gouttière impossible`);
        continue;
      }
      if (P[i + 1].plongee) {
        assert.ok(peutPlonger(P[i], P[i + 1]).ok, `niveau ${n} graine ${g} plateforme ${i} : plongée impossible`);
        continue;
      }
      etatsSortie(P[i]).forEach((a) => etatsEntree(P[i + 1]).forEach((b) => {
        const ecart = b.x - (a.x + a.w);
        const dy = b.y - hautDe(a);
        const ctx = `niveau ${n} graine ${g} plateforme ${i}`;
        assert.ok(ecart <= ECART_MAX + 0.5, `${ctx} : trou ${ecart}`);
        assert.ok(Math.abs(dy) <= MONTEE_MAX + 0.5, `${ctx} : marche ${dy}`);
        assert.ok(peutSauter(a, b), `${ctx} : saut impossible`);
        assert.ok(simulerSaut(a, b, MARGE_SAUT, null, niv.boites), `${ctx} : saut gêné par une boîte`);
      }));
    }
  });
});

test('entre deux colonnes fixes, on peut toujours revenir en arrière', () => {
  const fixe = (p) => !p.flottante && !p.mobile;
  chaqueNiveau((niv, n, g) => {
    const P = niv.plateformes;
    for (let i = 0; i + 1 < P.length; i += 1) {
      const a = P[i];
      const b = P[i + 1];
      if (!fixe(a) || !fixe(b) || b.plongee) continue; // plongée : on revient à la nage
      const mir = (p) => ({ ...p, x: -(p.x + p.w) });
      assert.ok(peutSauter(mir(b), mir(a)), `niveau ${n} graine ${g} : retour impossible ${i + 1} vers ${i}`);
    }
  });
});

test('aucun gêneur à l\'atterrissage ni sur le départ, difficulté progressive', () => {
  chaqueNiveau((niv, n, g) => {
    niv.geneurs.forEach((e) => {
      const p = niv.plateformes.find((q) => !q.flottante && e.y >= q.y - 0.5 && e.x >= q.x && e.x <= q.x + q.w);
      assert.ok(p, `niveau ${n} graine ${g} : gêneur hors toit`);
      assert.ok(p.id !== 0 && !p.fragile && !p.arrivee, `niveau ${n} graine ${g} : gêneur mal placé`);
      const [debut] = zoneGeneur(e);
      assert.ok(debut >= p.x + DEGAGEMENT_ATTERRISSAGE - 0.5, `niveau ${n} graine ${g} : gêneur à l'atterrissage`);
    });
  });
  const r1 = reglagesNiveau(1);
  const r10 = reglagesNiveau(10);
  assert.ok(r1.ratioMax < r10.ratioMax && r1.longueur < r10.longueur && r1.probGeneur < r10.probGeneur);
  assert.deepEqual(r1.types, ['chien']);
});

test('point de reprise sûr pour toute position de chute', () => {
  NIVEAUX.forEach((n) => GRAINES.slice(0, 3).forEach((g) => {
    const m = creerMonde(n, {}, g * 97 + n);
    const solides = m.plateformes.filter((p) => !p.flottante && !p.mobile && !p.fragile && p.type !== 'benne' && p.type !== 'bassin');
    for (let x = 0; x < m.longueur; x += 60) {
      m.dernierSol = solides.filter((p) => p.x <= x).pop() || solides[0];
      const { p, x: rx } = pointDeReprise(m, x);
      const ctx = `niveau ${n} graine ${g} x ${x}`;
      assert.ok(!p.flottante && !p.mobile && !p.fragile && p.type !== 'bassin', `${ctx} : sol non sûr`);
      if (p.id !== 0) {
        assert.ok(rx >= p.x + BORD_SUR - 0.5 && rx + LARGEUR <= p.x + p.w - BORD_SUR + 0.5, `${ctx} : trop près du bord`);
      }
      assert.ok(rx <= x, `${ctx} : reprise en avant`);
      m.geneurs.forEach((e) => {
        const [a, b] = zoneGeneur(e);
        assert.ok(rx + LARGEUR <= a - DISTANCE_SURE + 0.5 || rx >= b + DISTANCE_SURE - 0.5, `${ctx} : gêneur trop près`);
      });
    }
  }));
});

test('après une chute : immobile sans geste, aucune vie perdue en chaîne, puis invincible', () => {
  NIVEAUX.slice(0, 8).forEach((n) => {
    const m = creerMonde(n, {}, 5000 + n);
    // Chute forcée en plein niveau.
    m.joueur.x = m.longueur * 0.5;
    m.joueur.y = -200;
    const cmd = { droite: true, gauche: false, sautTenu: false, sautAppui: false, bas: false, geste: false };
    const ev = pas(m, 1 / 60, cmd);
    assert.ok(ev.some((e) => e.type === 'chute'));
    assert.equal(m.vies, VIES - 1);
    const x0 = m.joueur.x;
    // Droite encore tenue mais aucun geste neuf : le livreur ne bouge pas.
    for (let k = 0; k < 60 * 6; k += 1) pas(m, 1 / 60, cmd);
    assert.equal(m.vies, VIES - 1, `niveau ${n} : vie perdue pendant l'attente`);
    assert.ok(Math.abs(m.joueur.x - x0) < 0.01, `niveau ${n} : le livreur a bougé seul`);
    assert.ok(m.attente);
    // Un geste le relance, invincible environ 2 s.
    pas(m, 1 / 60, { ...cmd, geste: true });
    assert.ok(!m.attente && m.invul > 1.5);
  });
});

test('coup reçu en grand livreur : il perd sa taille, pas une vie', () => {
  const m = creerMonde(3, {}, 77);
  m.grand = true;
  const e = { type: 'chien', x: m.joueur.x, y: m.joueur.y, x1: m.joueur.x, x2: m.joueur.x, vx: 0, w: 26, h: 20, dir: -1, actif: true, ecarte: 0, temps: 0, id: 99 };
  m.geneurs.push(e);
  const ev = pas(m, 1 / 60, { droite: false, gauche: false, geste: false });
  assert.ok(ev.some((x) => x.type === 'encaisse'));
  assert.equal(m.vies, VIES);
  assert.equal(m.grand, false);
  assert.ok(m.invul > 1.5);
});

test('reprise : jamais sur un chien, même mort juste à côté', () => {
  const m = creerMonde(6, {}, 4242);
  const avecChien = m.geneurs.find((e) => e.type !== 'pigeon');
  if (!avecChien) return;
  const p = m.plateformes.find((q) => !q.flottante && avecChien.x >= q.x && avecChien.x <= q.x + q.w);
  m.dernierSol = p;
  reapparaitre(m, avecChien.x + 5);
  const [a, b] = zoneGeneur(avecChien);
  assert.ok(m.joueur.x + LARGEUR <= a - DISTANCE_SURE + 0.5 || m.joueur.x >= b + DISTANCE_SURE - 0.5);
});

test('tous les 10 colis : une vie s\'il en manque, sinon un aimant', () => {
  const m = creerMonde(1, { vies: 2 }, 1);
  const colis = Array.from({ length: PALIER_PIECES }, (_, k) => ({ id: 1000 + k, x: m.joueur.x, y: m.joueur.y + 4, pris: false }));
  m.colis.push(...colis);
  pas(m, 1 / 60, {});
  assert.equal(m.pieces, PALIER_PIECES);
  assert.equal(m.vies, 3);
  assert.equal(m.annonce.cle, 'bonusVie');
  m.colis.push(...colis.map((c) => ({ ...c, id: c.id + 100, pris: false })));
  pas(m, 1 / 60, {});
  assert.ok(m.aimant > 0);
  assert.equal(m.annonce.cle, 'bonusAimant');
});

test('caisse bonus frappée par-dessous : amélioration donnée et annoncée', () => {
  const m = creerMonde(1, {}, 3);
  const caisse = m.boites.find((b) => b.bonus);
  assert.ok(caisse, 'caisse bonus sur le départ');
  m.joueur.x = caisse.x;
  m.joueur.y = caisse.y - 32;
  m.joueur.vy = 300;
  m.joueur.sol = null;
  const ev = [];
  for (let k = 0; k < 10 && !caisse.frappee; k += 1) ev.push(...pas(m, 1 / 60, {}));
  assert.ok(caisse.frappee);
  assert.ok(ev.some((e) => e.type === 'bonus'));
  assert.ok(m.annonce && /^bonus[A-Z]/.test(m.annonce.cle));
});

test('score d\'un niveau loin du plafond serveur (2 000 000)', () => {
  const m = creerMonde(15, {}, 9);
  // Points doublés partout (bonus « double ») et chrono rallongé par toutes les caisses : borne haute.
  const max = 2 * (m.colis.length * 10 + m.boites.length * 50 + m.geneurs.length * 150)
    + m.boites.length * 100 + 500 + (m.limite + m.boites.length * BONUS_CHRONO) * 20;
  assert.ok(max < 40000, `max ${max}`);
});

test('chrono de plus en plus serré, jamais intenable, plafond au niveau 40', () => {
  const r10 = reglagesNiveau(10);
  const r16 = reglagesNiveau(16);
  const r20 = reglagesNiveau(20);
  const r30 = reglagesNiveau(30);
  const parUnite = (r) => r.limite / r.longueur;
  assert.ok(parUnite(r20) < parUnite(r16) && parUnite(r16) < parUnite(r10), 'chrono de plus en plus serré');
  // Seconde pente de 20 à 40 : chrono, gêneurs et drone continuent de se durcir.
  const r40 = reglagesNiveau(40);
  assert.ok(parUnite(r40) < parUnite(r30) && parUnite(r30) < parUnite(r20), 'chrono serré jusqu\'au niveau 40');
  assert.ok(r40.probGeneur > r20.probGeneur && r40.vitesseGeneurs > r20.vitesseGeneurs && r40.pvBoss > r20.pvBoss);
  assert.ok(r20.probGeneur > r16.probGeneur && r16.probGeneur > r10.probGeneur);
  assert.ok(r20.vitesseGeneurs > r16.vitesseGeneurs && r16.vitesseGeneurs > r10.vitesseGeneurs);
  assert.ok(r20.probMobile > r10.probMobile && r20.probFragile > r10.probFragile);
  // Chrono jamais intenable : au moins 1,75 fois le temps de course sans faute.
  [1, 5, 10, 16, 20, 40].forEach((n) => {
    const r = reglagesNiveau(n);
    assert.ok(r.limite >= (r.longueur / 165) * 1.75, `niveau ${n} : chrono ${r.limite}`);
  });
  // Plafond : plus rien ne bouge après le niveau 40, gêneurs bornés.
  assert.deepEqual(reglagesNiveau(41), { ...r40, n: 41 });
  assert.deepEqual(reglagesNiveau(60), { ...r40, n: 60 });
  assert.ok(r40.probGeneur <= 0.95 + 1e-9 && r40.vitesseGeneurs <= 1.7 + 1e-9 && r40.ratioMax <= 0.72);
});

test('niveaux 16 à 24 : toujours faisables, gêneurs hors atterrissage', () => {
  [16, 19, 22, 24].forEach((n) => [3, 77, 2026].forEach((g) => {
    const niv = genererNiveau(n, g * 97 + n);
    const P = niv.plateformes;
    for (let i = 0; i + 1 < P.length; i += 1) {
      if (P[i + 1].gouttiere) {
        assert.ok(peutGrimper(P[i], P[i + 1]), `niveau ${n} graine ${g} plateforme ${i} : gouttière impossible`);
        continue;
      }
      if (P[i + 1].plongee) {
        assert.ok(peutPlonger(P[i], P[i + 1]).ok, `niveau ${n} graine ${g} plateforme ${i} : plongée impossible`);
        continue;
      }
      etatsSortie(P[i]).forEach((a) => etatsEntree(P[i + 1]).forEach((b) => {
        const ctx = `niveau ${n} graine ${g} plateforme ${i}`;
        assert.ok(b.x - (a.x + a.w) <= ECART + 0.5, `${ctx} : trou`);
        assert.ok(Math.abs(b.y - hautDe(a)) <= MONTEE_MAX + 0.5, `${ctx} : marche`);
        assert.ok(peutSauter(a, b), `${ctx} : saut impossible`);
      }));
    }
    niv.geneurs.forEach((e) => {
      const p = P.find((q) => !q.flottante && e.y >= q.y - 0.5 && e.x >= q.x && e.x <= q.x + q.w);
      assert.ok(p && p.id !== 0 && !p.fragile && !p.arrivee, `niveau ${n} graine ${g} : gêneur mal placé`);
      assert.ok(zoneGeneur(e)[0] >= p.x + DEGAGEMENT_ATTERRISSAGE - 0.5);
    });
  }));
});

function frapperCaisse(m, caisse) {
  m.joueur = { ...m.joueur, x: caisse.x, y: caisse.y - 32, vy: 300, sol: null };
  for (let k = 0; k < 10 && !caisse.frappee; k += 1) pas(m, 1 / 60, {});
  assert.ok(caisse.frappee);
}

test('nouveaux bonus : drone, chrono et points doublés', () => {
  assert.deepEqual(BONUS_CAISSE, ['taille', 'vol', 'etoile', 'chrono', 'double']);
  // Drone (ancien parapluie) : le livreur vole et l'annonce montre un drone.
  let m = creerMonde(1, {}, 3);
  let caisse = m.boites.find((b) => b.bonus);
  caisse.bonus = 'vol';
  frapperCaisse(m, caisse);
  assert.ok(m.vol > 0 && m.joueur.vol);
  assert.equal(m.annonce.icone, 'quadcopter');
  assert.equal(m.annonce.cle, 'bonusVol');
  // Chrono : +10 s.
  m = creerMonde(1, {}, 3);
  caisse = m.boites.find((b) => b.bonus);
  caisse.bonus = 'chrono';
  const avant = m.reste;
  frapperCaisse(m, caisse);
  assert.ok(m.reste > avant + BONUS_CHRONO - 1, `chrono ${avant} puis ${m.reste}`);
  assert.equal(m.annonce.cle, 'bonusChrono');
  // Points doublés : un colis vaut 20 pendant DUREES.double secondes.
  m = creerMonde(1, {}, 3);
  caisse = m.boites.find((b) => b.bonus);
  caisse.bonus = 'double';
  frapperCaisse(m, caisse);
  assert.ok(m.double > DUREES.double - 1);
  assert.equal(m.annonce.cle, 'bonusDouble');
  const s0 = m.score;
  m.colis.push({ id: 5000, x: m.joueur.x, y: m.joueur.y + 4, pris: false });
  pas(m, 1 / 60, {});
  assert.equal(m.score - s0, POINTS.colis * 2);
  // Le bonus s'éteint seul.
  for (let k = 0; k < 60 * (DUREES.double + 1) && m.etat === 'jeu'; k += 1) pas(m, 1 / 60, {});
  assert.equal(m.double, 0);
  // Pendant l'attente après une chute, les points doublés ne s'écoulent pas.
  m = creerMonde(1, {}, 3);
  caisse = m.boites.find((b) => b.bonus);
  caisse.bonus = 'double';
  frapperCaisse(m, caisse);
  reapparaitre(m, m.joueur.x);
  assert.ok(m.attente);
  const restant = m.double;
  for (let k = 0; k < 60 * 4; k += 1) pas(m, 1 / 60, {});
  assert.equal(m.double, restant);
});

test('caisses bonus : les 5 bonus tournent au fil des niveaux', () => {
  const vus = new Set();
  for (let n = 1; n <= 24; n += 1) creerMonde(n, {}, 11 * n).boites.filter((b) => b.bonus).forEach((b) => vus.add(b.bonus));
  assert.equal(vus.size, BONUS_CAISSE.length);
});

test('sauvegarde : partie en cours relue en pause au départ du niveau, bornée', () => {
  const neuve = partieNeuve({meilleurScore: 1200, meilleurNiveau: 4});
  assert.equal(neuve.phase, 'accueil');
  assert.equal(neuve.meilleurScore, 1200);
  assert.equal(neuve.meilleurNiveau, 4);
  const relue = nettoyerSauvegarde({
    phase: 'jeu', niveau: 3, graine: 42, score: 999999999,
    debut: {score: 999999999, vies: 9, pieces: 12, grand: true}, meilleurScore: 10, meilleurNiveau: 1,
  });
  assert.equal(relue.phase, 'pause');
  assert.equal(relue.niveau, 3);
  assert.equal(relue.graine, 42);
  assert.equal(relue.debut.score, SCORE_MAX_PAR_NIVEAU * 3);
  assert.equal(relue.score, relue.debut.score);
  assert.equal(relue.debut.vies, VIES);
  assert.equal(relue.debut.pieces, 12);
  assert.equal(relue.debut.grand, true);
  assert.equal(relue.meilleurNiveau, 3);
  assert.equal(nettoyerSauvegarde({phase: 'livre', niveau: 2, debut: {vies: 1}}).phase, 'pause');
  assert.equal(nettoyerSauvegarde({phase: 'livre', niveau: 2, debut: {vies: 1}}).debut.vies, 1);
  assert.equal(nettoyerSauvegarde({phase: 'perdu', niveau: 5, meilleurScore: 30}).phase, 'accueil');
  assert.equal(nettoyerSauvegarde({phase: 'perdu', niveau: 5, meilleurScore: 30}).meilleurScore, 30);
  assert.equal(nettoyerSauvegarde('abîmée').phase, 'accueil');
  assert.equal(nettoyerSauvegarde(null).niveau, 1);
});

test('clé de sauvegarde par compte livreur', () => {
  assert.equal(JEU_TOITS, 'toits');
  // Format exact : utils/jeux/commun.js (cleSauvegardeJeu), simulé ici.
  assert.ok(cleSauvegarde(12).includes('TOITS') && cleSauvegarde(12).endsWith('12'));
  assert.notEqual(cleSauvegarde(12), cleSauvegarde(13));
  assert.notEqual(cleSauvegarde(12), cleSauvegarde(null));
});

test('un niveau reste sous le plafond par niveau de la sauvegarde', () => {
  [1, 8, 15, 30].forEach((n) => {
    const m = creerMonde(n, {}, 9);
    const max = 2 * (m.colis.length * 10 + m.boites.length * 50 + m.geneurs.length * 150)
      + m.boites.length * 100 + POINTS.livraison + (m.limite + m.boites.length * BONUS_CHRONO) * POINTS.seconde;
    assert.ok(max < SCORE_MAX_PAR_NIVEAU, `niveau ${n} : max ${max}`);
  });
});

// ---- Difficulté plus rapide, étages, ressorts, mondes (demande du 13/11) ----

test('la difficulté monte dès le niveau 1, chaque niveau plus dur que le précédent', () => {
  // Niveau 1 plus dur que l'ancien (trous 0,42, gêneurs 0,28, 1 600 de long, 44 s).
  const r1 = reglagesNiveau(1);
  assert.ok(r1.ratioMax > 0.42 && r1.probGeneur > 0.28 && r1.longueur > 1600 && r1.limite / r1.longueur < 44 / 1600);
  assert.ok(r1.probMobile > 0 && r1.probFragile > 0 && r1.diff > 0.3);
  assert.deepEqual(r1.types, ['chien']);
  // Montée régulière, sans palier, jusqu'au niveau 20.
  for (let n = 1; n < 20; n += 1) {
    const a = reglagesNiveau(n);
    const b = reglagesNiveau(n + 1);
    const ctx = `niveau ${n} puis ${n + 1}`;
    assert.ok(b.vitesseGeneurs > a.vitesseGeneurs, `${ctx} : vitesse des gêneurs`);
    assert.ok(b.probGeneur > a.probGeneur, `${ctx} : gêneurs`);
    assert.ok(b.ratioMax > a.ratioMax, `${ctx} : trous`);
    assert.ok(b.probMobile > a.probMobile && b.probFragile > a.probFragile, `${ctx} : nacelles et toits fragiles`);
    assert.ok(b.limite / b.longueur < a.limite / a.longueur, `${ctx} : chrono`);
    if (n < 8) {
      assert.ok(b.diff > a.diff && b.ratioMin > a.ratioMin && b.largeurMax < a.largeurMax, `${ctx} : difficulté`);
      assert.ok(b.longueur > a.longueur, `${ctx} : longueur`);
    }
  }
  // Mesuré sur les niveaux générés : trous plus larges et plus de gêneurs.
  const mesure = (n) => {
    let trous = 0;
    let nbTrous = 0;
    let geneurs = 0;
    // 12 graines : la moyenne reste stable quand l'ordre des passages est tiré au hasard.
    GRAINES.concat([2, 3, 5, 8, 13, 21]).forEach((g) => {
      const niv = genererNiveau(n, g * 97 + n);
      const P = niv.plateformes;
      for (let i = 0; i + 1 < P.length; i += 1) {
        const ecart = P[i + 1].x - (P[i].x + P[i].w);
        if (P[i].mobile || P[i + 1].mobile || P[i + 1].plongee || ecart < 1) continue; // bassin profond : on nage, ce n'est pas un trou
        trous += ecart;
        nbTrous += 1;
      }
      // Densité sur les toits : la largeur des bassins profonds (on y nage) ne compte pas.
      geneurs += niv.geneurs.length / (niv.longueur - niv.plongees.reduce((t, pl) => t + pl.w, 0));
    });
    return { trou: trous / nbTrous, geneurs };
  };
  const m1 = mesure(1);
  const m4 = mesure(4);
  const m8 = mesure(8);
  const m12 = mesure(12);
  assert.ok(m1.trou < m4.trou && m4.trou < m8.trou && m8.trou < m12.trou + 4, `trous ${m1.trou} ${m4.trou} ${m8.trou} ${m12.trou}`);
  // Gêneurs : plus nombreux au 3e niveau d'un monde qu'au 1er (le château, 4e niveau, a son drone),
  // et le 3e niveau du monde 3 plus garni que celui du monde 1.
  const g = [1, 3, 5, 7, 9, 11].reduce((o, n) => ({ ...o, [n]: mesure(n).geneurs }), {});
  [[1, 3], [5, 7], [9, 11]].forEach(([a, c]) => assert.ok(g[a] < g[c], `gêneurs ${a} / ${c} : ${g[a]} ${g[c]}`));
  assert.ok(g[11] > g[3], `gêneurs 3 / 11 : ${g[3]} ${g[11]}`);
  // Une mécanique par monde : toits fragiles dès le monde 2 (niveaux 5+), nacelles dès le monde 3 (niveaux 9+), jamais avant.
  GRAINES.slice(0, 3).forEach((gr) => {
    assert.ok(genererNiveau(9, gr).plateformes.some((p) => p.mobile && !p.mobile.ascenseur), `graine ${gr} : pas de nacelle au niveau 9`);
    assert.ok(genererNiveau(5, gr).plateformes.some((p) => p.fragile), `graine ${gr} : pas de toit fragile au niveau 5`);
    for (let n = 1; n <= 8; n += 1) assert.ok(!genererNiveau(n, gr).plateformes.some((p) => p.mobile), `graine ${gr} : nacelle au niveau ${n}`);
    for (let n = 1; n <= 4; n += 1) assert.ok(!genererNiveau(n, gr).plateformes.some((p) => p.fragile), `graine ${gr} : toit fragile au niveau ${n}`);
  });
});

function verifierEtages(niv, ctx) {
  const toits = niv.plateformes.filter((p) => p.etage);
  assert.ok(toits.length >= 1, `${ctx} : aucune section à étages`);
  assert.equal(niv.ressorts.length, toits.length, `${ctx} : un ressort par section`);
  toits.forEach((toit) => {
    const pile = niv.etages.filter((e) => e.x >= toit.x && e.x + e.w <= toit.x + toit.w).sort((a, b) => a.etage - b.etage);
    assert.ok(pile.length >= 2 && pile.length <= 3, `${ctx} : ${pile.length} étages`);
    // Passerelles loin des bords du toit : le chemin du bas et les sauts de la chaîne restent libres.
    pile.forEach((e) => {
      assert.ok(e.flottante, `${ctx} : passerelle pleine`);
      assert.ok(e.x >= toit.x + DEGAGEMENT_ATTERRISSAGE && e.x + e.w <= toit.x + toit.w - 110, `${ctx} : passerelle trop près du bord`);
    });
    // On monte d'un étage à l'autre d'un simple saut.
    assert.ok(peutMonter(toit, pile[0]), `${ctx} : premier étage hors d'atteinte`);
    for (let k = 0; k + 1 < pile.length; k += 1) assert.ok(peutMonter(pile[k], pile[k + 1]), `${ctx} : étage ${k + 2} hors d'atteinte`);
    // Aucun gêneur sur un toit à étages, ressort loin des bords.
    niv.geneurs.forEach((e) => assert.ok(!(e.x >= toit.x && e.x <= toit.x + toit.w && e.y === toit.y), `${ctx} : gêneur sous les étages`));
    const r = niv.ressorts.find((x) => x.x >= toit.x && x.x <= toit.x + toit.w);
    assert.ok(r && r.y === toit.y && r.x >= toit.x + 200 && r.x + r.w <= toit.x + toit.w - 200, `${ctx} : ressort mal placé`);
  });
}

test('sections à étages dès le niveau 1 : passerelles empilées accessibles, ressort, colis en haut', () => {
  [1, 2, 3, 4].forEach((n) => GRAINES.forEach((g) => {
    const niv = genererNiveau(n, g * 97 + n);
    verifierEtages(niv, `niveau ${n} graine ${g}`);
    // Colis de récompense posés sur l'étage le plus haut.
    const haut = niv.etages.reduce((a, b) => (b.y > a.y ? b : a));
    assert.ok(niv.colis.some((c) => c.x >= haut.x - 30 && c.x <= haut.x + haut.w && c.y > haut.y), `niveau ${n} graine ${g} : pas de colis en haut`);
  }));
  assert.ok(Array.from({ length: 12 }, (_, i) => genererNiveau(5, i + 1)).some((niv) => niv.etages.some((e) => e.etage === 3)), 'jamais 3 étages');
  // Reproductible pour un même (niveau, graine).
  assert.deepEqual(genererNiveau(4, 321), genererNiveau(4, 321));
});

test('ressort : rebond bien plus haut qu\'un saut normal, retombée sans chute', () => {
  [1, 4, 9].forEach((n) => {
    const m = creerMonde(n, {}, 600 + n);
    const r = m.ressorts[0];
    const toit = m.plateformes.find((p) => p.etage && r.x >= p.x && r.x <= p.x + p.w);
    m.joueur.x = r.x - LARGEUR - 6;
    m.joueur.y = toit.y;
    m.joueur.sol = toit;
    m.dernierSol = toit;
    const cmd = { droite: true, gauche: false, sautTenu: false, sautAppui: false, bas: false, geste: true };
    let haut = 0;
    let rebond = false;
    for (let k = 0; k < 60 * 3; k += 1) {
      // Les passerelles peuvent descendre en escalier : on lâche la droite pour se poser.
      if (k === 90) cmd.droite = false;
      const ev = pas(m, 1 / 60, cmd);
      if (ev.some((e) => e.type === 'ressort')) rebond = true;
      assert.ok(!ev.some((e) => e.type === 'chute'), `niveau ${n} : chute après le ressort`);
      if (!rebond) continue;
      haut = Math.max(haut, m.joueur.y - toit.y);
    }
    assert.ok(rebond, `niveau ${n} : pas de rebond`);
    assert.ok(haut > SAUT_MESURE.hauteur * 1.4, `niveau ${n} : rebond de ${haut}`);
    assert.ok(haut > MARCHE_ETAGE * 3, `niveau ${n} : le rebond n'atteint pas le 3e étage`);
    assert.ok(m.joueur.sol, `niveau ${n} : toujours en l'air`);
    assert.equal(m.vies, VIES);
  });
  assert.ok((RESSORT * RESSORT) / (2 * 1900) > SAUT_MESURE.hauteur * 1.4);
});

test('niveaux 1 à 48 : toujours faisables (chaîne, étages, reprise hors ressort)', () => {
  for (let n = 1; n <= 48; n += 1) {
    [3, 77, 2026].forEach((g) => {
      const niv = genererNiveau(n, g * 131 + n);
      const P = niv.plateformes;
      const ctx0 = `niveau ${n} graine ${g}`;
      for (let i = 0; i + 1 < P.length; i += 1) {
        if (P[i + 1].gouttiere) {
          assert.ok(peutGrimper(P[i], P[i + 1]), `${ctx0} plateforme ${i} : gouttière impossible`);
          continue;
        }
        if (P[i + 1].plongee) {
          assert.ok(peutPlonger(P[i], P[i + 1]).ok, `${ctx0} plateforme ${i} : plongée impossible`);
          continue;
        }
        etatsSortie(P[i]).forEach((a) => etatsEntree(P[i + 1]).forEach((b) => {
          const ctx = `${ctx0} plateforme ${i}`;
          assert.ok(b.x - (a.x + a.w) <= ECART + 0.5, `${ctx} : trou`);
          assert.ok(Math.abs(b.y - hautDe(a)) <= MONTEE_MAX + 0.5, `${ctx} : marche`);
          assert.ok(peutSauter(a, b), `${ctx} : saut impossible`);
          assert.ok(simulerSaut(a, b, MARGE_SAUT, null, niv.boites), `${ctx} : saut gêné par une boîte`);
        }));
      }
      niv.geneurs.forEach((e) => {
        const p = P.find((q) => !q.flottante && e.y >= q.y - 0.5 && e.x >= q.x && e.x <= q.x + q.w);
        assert.ok(p && p.id !== 0 && !p.fragile && !p.arrivee && !p.etage, `${ctx0} : gêneur mal placé`);
        assert.ok(zoneGeneur(e)[0] >= p.x + DEGAGEMENT_ATTERRISSAGE - 0.5, `${ctx0} : gêneur à l'atterrissage`);
      });
      verifierEtages(niv, ctx0);
      if (g === 3) {
        const m = creerMonde(n, {}, g * 131 + n);
        for (let x = 0; x < m.longueur; x += 90) {
          const { x: rx } = pointDeReprise(m, x);
          m.ressorts.forEach((r) => assert.ok(rx + LARGEUR <= r.x - BORD_SUR + 0.5 || rx >= r.x + r.w + BORD_SUR - 0.5, `${ctx0} x ${x} : reprise sur un ressort`));
        }
      }
    });
  }
});

test('mondes : 4 niveaux par monde (le 4e au château), un monde et un terrain différents d\'un monde à l\'autre', () => {
  assert.ok(MONDES.length >= 9);
  const ids = MONDES.map((x) => x.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(NIVEAUX_PAR_MONDE, 4);
  assert.equal(CHAPITRES.length, 9);
  const vus = new Set();
  const nbNiveaux = NIVEAUX_PAR_MONDE * CHAPITRES.length;
  for (let n = 1; n <= 48; n += 1) {
    const d = decorNiveau(n);
    const c = chapitreNiveau(n);
    assert.equal(c.numero, Math.ceil(n / 4));
    assert.equal(c.niveauDansMonde, ((n - 1) % 4) + 1);
    assert.equal(c.chateau, n % 4 === 0, `niveau ${n} : château`);
    assert.equal(d.monde, c.def.monde);
    assert.equal(terrainNiveau(n).terrain.id, c.def.terrain, `niveau ${n} : terrain de son monde`);
    if (c.niveauDansMonde < 4) assert.equal(decorNiveau(n + 1).monde, d.monde, `niveaux ${n} et ${n + 1} : monde changé en cours de route`);
    else {
      assert.notEqual(decorNiveau(n + 1).monde, d.monde, `niveaux ${n} et ${n + 1} : même monde`);
      assert.notEqual(terrainNiveau(n + 1).terrain.id, terrainNiveau(n).terrain.id, `niveaux ${n} et ${n + 1} : même terrain`);
    }
    assert.ok(mondeParId(d.monde).motifs.includes(d.motif), `niveau ${n} : motif ${d.motif}`);
    if (n <= nbNiveaux) {
      vus.add(d.monde);
      if (n % 3 === 1) assert.equal(genererNiveau(n, 5).monde, d.monde);
    }
  }
  ids.forEach((id) => assert.ok(vus.has(id), `monde ${id} absent des ${nbNiveaux} premiers niveaux`));
  // Château : drone géant et porte fermée, aux niveaux 4, 8, 12… seulement.
  [3, 4, 8].forEach((n) => {
    const niv = genererNiveau(n, 5);
    assert.equal(!!niv.boss, n % 4 === 0, `niveau ${n} : drone`);
    assert.equal(!!niv.porte.fermee, n % 4 === 0, `niveau ${n} : porte`);
  });
  // Mécaniques et gêneurs débloqués monde après monde, tout au second tour.
  assert.deepEqual([...mecaniquesNiveau(1)], ['base']);
  assert.ok(mecaniquesNiveau(5).has('fragile') && !mecaniquesNiveau(5).has('mobile'));
  assert.ok(mecaniquesNiveau(9).has('mobile') && !mecaniquesNiveau(9).has('eau'));
  assert.equal(mecaniquesNiveau(nbNiveaux + 1).size, CHAPITRES.length);
  assert.deepEqual(geneursNiveau(1), ['chien']);
  assert.deepEqual(geneursNiveau(2), ['chien', 'pigeon']);
  assert.ok(!geneursNiveau(9).includes('rival') && geneursNiveau(10).includes('rival'));
  // Thèmes vraiment différents : ambiance, couleurs, éléments de fond.
  const signature = (id) => JSON.stringify([mondeParId(id).decor, mondeParId(id).couleurs, mondeParId(id).particules, mondeParId(id).elements]);
  assert.equal(new Set(ids.map(signature)).size, ids.length);
  // Le tour recommence après les 9 mondes ; id inconnu : la ville.
  assert.equal(decorNiveau(nbNiveaux + 1).monde, 'ville');
  assert.equal(mondeParId('inconnu').id, 'ville');
  // Chaque monde nouveau a son élément de jeu propre.
  assert.ok(mondeParId('desert').tornades && mondeParId('desert').tempetes);
  assert.ok(mondeParId('jungle').lianes && mondeParId('jungle').eauVerte);
  assert.ok(mondeParId('hiver').glace);
  // Éléments de fond propres au monde, reproductibles.
  const grues = genererElementsMonde(6, 4000);
  assert.ok(grues.length > 0 && grues.every((e) => e.type === 'grue'));
  assert.deepEqual(genererElementsMonde(6, 4000), grues);
  assert.deepEqual(genererElementsMonde(1, 4000), []);
  const desert = genererElementsMonde(22, 4000);
  assert.ok(desert.length > 0 && desert.every((e) => ['dune', 'cactus', 'palmier'].includes(e.type)));
});

test('ancienne sauvegarde relue sans plantage, niveau rejoué dans son monde', () => {
  const ancienne = { v: 1, phase: 'pause', niveau: 9, graine: 17, debut: { score: 1200, vies: 2, pieces: 3, grand: false }, meilleurScore: 1500, meilleurNiveau: 9 };
  const e = nettoyerSauvegarde(ancienne);
  assert.equal(e.phase, 'pause');
  assert.equal(e.niveau, 9);
  const m = creerMonde(e.niveau, e.debut, e.graine + e.niveau);
  assert.equal(m.monde, decorNiveau(9).monde);
  assert.ok(Array.isArray(m.ressorts) && Array.isArray(m.etages));
  pas(m, 1 / 60, {});
});

// ---- Terrains, ascenseurs, bassins, gouttières, bouches d'aération (demande du 14/11) ----

test('terrains et mécaniques : chaque monde montre la sienne, jamais deux niveaux pareils de suite', () => {
  const ids = TERRAINS.map((t) => t.id);
  assert.equal(new Set(ids).size, TERRAINS.length);
  CHAPITRES.forEach((c) => assert.ok(ids.includes(c.terrain), `terrain ${c.terrain} inconnu`));
  for (let k = 0; k < CHAPITRES.length; k += 1) assert.equal(genererNiveau(4 * k + 1, 5).terrain, CHAPITRES[k].terrain);
  // Même terrain dans un monde : c'est l'enchaînement des passages qui change d'un niveau à l'autre.
  // (graine du jeu : celle de la partie plus le numéro du niveau)
  const signature = (niv) => `${niv.terrain}|${niv.segments.join(',')}`;
  for (let n = 1; n < 40; n += 1) {
    assert.notEqual(signature(genererNiveau(n, 5 + n)), signature(genererNiveau(n + 1, 6 + n)), `niveaux ${n} et ${n + 1} : mêmes passages`);
  }
  // Chaque niveau d'un monde (hors ville) pose au moins un morceau de sa mécanique ;
  // au niveau 1 du monde, son morceau de découverte.
  for (let n = 5; n <= 36; n += 1) {
    const c = chapitreNiveau(n);
    const sig = SIGNATURES[c.def.nouveaute];
    GRAINES.forEach((g) => {
      const niv = genererNiveau(n, g * 97 + n);
      assert.ok(niv.segments.some((s) => sig.includes(s)), `niveau ${n} graine ${g} : rien de la mécanique ${c.def.nouveaute} (${niv.segments.join(' ')})`);
      if (c.niveauDansMonde === 1) assert.ok(niv.segments.includes(DECOUVERTE[c.def.nouveaute]), `niveau ${n} graine ${g} : pas de découverte ${DECOUVERTE[c.def.nouveaute]}`);
    });
  }
  // Au fil des 20 premiers niveaux (5 mondes) : les éléments de terrain apparaissent tous.
  const tous = new Set();
  for (let n = 1; n <= 20; n += 1) [5, 6].forEach((g) => genererNiveau(n, g).segments.forEach((s) => tous.add(s)));
  ['ascenseur', 'eau', 'gouttiere', 'bouche', 'etage'].forEach((s) => assert.ok(tous.has(s), `${s} jamais posé`));
  // Plusieurs hauteurs : toits plus hauts au fil des terrains.
  const haut = (n) => Math.max(...genererNiveau(n, 5).plateformes.map((p) => p.y));
  assert.ok(haut(6) > haut(1));
});

const ENV_BASSIN = () => {
  const a = { id: 1, x: 0, w: 200, y: 60, flottante: false };
  const b = { id: 2, x: 200, w: 220, y: 0, flottante: false, type: 'bassin', eau: 52 };
  const c = { id: 3, x: 420, w: 200, y: 60, flottante: false };
  return { a, b, c, env: { eaux: [{ x: b.x, w: b.w, y: b.y, eau: b.eau }], gouttieres: [] } };
};

function nager(j, P, env, cmd, duree, geste = 0) {
  let vmax = 0;
  let min = Infinity;
  let dernier = -1;
  for (let t = 0; t < duree; t += 1 / 120) {
    if (geste && t - dernier >= geste) {
      demanderSaut(j);
      dernier = t;
    }
    physiqueJoueur(j, P, [], { ...cmd, sautTenu: geste ? t - dernier < 0.3 : false }, 1 / 120, env);
    if (j.dansEau) {
      vmax = Math.max(vmax, Math.abs(j.vx));
      min = Math.min(min, j.y);
    }
    if (cmd.fin && cmd.fin(j)) return { vmax, min, ok: true };
  }
  return { vmax, min, ok: false };
}

test('eau : le livreur nage plus lentement, flotte, et ressort des deux côtés', () => {
  const { a, b, c, env } = ENV_BASSIN();
  const P = [a, b, c];
  // Il saute dedans depuis le bord.
  let j = nouveauJoueur(150, 60);
  j.sol = a;
  let r = nager(j, P, env, { droite: true }, 1.2);
  assert.ok(r.vmax > 0 && r.vmax <= VITESSE * NAGE.vitesse + 0.5, `vitesse dans l'eau ${r.vmax}`);
  assert.ok(j.dansEau, 'pas dans l\'eau');
  // Sans geste : il flotte, la tête hors de l'eau, sans toucher le fond.
  j = nouveauJoueur(290, 30);
  j.vy = -300;
  r = nager(j, P, env, {}, 3);
  assert.ok(r.min > b.y, `touche le fond (${r.min})`);
  assert.ok(j.dansEau && j.y + HAUTEUR > b.eau && j.y < b.eau, `ne flotte pas (${j.y})`);
  assert.ok(Math.abs(j.vy) < 20, `ne se stabilise pas (${j.vy})`);
  // Glisser vers le bas : il plonge.
  r = nager(j, P, env, { bas: true }, 1);
  assert.ok(r.min < b.eau - HAUTEUR, `ne plonge pas (${r.min})`);
  // Il ressort à droite comme à gauche, d'un geste vers le haut.
  j = nouveauJoueur(290, 30);
  r = nager(j, P, env, { droite: true, fin: (x) => x.sol === c }, 5, 0.4);
  assert.ok(r.ok, 'sortie à droite impossible');
  j = nouveauJoueur(290, 30);
  r = nager(j, P, env, { gauche: true, fin: (x) => x.sol === a }, 5, 0.4);
  assert.ok(r.ok, 'sortie à gauche impossible');
  // Sans environnement (simulations de la génération) : tout reste sec.
  j = nouveauJoueur(290, 30);
  physiqueJoueur(j, P, [], {}, 1 / 120);
  assert.ok(!j.dansEau);
});

test('bassins des niveaux : on en ressort toujours, jamais de reprise dedans', () => {
  let vus = 0;
  for (let n = 1; n <= 40; n += 1) {
    GRAINES.slice(0, 3).forEach((g) => {
      const niv = genererNiveau(n, g * 97 + n);
      const P = niv.plateformes;
      const env = { eaux: niv.eaux, gouttieres: niv.gouttieres };
      P.forEach((b, i) => {
        if (b.type !== 'bassin') return;
        vus += 1;
        const ctx = `niveau ${n} graine ${g} bassin ${i}`;
        assert.ok(b.eau - b.y >= 26 && P[i - 1].y > b.eau && P[i + 1].y > b.eau, `${ctx} : bassin mal formé`);
        [[P[i + 1], { droite: true }], [P[i - 1], { gauche: true }]].forEach(([but, cmd]) => {
          const j = nouveauJoueur(b.x + b.w / 2 - LARGEUR / 2, b.eau - 10);
          const r = nager(j, [P[i - 1], b, P[i + 1]], env, { ...cmd, fin: (x) => x.sol === but }, 6, 0.4);
          assert.ok(r.ok, `${ctx} : sortie impossible`);
        });
      });
      const m = creerMonde(n, {}, g * 97 + n);
      for (let x = 0; x < m.longueur; x += 120) assert.notEqual(pointDeReprise(m, x).p.type, 'bassin');
    });
  }
  assert.ok(vus > 10, `${vus} bassins`);
});

test('ascenseur : il emporte le livreur d\'en bas jusqu\'en haut', () => {
  let vus = 0;
  [9, 10, 11, 12].forEach((n) => {
    const m = creerMonde(n, {}, 40 + n);
    const l = m.plateformes.find((p) => p.mobile && p.mobile.ascenseur);
    if (!l) return;
    vus += 1;
    const mo = l.mobile;
    const periode = (2 * Math.PI) / mo.vit;
    // Horloge réglée sur l'ascenseur en bas, livreur posé dessus.
    m.horloge = ((((3 * Math.PI) / 2 - mo.phase) / mo.vit) % periode + periode) % periode;
    l.y = mo.y0 - mo.amp;
    m.attente = false;
    m.invul = 99;
    m.joueur = nouveauJoueur(l.x + l.w / 2 - LARGEUR / 2, l.y);
    m.joueur.sol = l;
    let haut = -Infinity;
    for (let k = 0; k < 60 * periode * 0.6; k += 1) {
      const ev = pas(m, 1 / 60, {});
      assert.ok(!ev.some((e) => e.type === 'chute'), `niveau ${n} : chute de l'ascenseur`);
      haut = Math.max(haut, m.joueur.y);
    }
    assert.ok(haut >= mo.y0 + mo.amp - 1, `niveau ${n} : monté à ${haut} au lieu de ${mo.y0 + mo.amp}`);
    assert.ok(m.joueur.sol === l, `niveau ${n} : plus sur l'ascenseur`);
  });
  assert.ok(vus >= 2, 'aucun ascenseur');
});

test('gouttière : on grimpe plus haut qu\'un saut, on glisse au lieu de tomber', () => {
  let vus = 0;
  for (let n = 1; n <= 24; n += 1) {
    GRAINES.slice(0, 3).forEach((g) => {
      const niv = genererNiveau(n, g * 97 + n);
      niv.plateformes.forEach((b, i) => {
        if (!b.gouttiere) return;
        vus += 1;
        const a = niv.plateformes[i - 1];
        assert.ok(b.y - a.y > MONTEE_MAX && b.x === a.x + a.w, `niveau ${n} : gouttière mal placée`);
        assert.ok(peutGrimper(a, b), `niveau ${n} graine ${g} : gouttière impossible`);
        assert.ok(niv.gouttieres.some((x) => x.x === b.x && x.haut === b.y));
      });
    });
  }
  assert.ok(vus > 10, `${vus} gouttières`);
  // Sans gouttière, le même mur est trop haut.
  const a = { x: 0, w: 200, y: 0 };
  const b = { x: 200, w: 200, y: 150 };
  assert.ok(peutGrimper(a, b) && !peutSauter(a, b));
  // Contre la gouttière, la chute est freinée.
  const env = { eaux: [], gouttieres: [{ x: 200, bas: 0, haut: 150 }] };
  const j = nouveauJoueur(180, 120);
  j.vy = -400;
  physiqueJoueur(j, [a, b], [], { droite: true }, 1 / 120, env);
  physiqueJoueur(j, [a, b], [], { droite: true }, 1 / 120, env);
  assert.ok(j.vy >= -60.5, `glisse à ${j.vy}`);
});

test('bouche d\'aération : glisser vers le bas mène au bout du conduit, sans danger', () => {
  let vus = 0;
  [17, 18, 19, 20].forEach((n) => {
    const m = creerMonde(n, {}, 70 + n);
    const entree = m.plateformes.find((p) => p.bouche);
    if (!entree) return;
    vus += 1;
    const sortie = m.plateformes.find((p) => p.sortieConduit && p.x > entree.x);
    m.attente = false;
    m.joueur = nouveauJoueur(entree.bouche.x + entree.bouche.w / 2 - LARGEUR / 2, entree.y);
    m.joueur.sol = entree;
    const ev = pas(m, 1 / 60, { bas: true });
    assert.ok(ev.some((e) => e.type === 'conduit'), `niveau ${n} : bouche fermée`);
    assert.ok(m.passage);
    for (let k = 0; k < 120 && m.joueur.sol !== sortie; k += 1) pas(m, 1 / 60, {});
    assert.equal(m.joueur.sol, sortie, `niveau ${n} : pas arrivé à la sortie`);
    assert.equal(m.vies, VIES);
    assert.ok(!m.passage);
  });
  assert.ok(vus >= 2, 'aucune bouche');
});

// ---- Parcours varié, plongée, désert, jungle, neige (demande du 15/11) ----

// 40 niveaux : eau 13-16, désert 21-24, glace 25-28, jungle 33-36, puis le second tour.
const NIVEAUX_PLONGEE = Array.from({ length: 40 }, (_, i) => i + 1);

test('parcours varié : formes d\'étages diverses, jamais deux passages pareils de suite, aucun toit vide', () => {
  const formes = new Set();
  const suites = new Set();
  NIVEAUX_PLONGEE.forEach((n) => [3, 77, 2026].forEach((g) => {
    const niv = genererNiveau(n, g * 131 + n);
    const ctx = `niveau ${n} graine ${g}`;
    niv.etages.forEach((e) => formes.add(e.forme));
    for (let i = 1; i < niv.segments.length; i += 1) assert.notEqual(niv.segments[i], niv.segments[i - 1], `${ctx} : ${niv.segments[i]} deux fois de suite`);
    suites.add(niv.segments.join(','));
    // Toits pleins ordinaires : toujours un colis, une boîte ou un gêneur dessus.
    const P = niv.plateformes;
    for (let i = 1; i + 1 < P.length; i += 1) {
      const p = P[i];
      if (p.flottante || p.mobile || p.fragile || p.arrivee || p.type === 'benne' || p.type === 'bassin' || p.w < 110) continue;
      const dessus = (o) => o.x + 18 > p.x && o.x < p.x + p.w && o.y >= p.y - 1 && o.y < p.y + 220; // bâche : colis hauts
      assert.ok(niv.colis.some(dessus) || niv.boites.some(dessus) || niv.geneurs.some(dessus), `${ctx} plateforme ${i} : toit vide`);
    }
  }));
  ['montant', 'descendant', 'pyramide', 'zigzag', 'eparses', 'tour'].forEach((f) => assert.ok(formes.has(f), `forme ${f} jamais tirée`));
  // Différent à chaque partie : la graine change l'ordre des passages.
  const ordres = new Set([1, 2, 3, 4, 5, 6].map((g) => genererNiveau(4, g).segments.join(',')));
  assert.ok(ordres.size >= 4, `${ordres.size} ordres seulement`);
});

test('plongée : toujours faisable, assez d\'oxygène, ouvertures assez hautes, aucun poisson dans un passage', () => {
  let nb = 0;
  NIVEAUX_PLONGEE.forEach((n) => [3, 77, 2026, 9, 11, 5].forEach((g) => {
    const niv = genererNiveau(n, g * 131 + n);
    const P = niv.plateformes;
    P.forEach((b, i) => {
      if (!b.plongee) return;
      nb += 1;
      const pl = b.plongee;
      const ctx = `niveau ${n} graine ${g} bassin ${pl.id}`;
      const r = peutPlonger(P[i - 1], b);
      assert.ok(r.ok, `${ctx} : plongée impossible`);
      assert.ok(r.oxygeneMin >= 0.3, `${ctx} : oxygène au plus bas ${r.oxygeneMin}`);
      // Profondeur de 5 à 7 livreurs, largeur 500 à 900, même hauteur des deux côtés.
      assert.ok(pl.eau - pl.fond >= PLONGEE.profondeurMin && pl.eau - pl.fond <= 7 * HAUTEUR + 2, `${ctx} : profondeur ${pl.eau - pl.fond}`);
      assert.ok(pl.w >= 500 && pl.w <= 900, `${ctx} : largeur ${pl.w}`);
      assert.equal(P[i - 1].y, b.y);
      // Chaque mur laisse une ouverture d'au moins PLONGEE.ouvertureMin.
      pl.murs.forEach((mur) => {
        const pleins = pl.algues.filter((a) => a.x === mur.x).map((a) => [a.y, a.y + a.h]).sort((u, v) => u[0] - v[0]);
        let bas = pl.fond;
        let ouverture = 0;
        pleins.forEach(([y1, y2]) => { ouverture = Math.max(ouverture, y1 - bas); bas = y2; });
        ouverture = Math.max(ouverture, pl.eau + 40 - bas);
        assert.ok(ouverture >= PLONGEE.ouvertureMin, `${ctx} : ouverture ${ouverture}`);
      });
      // Poissons : entre deux murs, loin de l'entrée, de la sortie et de la surface.
      niv.poissons.filter((f) => f.id.startsWith(`${pl.id}p`)).forEach((f) => {
        assert.ok(f.x1 >= pl.x + PLONGEE.zoneEntree && f.x2 + f.w <= pl.x + pl.w - PLONGEE.zoneSortie, `${ctx} : poisson à l'entrée ou à la sortie`);
        pl.murs.forEach((mur) => assert.ok(f.x2 + f.w <= mur.x || f.x1 >= mur.x + mur.w, `${ctx} : poisson dans un passage`));
        assert.ok(f.y + f.h + 3 <= pl.eau - 30, `${ctx} : poisson trop près de la surface`);
        assert.ok(f.y >= pl.fond, `${ctx} : poisson sous le fond`);
      });
    });
  }));
  assert.ok(nb > 40, `${nb} plongées seulement`);
});

test('plongée : au moins une par niveau sur les terrains d\'eau, colis sous l\'eau, chrono rallongé', () => {
  NIVEAUX_PLONGEE.forEach((n) => {
    if (chapitreNiveau(n).def.nouveaute !== 'eau') return;
    GRAINES.forEach((g) => {
      const niv = genererNiveau(n, g * 97 + n);
      assert.ok(niv.plongees.length >= 1, `niveau ${n} graine ${g} : pas de plongée`);
      const pl = niv.plongees[0];
      assert.ok(niv.colis.some((c) => c.x > pl.x && c.x < pl.x + pl.w && c.y < pl.eau && c.y > pl.fond), `niveau ${n} graine ${g} : aucun colis sous l'eau`);
      assert.ok(niv.eaux.some((e) => e.profond && e.x === pl.x), 'bassin profond absent de la physique');
    });
  });
  // Monde de l'eau : niveaux 13 à 16.
  assert.deepEqual(NIVEAUX_PLONGEE.filter((n) => chapitreNiveau(n).def.nouveaute === 'eau'), [13, 14, 15, 16]);
  // Jungle (niveaux 33 à 36) : eau verte.
  const jungle = genererNiveau(33, 5);
  assert.equal(jungle.monde, 'jungle');
  assert.equal(genererNiveau(36, 5).monde, 'jungle');
  assert.ok(jungle.plongees.every((p) => p.vert) && jungle.eaux.every((e) => e.vert));
});

test('oxygène : il baisse sous l\'eau, une vie perdue à zéro, reprise jamais dans l\'eau', () => {
  const eau = { x: 0, w: 600, y: 0, eau: 200, profond: true };
  const j = nouveauJoueur(100, 50);
  let o = 1;
  o = majOxygene(o, j, eau, OXYGENE.duree / 2);
  assert.ok(Math.abs(o - 0.5) < 1e-9);
  j.y = 190;
  assert.equal(majOxygene(0.5, j, eau, OXYGENE.recharge), 1);
  // En jeu : laissé au fond d'une plongée, le livreur perd une vie puis reprend hors de l'eau.
  const n = [13, 14, 15, 16].find((k) => genererNiveau(k, 41).plongees.length);
  const m = creerMonde(n, {}, 41);
  const pl = m.plongees[0];
  m.joueur = nouveauJoueur(pl.x + PLONGEE.zoneEntree + 5, pl.fond + 40);
  m.poissons.forEach((f) => { f.actif = false; });
  const cmd = { gauche: false, droite: false, sautTenu: false, sautAppui: false, bas: true };
  let noyade = false;
  for (let k = 0; k < 60 * (OXYGENE.duree + 3) && !noyade; k += 1) noyade = pas(m, 1 / 60, cmd).some((e) => e.type === 'noyade');
  assert.ok(noyade, 'pas de noyade');
  assert.equal(m.vies, VIES - 1);
  assert.equal(m.oxygene, 1);
  assert.ok(m.joueur.x + LARGEUR <= pl.x || m.joueur.x >= pl.x + pl.w, 'reprise dans le bassin');
  // Pour toute position de chute au-dessus d'une plongée : jamais de reprise sur le fond ni dans l'eau.
  NIVEAUX_PLONGEE.forEach((k) => {
    const mk = creerMonde(k, {}, 7 * k);
    mk.plongees.forEach((p) => {
      for (let x = p.x - 100; x < p.x + p.w + 100; x += 25) {
        mk.dernierSol = mk.plateformes[0];
        const r = pointDeReprise(mk, x);
        const cx = r.x + LARGEUR / 2;
        assert.notEqual(r.p.type, 'fondPlongee', `niveau ${k} x ${x} : reprise au fond`);
        assert.ok(cx < p.x || cx > p.x + p.w, `niveau ${k} x ${x} : reprise dans l'eau`);
      }
    });
  });
});

test('requin : il prévient avant de foncer, puis se repose', () => {
  const n = NIVEAUX_PLONGEE.find((k) => [1, 2, 3, 4, 5].some((g) => genererNiveau(k, g).poissons.some((f) => f.type === 'requin')));
  const g = [1, 2, 3, 4, 5].find((q) => genererNiveau(n, q).poissons.some((f) => f.type === 'requin'));
  const m = creerMonde(n, {}, g);
  const f = m.poissons.find((x) => x.type === 'requin');
  m.poissons.forEach((x) => { if (x !== f) x.actif = false; });
  // Livreur devant le requin, à sa hauteur, dans l'eau : alerte d'abord, charge ensuite.
  f.dir = 1;
  f.x = f.x1;
  const j = m.joueur;
  j.x = f.x + f.w + 100;
  j.y = f.y + f.h / 2 - HAUTEUR / 2;
  j.dansEau = true;
  m.invul = 99;
  const pl = m.plongees.find((p) => f.x > p.x && f.x < p.x + p.w);
  m.env = { ...m.env, eaux: [{ x: pl.x, w: pl.w, y: pl.fond, eau: pl.eau, profond: true }] };
  let alerteAvant = false;
  for (let k = 0; k < 120 && !f.charge; k += 1) {
    j.x = f.x + f.w + 100;
    j.y = f.y + f.h / 2 - HAUTEUR / 2;
    j.vx = 0;
    j.vy = 0;
    pas(m, 1 / 60, { gauche: false, droite: false, sautTenu: false, sautAppui: false, bas: false });
    if (f.alerte > 0.5 && !f.charge) alerteAvant = true;
  }
  assert.ok(f.charge && alerteAvant, 'pas d\'alerte avant la charge');
});

test('désert : tornade annoncée, elle pousse sans jamais faire tomber ; tempête jamais opaque', () => {
  const desert = NIVEAUX_PLONGEE.filter((n) => decorNiveau(n).monde === 'desert');
  assert.ok(desert.length >= 2);
  desert.forEach((n) => GRAINES.slice(0, 3).forEach((g) => {
    const ctx = `niveau ${n} graine ${g}`;
    const niv = genererNiveau(n, g);
    assert.ok(niv.tornades.length >= 1, `${ctx} : pas de tornade`);
    assert.equal(niv.tempetes.length, 2);
    // Livreur immobile sous la tornade : jamais de chute.
    niv.tornades.forEach((t0, k) => {
      const m = creerMonde(n, {}, g);
      const t = m.tornades[k];
      const toit = m.plateformesDecor.find((p) => !p.flottante && t.declencheur >= p.x && t.declencheur <= p.x + p.w);
      m.joueur = nouveauJoueur(t.declencheur, hautDe(toit));
      m.joueur.sol = toit;
      m.geneurs.forEach((e) => { e.actif = false; });
      m.invul = 999;
      const vide = { gauche: false, droite: false, sautTenu: false, sautAppui: false, bas: false };
      let annonce = false;
      let pousse = false;
      for (let q = 0; q < 60 * 14; q += 1) {
        const avant = m.joueur.x;
        const ev = pas(m, 1 / 60, vide);
        if (ev.some((e) => e.type === 'tornade')) annonce = true;
        if (m.joueur.x < avant - 0.01) pousse = true;
        assert.ok(!ev.some((e) => e.type === 'chute'), `${ctx} : chute sous la tornade`);
        assert.ok(m.joueur.sol, `${ctx} : livreur soulevé`);
      }
      assert.ok(annonce && m.annonce !== undefined, `${ctx} : tornade jamais annoncée`);
      assert.equal(t.etat, 'finie');
      assert.ok(pousse || m.joueur.x <= toit.x + 7, `${ctx} : la tornade ne pousse pas`);
      assert.ok(m.joueur.x >= toit.x + 5, `${ctx} : poussé hors du toit`);
    });
    // Tempête : visibilité jamais nulle (voile au plus 1, rendu borné à l'écran).
    const m = creerMonde(n, {}, g);
    m.invul = 999;
    let maxi = 0;
    for (let q = 0; q < 60 * 70; q += 1) {
      pas(m, 1 / 60, { gauche: false, droite: false, sautTenu: false, sautAppui: false, bas: false });
      maxi = Math.max(maxi, m.tempete);
      assert.ok(m.tempete >= 0 && m.tempete <= 1);
    }
    assert.ok(maxi > 0.9, `${ctx} : pas de tempête`);
  }));
  // On avance toujours contre la tornade.
  assert.ok(VITESSE > TORNADE.poussee * 2);
});

test('neige : plaque de glace glissante mais jamais jusqu\'au bord', () => {
  const freinage = (glace) => {
    const toit = { id: 1, x: 0, w: 600, y: 0, flottante: false, glace: glace ? { x1: 0, x2: 600 } : null };
    const j = nouveauJoueur(100, 0);
    j.sol = toit;
    j.vx = VITESSE;
    const vide = { gauche: false, droite: false, sautTenu: false, sautAppui: false, bas: false };
    const x0 = j.x;
    for (let k = 0; k < 240; k += 1) physiqueJoueur(j, [toit], [], vide, 1 / 120, {});
    return j.x - x0;
  };
  const normal = freinage(false);
  const glisse = freinage(true);
  assert.ok(glisse > normal * 2, `glisse ${glisse} contre ${normal}`);
  assert.ok(glisse < GLACE.bord - 20, `glissade de ${glisse}`);
  // Plaques posées dans le monde hiver seulement, loin des bords.
  let plaques = 0;
  NIVEAUX_PLONGEE.forEach((n) => [1, 2, 3, 4, 5, 6].forEach((g) => {
    const niv = genererNiveau(n, g);
    niv.plateformes.filter((p) => p.glace).forEach((p) => {
      plaques += 1;
      assert.equal(niv.monde, 'hiver');
      assert.ok(p.glace.x1 >= p.x + 100 && p.glace.x2 <= p.x + p.w - GLACE.bord);
    });
  }));
  assert.ok(plaques > 0, 'aucune plaque de glace');
});

// ---- Plus dur et plus varié (demande du 16/11 : « au niveau 9 c'est très simple, toujours la même chose ») ----

test('courbe raide : dur dès les niveaux 3 et 4, chaque niveau plus dur que le précédent', () => {
  const r1 = reglagesNiveau(1);
  const r4 = reglagesNiveau(4);
  const r9 = reglagesNiveau(9);
  // Ancien niveau 4 : diff 0,73, gêneurs 0,55, trous jusqu'à 0,65 de la portée.
  assert.ok(r4.diff >= 0.8 && r4.probGeneur >= 0.65 && r4.ratioMax >= 0.67, `niveau 4 : ${r4.diff} ${r4.probGeneur} ${r4.ratioMax}`);
  // Ancien niveau 9 : gêneurs 0,71, vitesse 1,29, chrono facteur 1,92.
  assert.ok(r9.probGeneur >= 0.8 && r9.vitesseGeneurs >= 1.35 && r9.facteur < 1.75, `niveau 9 : ${r9.probGeneur} ${r9.vitesseGeneurs} ${r9.facteur}`);
  assert.ok(r1.diff >= 0.5 && r1.defis === 0 && r4.defis >= 2);
  for (let n = 1; n < 20; n += 1) {
    const a = reglagesNiveau(n);
    const b = reglagesNiveau(n + 1);
    assert.ok(b.repitFragile <= a.repitFragile && b.probEnchaine > a.probEnchaine && b.defis >= a.defis, `niveau ${n} puis ${n + 1}`);
    assert.ok(b.repitFragile >= 0.6, `niveau ${n + 1} : toit fragile trop rapide`);
  }
  // Partie courte : les 8 premiers niveaux tiennent en quelques minutes de course, aucun chrono au-delà de 4 min.
  let course = 0;
  for (let n = 1; n <= 8; n += 1) {
    const niv = genererNiveau(n, 5);
    course += niv.longueur / VITESSE;
    assert.ok(niv.limite <= 240, `niveau ${n} : chrono ${niv.limite} s`);
  }
  assert.ok(course < 6 * 60, `course cumulée des niveaux 1 à 8 : ${Math.round(course)} s`);
});

test('variété : défis et combinaisons différents d\'un niveau à l\'autre et d\'une partie à l\'autre', () => {
  const vus = new Set();
  for (let n = 3; n <= 12; n += 1) {
    const sig = new Set();
    [1, 2, 3, 4].forEach((g) => {
      const niv = genererNiveau(n, g * 97 + n);
      niv.segments.forEach((s) => vus.add(s));
      sig.add(niv.segments.join(','));
    });
    assert.ok(sig.size >= 3, `niveau ${n} : ${sig.size} enchaînements pour 4 parties`);
  }
  // Morceaux forts (mixte : toits fragiles et nacelles débloqués dès le monde 3, mis en avant au monde 8) posés au fil des mondes.
  for (let n = 9; n <= 32; n += 1) [1, 2, 3, 4].forEach((g) => genererNiveau(n, g * 97 + n).segments.forEach((s) => vus.add(s)));
  ['mixte', 'gardes', 'nacelles'].forEach((s) => assert.ok(vus.has(s), `${s} jamais posé`));
  // Monde à quatre morceaux de signature (nacelles) : au moins 6 sortes de passages par niveau ;
  // partout ailleurs, au moins 5 (4 dans le monde de l'eau, où une plongée occupe la place de deux morceaux).
  [9, 10, 11, 12].forEach((n) => [3, 77].forEach((g) => {
    const sortes = new Set(genererNiveau(n, g * 131 + n).segments);
    assert.ok(sortes.size >= 6, `niveau ${n} graine ${g} : ${[...sortes].join(' ')}`);
  }));
  for (let n = 5; n <= 40; n += 1) [3, 77].forEach((g) => {
    const segs = genererNiveau(n, g * 131 + n).segments;
    const mini = chapitreNiveau(n).def.nouveaute === 'eau' ? 4 : 5;
    assert.ok(new Set(segs).size >= mini, `niveau ${n} graine ${g} : ${segs.join(' ')}`);
  });
});

test('toits gardés : au moins deux gêneurs, hors atterrissage ; jamais une nacelle à attendre sur un toit fragile', () => {
  let gardes = 0;
  for (let n = 3; n <= 24; n += 1) {
    [3, 77, 2026, 9].forEach((g) => {
      const niv = genererNiveau(n, g * 131 + n);
      const P = niv.plateformes;
      P.filter((p) => p.garde).forEach((p) => {
        gardes += 1;
        const sur = niv.geneurs.filter((e) => e.y >= p.y - 0.5 && e.y < p.y + 60 && e.x >= p.x && e.x <= p.x + p.w);
        assert.ok(sur.length >= 2, `niveau ${n} graine ${g} : toit gardé avec ${sur.length} gêneur(s)`);
        sur.forEach((e) => assert.ok(zoneGeneur(e)[0] >= p.x + DEGAGEMENT_ATTERRISSAGE - 0.5));
      });
      for (let i = 0; i + 1 < P.length; i += 1) {
        assert.ok(!(P[i].fragile && P[i + 1].mobile), `niveau ${n} graine ${g} plateforme ${i} : nacelle après un toit fragile`);
      }
    });
  }
  assert.ok(gardes >= 8, `${gardes} toits gardés seulement`);
});

test('niveaux 3 à 14 sur 10 graines : chaque saut faisable, même déclenché tôt', () => {
  for (let n = 3; n <= 14; n += 1) {
    [11, 23, 57, 101, 404, 808, 1234, 5555, 7777, 90001].forEach((g) => {
      const niv = genererNiveau(n, g);
      const P = niv.plateformes;
      for (let i = 0; i + 1 < P.length; i += 1) {
        const ctx = `niveau ${n} graine ${g} plateforme ${i}`;
        if (P[i + 1].gouttiere) { assert.ok(peutGrimper(P[i], P[i + 1]), `${ctx} : gouttière`); continue; }
        if (P[i + 1].plongee) { assert.ok(peutPlonger(P[i], P[i + 1]).ok, `${ctx} : plongée`); continue; }
        etatsSortie(P[i]).forEach((a) => etatsEntree(P[i + 1]).forEach((b) => {
          assert.ok(b.x - (a.x + a.w) <= ECART_MAX + 0.5, `${ctx} : trou`);
          assert.ok(Math.abs(b.y - hautDe(a)) <= MONTEE_MAX + 0.5, `${ctx} : marche`);
          assert.ok(simulerSaut(a, b, MARGE_SAUT, null, niv.boites), `${ctx} : saut impossible`);
        }));
      }
    });
  }
});

// ---- Mondes de 4 niveaux, château, drapeau, colis dorés, gêneurs, vent, étoiles (refonte du 13/12) ----

test('niveaux 1 à 8 en moins de 6 min de course, aucun niveau démesuré, monde de l\'eau compris', () => {
  [5, 6, 7].forEach((g) => {
    let course = 0;
    for (let n = 1; n <= 8; n += 1) course += genererNiveau(n, g).longueur / VITESSE;
    assert.ok(course < 6 * 60, `graine ${g} : course cumulée ${Math.round(course)} s`);
  });
  for (let n = 1; n <= 48; n += 1) [3, 77].forEach((g) => {
    const niv = genererNiveau(n, g * 131 + n);
    const plafond = n <= 4 ? 4500 : 7500;
    assert.ok(niv.longueur < plafond, `niveau ${n} graine ${g} : ${niv.longueur} de long`);
  });
});

test('étages, drapeau et bâche : ordre tiré selon la graine, jamais toujours le même', () => {
  const ordres = new Set();
  for (let n = 1; n <= 12; n += 1) [1, 2, 3, 4, 5, 6].forEach((g) => {
    const ordre = genererNiveau(n, g * 131 + n).segments
      .map((s) => (s === 'cachette' ? 'bache' : s))
      .filter((s) => s === 'etage' || s === 'drapeau' || s === 'bache');
    ordres.add([...new Set(ordre)].join(','));
  });
  assert.ok(ordres.size >= 4, `ordres : ${[...ordres].join(' | ')}`);
  // Un drapeau par niveau, vers le milieu ; deux au château (le second à l'entrée de l'arène).
  for (let n = 1; n <= 12; n += 1) {
    const niv = genererNiveau(n, 9 * n);
    assert.equal(niv.drapeaux.length, n % 4 === 0 ? 2 : 1, `niveau ${n} : drapeaux`);
    const d = niv.drapeaux[0];
    assert.ok(d.x > niv.longueur * 0.2 && d.x < niv.longueur * 0.85, `niveau ${n} : drapeau à ${d.x} sur ${niv.longueur}`);
  }
});

test('3 colis dorés par niveau, tous atteignables (cachette rejouée par peutRebondir et peutRedescendre)', () => {
  let cachettes = 0;
  for (let n = 1; n <= 48; n += 1) [3, 77, 2026].forEach((g) => {
    const niv = genererNiveau(n, g * 131 + n);
    const ctx = `niveau ${n} graine ${g}`;
    assert.equal(niv.speciaux.length, 3, `${ctx} : ${niv.speciaux.length} colis dorés`);
    const P = niv.plateformes;
    const S = TAILLES.special;
    niv.speciaux.forEach((c) => {
      const cx = c.x + S / 2;
      const dans = (p, marge = 0) => cx >= p.x - marge && cx <= p.x + p.w + marge;
      // Cachette : passerelle cachée au-dessus d'une bâche, montée par le rebond, redescente sur le toit.
      const cache = niv.etages.find((e) => e.cachee && dans(e) && c.y >= e.y && c.y - e.y <= 60);
      if (cache) {
        const toit = P.find((p) => p.cachette && cache.x >= p.x && cache.x + cache.w <= p.x + p.w);
        const bache = niv.baches.find((b) => b.x >= toit.x && b.x + b.w <= toit.x + toit.w);
        assert.ok(peutRebondir(toit, bache, cache) && peutRedescendre(cache, toit), `${ctx} : cachette inatteignable`);
        cachettes += 1;
        return;
      }
      // Sous l'eau d'une plongée.
      if (niv.plongees.some((pl) => dans(pl) && c.y > pl.fond && c.y < pl.eau)) return;
      // Au sommet du rebond d'une bâche.
      if (niv.baches.some((b) => dans(b, 20) && c.y - b.y <= HAUT_COLIS_BACHE + 2 && c.y > b.y)) return;
      // À portée de saut au-dessus d'un toit ou d'une passerelle.
      const appuis = P.filter((p) => !p.mobile).concat(niv.etages);
      if (appuis.some((p) => dans(p, 10) && c.y >= hautDe(p) && c.y - hautDe(p) <= SAUT_MESURE.hauteur)) return;
      // Au sommet d'un arc, au-dessus d'un trou entre deux toits.
      const arc = P.some((p, i) => {
        const q = P[i + 1];
        return q && cx > p.x + p.w && cx < q.x && c.y - Math.max(hautDe(p), q.y) <= SAUT_MESURE.hauteur;
      });
      assert.ok(arc, `${ctx} : colis doré hors de portée à x ${c.x}, y ${c.y}`);
    });
  });
  assert.ok(cachettes >= 5, `${cachettes} cachettes seulement`);
});

test('colis doré ramassé : compté et annoncé (n/3)', () => {
  const m = creerMonde(2, {}, 11);
  const c = m.speciaux[0];
  m.invul = 99;
  m.joueur = nouveauJoueur(c.x - 2, c.y - 10);
  const ev = pas(m, 1 / 60, {});
  assert.ok(ev.some((e) => e.type === 'special'));
  assert.equal(m.speciauxPris, 1);
  assert.equal(m.annonce.cle, 'colisSpecial');
  assert.equal(m.annonce.n, 1);
});

test('drapeau : après une chute, reprise au drapeau avec le chrono du moment', () => {
  const m = creerMonde(3, {}, 21);
  const d = m.drapeaux[0];
  const sol = m.plateformes.find((p) => p.id === d.sol);
  m.joueur = nouveauJoueur(d.x - LARGEUR / 2 + 2, hautDe(sol));
  m.joueur.sol = sol;
  m.reste = 30;
  m.geneurs.forEach((e) => { e.actif = false; });
  const ev = pas(m, 1 / 60, {});
  assert.ok(ev.some((e) => e.type === 'drapeau'), 'drapeau non pris');
  assert.equal(m.annonce.cle, 'drapeau');
  assert.ok(m.reprise && m.reprise.sol === d.sol);
  // Chute bien plus loin : on repart du toit du drapeau, pas du départ.
  m.joueur = nouveauJoueur(d.x + 600, -400);
  m.reste = 5;
  const ev2 = pas(m, 1 / 60, {});
  assert.ok(ev2.some((e) => e.type === 'chute'));
  assert.equal(m.vies, VIES - 1);
  assert.equal(m.viesPerduesNiveau, 1);
  assert.ok(m.joueur.x >= sol.x && m.joueur.x <= d.x + LARGEUR, `reprise à ${m.joueur.x}, drapeau à ${d.x}`);
  assert.ok(m.reste >= 29, `chrono ${m.reste}`);
  // Chute avant le drapeau : reprise près du départ.
  const m2 = creerMonde(3, {}, 21);
  m2.joueur = nouveauJoueur(d.x - 300, -400);
  pas(m2, 1 / 60, {});
  assert.ok(m2.joueur.x < d.x - 200, 'reprise au drapeau sans l\'avoir pris');
});

test('château : drone annoncé, porte fermée, battu en lui sautant dessus, puis porte ouverte et livraison', () => {
  [4, 8, 16].forEach((n) => {
    const m = creerMonde(n, {}, 5 + n);
    const b = m.boss;
    const fin = m.plateformes.find((p) => p.arene);
    assert.ok(b && fin && m.porte.fermee, `niveau ${n} : château incomplet`);
    assert.equal(b.pv, reglagesNiveau(n).pvBoss);
    m.invul = 999;
    m.geneurs.forEach((e) => { e.actif = false; });
    // Entrée dans l'arène : le drone se réveille.
    m.joueur = nouveauJoueur(b.arene.x1 + 40, fin.y);
    m.joueur.sol = fin;
    pas(m, 1 / 60, {});
    assert.notEqual(b.etat, 'veille');
    assert.equal(m.annonce.cle, 'bossArrive');
    // Porte fermée tant qu'il vole : bloqué devant, annoncé, pas livré.
    m.joueur = nouveauJoueur(m.porte.x - LARGEUR + 5, fin.y);
    m.joueur.sol = fin;
    for (let k = 0; k < 20; k += 1) pas(m, 1 / 60, { droite: true });
    assert.equal(m.etat, 'jeu');
    assert.ok(m.joueur.x + LARGEUR <= m.porte.x + 10);
    assert.equal(m.annonce.cle, 'porteFermee');
    // Sauts sur sa tête quand il est en bas : un coup chacun, jusqu'à la victoire.
    const pv = b.pv;
    for (let k = 0; k < pv; k += 1) {
      b.etat = 'bas';
      b.age = 0;
      b.x = Math.round((b.arene.x1 + b.arene.x2) / 2);
      b.y = b.arene.y + BAS_BOSS;
      m.projectiles.length = 0;
      m.joueur = nouveauJoueur(b.x + b.w / 2 - LARGEUR / 2, b.y + b.h + 3);
      m.joueur.vy = -250;
      let ev = [];
      for (let q = 0; q < 6 && b.pv === pv - k; q += 1) ev = ev.concat(pas(m, 1 / 120, {}));
      assert.equal(b.pv, pv - k - 1, `niveau ${n} : saut ${k + 1} sans effet`);
      assert.ok(ev.some((e) => e.type === (k + 1 === pv ? 'bossVaincu' : 'bossTouche')));
      assert.ok(m.joueur.vy > 0, 'pas de rebond sur le drone');
    }
    assert.equal(b.etat, 'vaincu');
    assert.equal(m.porte.fermee, false);
    assert.equal(m.annonce.cle, 'bossVaincu');
    m.joueur = nouveauJoueur(m.porte.x - LARGEUR + 5, fin.y);
    m.joueur.sol = fin;
    let livre = false;
    for (let k = 0; k < 60 && !livre; k += 1) livre = pas(m, 1 / 60, { droite: true }).some((e) => e.type === 'livre');
    assert.ok(livre, `niveau ${n} : porte toujours fermée`);
  });
  // De côté, le drone en bas blesse.
  const m = creerMonde(4, {}, 9);
  const b = m.boss;
  b.etat = 'bas';
  b.x = Math.round((b.arene.x1 + b.arene.x2) / 2);
  b.y = b.arene.y + BAS_BOSS;
  m.geneurs.forEach((e) => { e.actif = false; });
  m.joueur = nouveauJoueur(b.x - LARGEUR + 16, b.arene.y);
  m.joueur.sol = m.plateformes.find((p) => p.arene);
  const ev = pas(m, 1 / 60, {});
  assert.ok(ev.some((e) => e.type === 'touche'), 'drone sans danger de côté');
  assert.equal(m.vies, VIES - 1);
});

const borner = (v, a, b) => Math.max(a, Math.min(b, v));

function trouverGeneur(type, depuis) {
  for (let n = depuis; n <= 48; n += 1) {
    for (let g = 1; g <= 6; g += 1) {
      const m = creerMonde(n, {}, g);
      const e = m.geneurs.find((x) => x.type === type);
      if (e) return { m, e, n };
    }
  }
  return null;
}

test('rival : il prévient (« ! ») puis fonce, plus vite qu\'en patrouille, puis se repose', () => {
  const t = trouverGeneur('rival', 10);
  assert.ok(t, 'aucun rival');
  const { m, e } = t;
  m.geneurs.forEach((x) => { if (x !== e) x.actif = false; });
  m.invul = 999;
  e.x = e.x1;
  e.vx = Math.abs(e.vx);
  const sol = m.plateformes.find((p) => !p.flottante && e.x >= p.x && e.x <= p.x + p.w && Math.abs(p.y - e.base) < 1);
  const placer = () => {
    m.joueur = nouveauJoueur(Math.min(e.x2 + e.w, e.x + e.w + 120), e.base);
    m.joueur.sol = sol;
  };
  placer();
  const ev = pas(m, 1 / 60, {});
  assert.ok(ev.some((x) => x.type === 'charge'), 'pas d\'alerte');
  assert.equal(e.etat, 'alerte');
  const x0 = e.x;
  for (let k = 0; k < 20; k += 1) { placer(); pas(m, 1 / 60, {}); }
  assert.equal(e.etat, 'alerte', 'charge sans laisser le temps de réagir');
  assert.ok(Math.abs(e.x - x0) < 1, 'il bouge pendant l\'alerte');
  for (let k = 0; k < 20 && e.etat === 'alerte'; k += 1) { placer(); pas(m, 1 / 60, {}); }
  assert.equal(e.etat, 'charge');
  assert.ok(e.vCharge > e.vBase * 1.5);
  for (let k = 0; k < 600 && e.etat === 'charge'; k += 1) { placer(); pas(m, 1 / 60, {}); }
  assert.equal(e.etat, 'repos');
  assert.ok(e.x >= e.x1 - 0.5 && e.x <= e.x2 + 0.5, 'sorti de son toit');
});

test('arroseur : il se tourne vers le livreur et lance une bombe à eau, puis recharge', () => {
  const t = trouverGeneur('arroseur', 22);
  assert.ok(t, 'aucun arroseur');
  const { m, e } = t;
  m.geneurs.forEach((x) => { if (x !== e) x.actif = false; });
  m.invul = 999;
  e.recharge = 0;
  m.joueur = nouveauJoueur(e.x - 150, e.base);
  const ev = pas(m, 1 / 60, {});
  assert.ok(ev.some((x) => x.type === 'lance'), 'pas de lancer');
  assert.equal(e.dir, -1);
  assert.equal(m.projectiles.filter((p) => p.type === 'ballon').length, 1);
  assert.ok(m.projectiles[0].vx < 0, 'lancé du mauvais côté');
  const ev2 = pas(m, 1 / 60, {});
  assert.ok(!ev2.some((x) => x.type === 'lance'), 'lance sans recharger');
});

test('vent : il pousse sur les toits venteux, jamais hors du toit ni dans le vide', () => {
  let vus = 0;
  [21, 22, 23, 24].forEach((n) => [1, 2, 3].forEach((g) => {
    const niv = genererNiveau(n, g);
    assert.ok(niv.vents.length >= 1, `niveau ${n} graine ${g} : pas de vent`);
    niv.vents.forEach((v0, k) => {
      [0.1, 0.5, 0.9].forEach((u) => {
        vus += 1;
        const m = creerMonde(n, {}, g);
        const v = m.vents[k];
        const toit = m.plateformes.find((p) => p.id === v.sol);
        m.geneurs.forEach((e) => { e.actif = false; });
        m.tornades.forEach((t) => { t.etat = 'finie'; });
        m.invul = 9999;
        m.joueur = nouveauJoueur(borner(toit.x + toit.w * u, toit.x + 6, toit.x + toit.w - LARGEUR - 6), hautDe(toit));
        m.joueur.sol = toit;
        let pousse = false;
        let annonce = false;
        for (let q = 0; q < 60 * v.periode * 2.2; q += 1) {
          const avant = m.joueur.x;
          const ev = pas(m, 1 / 60, {});
          if (ev.some((e) => e.type === 'rafale')) annonce = true;
          if (Math.abs(m.joueur.x - avant) > 0.01) pousse = true;
          assert.ok(!ev.some((e) => e.type === 'chute'), `niveau ${n} graine ${g} : chute au vent`);
          assert.equal(m.joueur.sol, toit, `niveau ${n} graine ${g} : soufflé hors du toit`);
        }
        assert.ok(annonce && pousse, `niveau ${n} graine ${g} : vent sans effet`);
        assert.ok(m.joueur.x >= toit.x + 5 && m.joueur.x + LARGEUR <= toit.x + toit.w - 5);
      });
    });
  }));
  assert.ok(vus >= 12);
  const v = { periode: 3, phase: 0 };
  assert.equal(ventSouffle(v, 2), 0);
  assert.ok(ventSouffle(v, 0.75) > 0.99);
});

test('étoiles : livré, les 3 colis dorés, aucune vie perdue', () => {
  const livrer = (prep) => {
    const m = creerMonde(1, {}, 3);
    prep(m);
    const fin = m.plateformes.find((p) => p.arrivee);
    m.joueur = nouveauJoueur(m.porte.x - LARGEUR + 5, fin.y);
    m.joueur.sol = fin;
    for (let k = 0; k < 60 && m.etat === 'jeu'; k += 1) pas(m, 1 / 60, { droite: true });
    assert.equal(m.etat, 'livre');
    return m.etoilesNiveau;
  };
  assert.equal(livrer((m) => { m.speciauxPris = 3; }), 3);
  assert.equal(livrer((m) => { m.speciauxPris = 3; m.viesPerduesNiveau = 1; }), 2);
  assert.equal(livrer((m) => { m.speciauxPris = 2; }), 2);
  assert.equal(livrer((m) => { m.speciauxPris = 1; m.viesPerduesNiveau = 2; }), 1);
  // Chaque étoile en plus rapporte des points.
  const score = (prep) => {
    const m = creerMonde(1, {}, 3);
    prep(m);
    const fin = m.plateformes.find((p) => p.arrivee);
    m.joueur = nouveauJoueur(m.porte.x - LARGEUR + 5, fin.y);
    m.joueur.sol = fin;
    m.reste = 10;
    for (let k = 0; k < 60 && m.etat === 'jeu'; k += 1) pas(m, 1 / 60, { droite: true });
    return m.score;
  };
  assert.ok(score((m) => { m.speciauxPris = 3; }) > score((m) => { m.speciauxPris = 0; }));
});

// ---- Planchers de gêneurs et de récompenses (13/12) ----
const GRAINES_PLANCHER = [1, 7, 42, 999, 31337, 2026];
const NIVEAUX_48 = Array.from({ length: 48 }, (_, i) => i + 1);
const toitDe = (niv, o) => niv.plateformes.find((q) => !q.flottante && o.y >= q.y - 0.5 && o.y < q.y + 120 && o.x >= q.x && o.x <= q.x + q.w);
const caisseDepart = (b) => b.bonus && b.x === 130 && b.y === 66;

test('plancher de gêneurs : 2 au niveau 1, il monte et ne redescend jamais ; densité visée plus forte en avançant dans un monde', () => {
  assert.equal(plancherGeneurs(1), 2);
  NIVEAUX_48.slice(1).forEach((n) => assert.ok(plancherGeneurs(n) >= plancherGeneurs(n - 1), `plancher ${n}`));
  assert.ok(plancherGeneurs(48) > plancherGeneurs(12) && plancherGeneurs(12) > plancherGeneurs(1));
  NIVEAUX_48.forEach((n) => {
    assert.ok(cibleGeneurs(n) >= plancherGeneurs(n), `cible ${n}`);
    if (chapitreNiveau(n).niveauDansMonde > 1) assert.ok(cibleGeneurs(n) > cibleGeneurs(n - 1), `cible ${n} : monte dans le monde`);
  });
});

test('48 niveaux x 6 graines : jamais sous le plancher de gêneurs, gêneurs débloqués et bien posés', () => {
  NIVEAUX_48.forEach((n) => GRAINES_PLANCHER.forEach((g) => {
    const niv = genererNiveau(n, g * 131 + n);
    const ctx = `niveau ${n} graine ${g}`;
    assert.ok(niv.geneurs.length >= plancherGeneurs(n), `${ctx} : ${niv.geneurs.length} gêneur(s), plancher ${plancherGeneurs(n)}`);
    const permis = geneursNiveau(n);
    niv.geneurs.forEach((e) => {
      assert.ok(permis.includes(e.type), `${ctx} : ${e.type} pas encore débloqué`);
      const p = toitDe(niv, e);
      assert.ok(p && p.id !== 0 && !p.fragile && !p.arrivee && !p.etage && !p.bache && !p.calme && !p.mobile, `${ctx} : gêneur mal placé`);
      assert.ok(p.w >= 170, `${ctx} : gêneur sur un toit de ${p.w}`);
      assert.ok(zoneGeneur(e)[0] >= p.x + DEGAGEMENT_ATTERRISSAGE - 0.5, `${ctx} : gêneur à l'atterrissage`);
    });
  }));
});

test('48 niveaux x 6 graines : au moins 3 caisses et 1 boîte aux lettres hors départ, loin des bords, sauts libres', () => {
  NIVEAUX_48.forEach((n) => GRAINES_PLANCHER.forEach((g) => {
    const niv = genererNiveau(n, g * 131 + n);
    const ctx = `niveau ${n} graine ${g}`;
    const caisses = niv.boites.filter((b) => b.bonus && !caisseDepart(b));
    const boites = niv.boites.filter((b) => b.recompense);
    assert.ok(caisses.length >= PLANCHER_CAISSES, `${ctx} : ${caisses.length} caisse(s) hors départ`);
    assert.ok(boites.length >= PLANCHER_BOITES, `${ctx} : aucune boîte aux lettres`);
    niv.boites.filter((b) => !caisseDepart(b)).forEach((b) => {
      const p = toitDe(niv, b);
      assert.ok(p && p.id !== 0 && !p.fragile && !p.bache && !p.etage && !p.calme && !p.mobile, `${ctx} : boîte mal placée`);
      assert.ok(b.x >= p.x + 60 && b.x + b.w <= p.x + p.w - 60, `${ctx} : boîte trop près du bord`);
    });
    // Aucune boîte ne gêne un saut obligatoire.
    const P = niv.plateformes;
    for (let i = 0; i + 1 < P.length; i += 1) {
      if (P[i + 1].gouttiere || P[i + 1].plongee) continue;
      etatsSortie(P[i]).forEach((a) => etatsEntree(P[i + 1]).forEach((b) => {
        assert.ok(simulerSaut(a, b, MARGE_SAUT, null, niv.boites), `${ctx} plateforme ${i} : saut gêné par une boîte`);
      }));
    }
  }));
});

// ---- Cadrage de la vue et départ sûr ----
const {
  cadrageVue, cibleCamera, LARGEUR_VUE_MIN, HAUTEUR_VUE_CIBLE, TROU_DEPART, SOL_ECRAN,
} = await import('../jeux/toits.js');

test('cadrage : téléphone en portrait, livreur en grand, minimums tenus sur écrans larges et petits', () => {
  // iPhone 16 Pro en portrait (zone de jeu ~330 x 580 points) : l'ancienne vue (300 unités) laissait un livreur de 33 points.
  const p = cadrageVue(330, 580);
  assert.ok(p.s * HAUTEUR >= 50, `livreur de ${p.s * HAUTEUR} points`);
  assert.ok(p.visH <= 340, `hauteur visible ${p.visH} : trop de ciel`);
  [[330, 580], [300, 420], [280, 640], [1000, 420], [740, 820], [2000, 900]].forEach(([l, h]) => {
    const v = cadrageVue(l, h);
    assert.ok(v.visW >= LARGEUR_VUE_MIN - 1e-6 && v.visH >= HAUTEUR_VUE_CIBLE - 1e-6, `${l}x${h} : ${v.visW} x ${v.visH}`);
    assert.ok(Math.abs(v.visW * v.s - l) < 1e-6 && Math.abs(v.visH * v.s - h) < 1e-6);
  });
  assert.equal(cadrageVue(0, 500), null);
});

test('caméra : regard devant le livreur, suit les étages, livreur toujours entier à l\'écran', () => {
  const v = { visW: LARGEUR_VUE_MIN, visH: HAUTEUR_VUE_CIBLE };
  const m = { longueur: 5000, joueur: nouveauJoueur(1000, 0) };
  const droite = cibleCamera(m, v, 1, 0);
  const gauche = cibleCamera(m, v, -1, 0);
  assert.ok(1000 - droite.x < v.visW * 0.35, 'course à droite : la vue s\'ouvre devant');
  assert.ok(1000 - gauche.x > v.visW * 0.6, 'course à gauche : la vue s\'ouvre devant');
  assert.equal(droite.y, 0);
  // Sur un étage à 200 : la caméra monte, le toit reste dans le tiers bas.
  m.joueur = nouveauJoueur(1000, 200);
  const haut = cibleCamera(m, v, 1, 200);
  const bas = haut.y - SOL_ECRAN;
  assert.ok(200 - bas > 60 && 200 - bas < v.visH * 0.4, `toit à ${200 - bas} du bas`);
  // Au sommet d'un saut maintenu ou d'un ressort : tête visible.
  m.joueur = nouveauJoueur(1000, 200 + SAUT_MESURE.hauteur + 120);
  const c = cibleCamera(m, v, 1, 200);
  assert.ok(m.joueur.y + HAUTEUR <= c.y - SOL_ECRAN + v.visH, 'tête coupée');
});

test('départ sûr : trottoir continu, premier trou court, premier toit fixe presque à niveau', () => {
  NIVEAUX.concat([16, 24, 33, 48]).forEach((n) => GRAINES.forEach((g) => {
    const niv = genererNiveau(n, g * 97 + n);
    const [d, p1] = niv.plateformes;
    const ctx = `niveau ${n} graine ${g}`;
    assert.ok(d.x + d.w - (niv.depart.x + LARGEUR) >= 200, `${ctx} : trottoir de départ trop court`);
    const trou = p1.x - (d.x + d.w);
    const maxi = n === 1 ? TROU_DEPART.min + 6 : TROU_DEPART.max;
    assert.ok(trou >= 0 && trou <= maxi + 0.5, `${ctx} : premier trou ${trou}`);
    assert.ok(!p1.flottante && !p1.mobile && !p1.fragile && !p1.gouttiere && !p1.plongee, `${ctx} : premier toit piégé`);
    assert.ok(Math.abs(p1.y - d.y) <= 24, `${ctx} : premier toit à ${p1.y}`);
    assert.ok(p1.w >= 200, `${ctx} : premier toit étroit`);
    assert.ok(!niv.geneurs.some((e) => e.x < p1.x + p1.w), `${ctx} : gêneur dans la zone de départ`);
    assert.ok(peutSauter(d, p1), `${ctx} : premier saut impossible`);
  }));
});

test('jamais de saut à l\'aveugle : au bord du toit, le toit d\'arrivée est à l\'écran (vue la plus étroite)', () => {
  const v = { visW: LARGEUR_VUE_MIN, visH: HAUTEUR_VUE_CIBLE };
  chaqueNiveau((niv, n, g) => {
    const P = niv.plateformes;
    for (let i = 0; i + 1 < P.length; i += 1) {
      if (P[i + 1].plongee) continue;
      etatsSortie(P[i]).forEach((a) => etatsEntree(P[i + 1]).forEach((b) => {
        const ctx = `niveau ${n} graine ${g} plateforme ${i}`;
        const m = { longueur: niv.longueur, joueur: nouveauJoueur(a.x + a.w - LARGEUR, hautDe(a)) };
        const cam = cibleCamera(m, v, 1, hautDe(a));
        // Bord proche du toit d'arrivée plus une largeur de livreur (où se poser), en largeur et en hauteur.
        assert.ok(b.x + LARGEUR <= cam.x + v.visW, `${ctx} : arrivée hors champ (${b.x + LARGEUR - cam.x - v.visW})`);
        const bas = cam.y - SOL_ECRAN;
        assert.ok(b.y >= bas && b.y <= bas + v.visH - HAUTEUR, `${ctx} : arrivée à ${b.y} hors champ vertical`);
      }));
    }
  });
});

test('niveau 1-1 : course à droite sans sauter, la chute vient au premier trou, visible dès le départ', () => {
  const m = creerMonde(1, {}, 3);
  const v = cadrageVue(330, 580);
  const [d, p1] = m.plateformes;
  const cam = cibleCamera(m, v, 1, 0);
  // Le bord du premier trou est vu depuis le départ, et l'autre bord dès les premiers pas.
  assert.ok(d.x + d.w <= cam.x + v.visW + 140, 'premier trou trop loin');
  m.joueur.x = d.x + d.w - LARGEUR - 30;
  const cam2 = cibleCamera(m, v, 1, 0);
  assert.ok(p1.x + 40 <= cam2.x + v.visW, 'autre bord du premier trou invisible');
});
