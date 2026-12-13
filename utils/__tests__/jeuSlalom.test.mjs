// node --experimental-detect-module --test utils/__tests__/jeuSlalom.test.mjs
/**
 * Mini-jeu « Slalom urbain » (utils/jeux/slalom.js, logique pure) : courbe de
 * difficulté plus raide niveau après niveau, variété des rangées, et parcours
 * toujours faisable (une voie franchissable et tolérante, écart minimal tenu,
 * changement de voie possible à temps), sur plusieurs graines. Tramways
 * Pearl Streets (rames garées avec rampe, rames en face), quartiers tous les
 * 1 km et vitesse qui monte jusqu'à 10 km.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// utils/jeux/slalom.js importe AsyncStorage (sauvegarde de partie) : sous
// node, ce module React Native est remplacé par un faux stockage vide ; les
// imports sans extension (à la façon de Metro, components/slalom/projection.js)
// reçoivent leur .js.
const FAUX_STOCKAGE = 'export default { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };';
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === '@react-native-async-storage/async-storage') {
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(FAUX_STOCKAGE)}) };
  }
  if (specifier.startsWith('.') && !/\\.[cm]?js$/.test(specifier)) return next(specifier + '.js', context);
  return next(specifier, context);
}`));

const {
  vitessePour, difficulte, pression, niveauPour, creerGenerateur, genererRangee, rangeeSure,
  rangeeFranchissable, toutesRangees, ECART_MIN, VMAX, RATIO_MAX, VITESSE_VOIE, OBSTACLES,
  LONGUEUR_NIVEAU, nouvelleCourse, reprendreCourse, instantaneCourse,
  VMAX_FIN, BLOQUANTS, zones, tempsPour, quartierPour, QUARTIERS, LONGUEUR_QUARTIER, avancer, sauter,
  LONGUEUR_TRAM, collisions,
} = await import('../jeux/slalom.js');

const GRAINES = [1, 7, 42, 1234, 99991, 2026111, 31337, 555];
const FIN = 9 * LONGUEUR_NIVEAU; // jusqu'au bout du niveau 9

/** Rangées générées jusqu'à FIN : motif final, vitesse, écart en temps, longueur. */
function rangees(graine) {
  const gen = creerGenerateur(graine);
  const liste = [];
  while (gen.z < FIN) {
    const z = gen.z;
    const reserve = gen.reserve.slice();
    const sortie = [];
    genererRangee(gen, sortie);
    const obs = sortie.filter(o => o.genre === 'obstacle');
    // Une rame garée occupe sa voie au-delà de la rangée (« occupe » dans les
    // rangées suivantes) : elle ne compte pas dans la longueur à dépasser.
    const longueur = obs.reduce(
      (m, o) => (o.type === 'tram' && !o.r ? m : Math.max(m, o.z - z + (o.r ? o.longueur / (1 + o.r) : o.longueur))),
      0,
    );
    liste.push({ z, reserve, motif: gen.dernier, v: vitessePour(z), espace: gen.z - z, longueur, obs });
  }
  return liste;
}

const parNiveau = GRAINES.map(rangees);

function moyenneNiveau(n, f) {
  const vals = [];
  parNiveau.forEach(l => l.forEach(r => niveauPour(r.z) === n && vals.push(f(r))));
  return vals.reduce((s, x) => s + x, 0) / vals.length;
}

// Charge : voies occupées (obstacle ou véhicule en face) par seconde de
// course, pondérée par la vitesse (moins de temps pour réagir).
const charge = r => (r.motif.filter((m, i) => m !== 'libre' || r.reserve[i] > r.z).length / (r.espace / r.v)) * (r.v / VMAX);

test('vitesse, difficulté et pression ne baissent jamais, bornées', () => {
  let av = 0;
  for (let d = 0; d <= 8000; d += 25) {
    assert.ok(vitessePour(d) >= av);
    av = vitessePour(d);
    assert.ok(av <= (d <= 4000 ? VMAX : VMAX_FIN));
    assert.ok(difficulte(d) >= difficulte(Math.max(0, d - 25)));
    assert.ok(pression(d) >= pression(Math.max(0, d - 25)));
  }
  assert.equal(difficulte(1300), 1); // motifs de base tous ouverts au niveau 3
  assert.equal(pression(4000), 1); // pression maximale au niveau 9
  assert.equal(niveauPour(0), 1);
  assert.equal(niveauPour(4000), 9);
});

test('chaque niveau est plus chargé que le précédent (1 à 9)', () => {
  const charges = [];
  for (let n = 1; n <= 9; n += 1) charges.push(moyenneNiveau(n, charge));
  for (let n = 1; n < charges.length; n += 1) assert.ok(charges[n] > charges[n - 1], `niveau ${n + 1}`);
  // Le niveau 9 est bien plus dur que le niveau 1.
  assert.ok(charges[8] > 2.5 * charges[0]);
});

test('variété : nouvelles rangées à chaque niveau, peu de répétition', () => {
  const vues = new Set();
  for (let n = 1; n <= 9; n += 1) {
    const ici = new Set();
    parNiveau.forEach(l => l.forEach(r => niveauPour(r.z) === n && ici.add(r.motif.join())));
    const nouvelles = [...ici].filter(k => !vues.has(k));
    if (n >= 2) assert.ok(nouvelles.length > 0, `niveau ${n}`);
    ici.forEach(k => vues.add(k));
  }
  parNiveau.forEach(l => {
    let memes = 0;
    for (let i = 1; i < l.length; i += 1) if (l[i].motif.join() === l[i - 1].motif.join() && l[i].motif.some(m => m !== 'libre')) memes += 1;
    assert.ok(memes / l.length < 0.05);
  });
});

test('chaque rangée prévue garde une voie franchissable et tolérante', () => {
  toutesRangees().forEach(m => {
    assert.equal(rangeeFranchissable(m), true);
    assert.equal(rangeeSure(m), true);
  });
});

GRAINES.forEach(graine => {
  test(`graine ${graine} : écarts, véhicules et changements de voie tenables`, () => {
    const l = rangees(graine);
    let voies = [0, 1, 2]; // voies où le coureur peut être après la rangée d'avant
    let tempsAvant = Infinity;
    l.forEach(r => {
      assert.equal(rangeeFranchissable(r.motif), true);
      assert.equal(rangeeSure(r.motif), true);
      assert.ok(r.espace - r.longueur >= r.v * ECART_MIN - 1e-6);
      r.obs.forEach(o => assert.ok((o.r || 0) <= RATIO_MAX));
      // Voies sûres de la rangée, atteignables à temps depuis la rangée d'avant.
      const sures = [0, 1, 2].filter(v => rangeeSure([r.motif[v]]));
      const atteintes = sures.filter(v => voies.some(a => Math.abs(a - v) / VITESSE_VOIE <= tempsAvant));
      assert.ok(atteintes.length > 0, `z ${r.z}`);
      voies = [0, 1, 2].filter(v => !BLOQUANTS.includes(r.motif[v]));
      tempsAvant = (r.espace - r.longueur) / r.v;
    });
  });
});

test('les obstacles fixes restent ceux du décor existant', () => {
  parNiveau.forEach(l => l.forEach(r => r.obs.forEach(o => assert.ok(OBSTACLES[o.type]))));
});

test('reprise inchangée : même parcours après reprise', () => {
  const e = nouvelleCourse(4242);
  e.d = 2600;
  const c = instantaneCourse(e);
  const a = reprendreCourse(c);
  const b = reprendreCourse(c);
  assert.deepEqual(a.objets.map(o => [o.id, o.type, o.voie, o.z]), b.objets.map(o => [o.id, o.type, o.voie, o.z]));
  assert.equal(a.d, 2600);
});

// Tramways Pearl Streets ---------------------------------------------------

const toutes = parNiveau.flat();

test('tram : rames garées dès le niveau 1, rames en face seulement à partir du niveau 3', () => {
  const garees = toutes.filter(r => r.obs.some(o => o.type === 'tram' && !o.r));
  const enFace = toutes.filter(r => r.obs.some(o => o.type === 'tram' && o.r > 0));
  const rampes = toutes.filter(r => r.obs.some(o => o.type === 'rampeTram'));
  assert.ok(garees.length > 20);
  assert.ok(rampes.length > 10);
  assert.ok(enFace.length > 10);
  assert.equal(garees.some(r => niveauPour(r.z) <= 2), true);
  enFace.forEach(r => assert.ok(r.z > 1000));
});

test("tram : voitures d'une rame bout à bout (on court sur tout le toit), rampe collée à la première", () => {
  toutes.forEach(r => {
    const rames = {};
    r.obs.filter(o => o.type === 'tram').forEach(o => (rames[o.voie] = rames[o.voie] || []).push(o));
    Object.values(rames).forEach(l => {
      assert.ok(l.length >= 2);
      assert.ok(l.length <= 4);
      for (let k = 1; k < l.length; k += 1) {
        // Distance devant le coureur : la voiture k commence où finit la k-1.
        const d = r.z - 50;
        const za = (l[k - 1].z - d) * (1 + l[k - 1].r) + LONGUEUR_TRAM;
        const zb = (l[k].z - d) * (1 + l[k].r);
        assert.ok(Math.abs(za - zb) < 1e-6);
      }
      const rampe = r.obs.find(o => o.type === 'rampeTram' && o.voie === l[0].voie);
      if (rampe) assert.ok(Math.abs(rampe.z + OBSTACLES.rampeTram.longueur - l[0].z) < 1e-6);
    });
  });
});

test("tram : à côté d'une rame garée, chaque groupe de voies garde une voie tolérante", () => {
  let vues = 0;
  toutes.forEach(r => {
    if (!r.motif.includes('occupe')) return;
    vues += 1;
    assert.equal(r.motif.includes('voitureTraverse') || r.motif.includes('mamie') || r.motif.includes('passant'), false);
    zones(r.motif).forEach(z => assert.equal(z.some(v => rangeeSure([r.motif[v]])), true));
  });
  assert.ok(vues > 20);
});

test('tram : après une rame garée, sa voie reste libre le temps de descendre du toit', () => {
  GRAINES.forEach(graine => {
    const l = rangees(graine);
    l.forEach(r => {
      r.obs.filter(o => o.type === 'tram' && !o.r && o.wagon === o.wagons - 1).forEach(der => {
        const fin = der.z + LONGUEUR_TRAM;
        l.forEach(s => {
          if (s.z >= fin && s.z < fin + s.v * ECART_MIN) assert.equal(s.motif[der.voie], 'libre');
        });
      });
    });
  });
});

test('tram : on monte par la rampe et on court sur le toit sans choc', () => {
  const e = nouvelleCourse(3);
  e.d = 100;
  e.objets = [
    { id: 1, genre: 'obstacle', type: 'rampeTram', voie: 1, z: 104, r: 0, ...OBSTACLES.rampeTram },
    { id: 2, genre: 'obstacle', type: 'tram', voie: 1, z: 104 + OBSTACLES.rampeTram.longueur, r: 0, ...OBSTACLES.tram },
    { id: 3, genre: 'obstacle', type: 'tram', voie: 1, z: 104 + OBSTACLES.rampeTram.longueur + LONGUEUR_TRAM, r: 0, ...OBSTACLES.tram },
  ];
  e.gen.z = 1e9; // rien d'autre
  let haut = 0;
  for (let i = 0; i < 70 && !e.fini; i += 1) {
    const ev = avancer(e, 1 / 60);
    assert.equal(ev.choc, false);
    if (e.d > 110 && e.d < 125) haut = Math.max(haut, e.y);
  }
  assert.equal(e.chocs, 0);
  assert.ok(Math.abs(haut - OBSTACLES.tram.h) < 0.05);
});

test("tram : un saut ordinaire ne suffit pas pour une voiture, le choc arrive", () => {
  const e = nouvelleCourse(3);
  e.d = 100;
  e.objets = [{ id: 2, genre: 'obstacle', type: 'tram', voie: 1, z: 103, r: 0, ...OBSTACLES.tram }];
  e.gen.z = 1e9;
  sauter(e);
  let choc = false;
  for (let i = 0; i < 40; i += 1) choc = avancer(e, 1 / 60).choc || choc;
  assert.equal(choc, true);
  assert.ok(collisions);
});

// Quartiers et minutes -----------------------------------------------------

test("quartiers : le décor change tous les 1 km, dans l'ordre, puis recommence", () => {
  assert.deepEqual(QUARTIERS, ['commerce', 'port', 'parc', 'nuit']);
  assert.equal(quartierPour(0).i, 0);
  assert.equal(quartierPour(LONGUEUR_QUARTIER - 1).i, 0);
  assert.equal(quartierPour(LONGUEUR_QUARTIER).i, 1);
  assert.equal(quartierPour(3.5 * LONGUEUR_QUARTIER).i, 3);
  assert.equal(quartierPour(4 * LONGUEUR_QUARTIER).i, 0);
  assert.equal(quartierPour(4 * LONGUEUR_QUARTIER).n, 4);
});

test("quartiers : avancer annonce l'entrée dans un nouveau quartier", () => {
  const e = nouvelleCourse(5);
  e.d = LONGUEUR_QUARTIER - 0.1;
  e.objets = [];
  e.gen.z = 1e9;
  const ev = avancer(e, 1 / 30);
  assert.equal(ev.quartier, 'port');
  assert.equal(avancer(e, 1 / 30).quartier, null);
});

test('temps de jeu : intégrale exacte de 1 / vitesse, aussi au-delà de 4 km', () => {
  let t = 0;
  const pas = 0.5;
  for (let d = 0; d < 12000; d += pas) t += pas / vitessePour(d + pas / 2);
  assert.ok(Math.abs(t - tempsPour(12000)) < 0.01);
});

test('chaque minute est plus dure que la précédente (6 premières minutes)', () => {
  // Distance atteinte au bout de chaque minute.
  const bornes = [0];
  let d = 0;
  for (let m = 1; m <= 6; m += 1) {
    while (tempsPour(d) < 60 * m) d += 1;
    bornes.push(d);
  }
  const parMinute = [];
  for (let m = 0; m < 6; m += 1) {
    const vals = [];
    parNiveau.forEach(l => l.forEach(r => r.z >= bornes[m] && r.z < bornes[m + 1] && vals.push(charge(r))));
    const v = vitessePour(bornes[m + 1]);
    parMinute.push({ charge: vals.length ? vals.reduce((s, x) => s + x, 0) / vals.length : null, v });
  }
  for (let m = 1; m < 6; m += 1) assert.ok(parMinute[m].v > parMinute[m - 1].v);
  // Les minutes mesurées par le parcours généré (jusqu'au niveau 9) se chargent aussi.
  for (let m = 1; m < 3; m += 1) assert.ok(parMinute[m].charge > parMinute[m - 1].charge);
});

// Départ équitable -------------------------------------------------------

const S = await import('../jeux/slalom.js');
const { visibilite } = await import('../../components/slalom/projection.js');
const SIMPLES = ['plot', 'barriere', 'voiture', 'mamie'];
const GRAINES_DEPART = Array.from({ length: 300 }, (_, i) => i * 7919 + 3);

test('100 premiers mètres sans aucun obstacle, puis des rangées simples', () => {
  GRAINES_DEPART.forEach(g => {
    const gen = creerGenerateur(g);
    const sortie = [];
    while (gen.z < S.DEPART + 60) genererRangee(gen, sortie);
    const obs = sortie.filter(o => o.genre === 'obstacle');
    obs.forEach(o => assert.ok(o.z >= 100, `graine ${g} : obstacle à ${o.z} m`));
    // Première rangée après l'échauffement : un seul obstacle simple.
    const premiere = obs.filter(o => o.z === obs[0].z);
    assert.equal(premiere.length, 1);
    assert.ok(SIMPLES.includes(premiere[0].type), premiere[0].type);
  });
});

test('sans toucher, ou avec un balayage tout de suite : aucun choc pendant l\'échauffement (au moins 3 s)', () => {
  GRAINES_DEPART.forEach(g => {
    [0, -1, 1].forEach(sens => {
      const e = nouvelleCourse(g);
      if (sens) S.changerVoie(e, sens);
      let choc = false;
      while (e.d < S.DEPART - 1) {
        const ev = avancer(e, 1 / 60);
        if (ev.choc || ev.fin || ev.casqueAbsorbe) choc = true;
      }
      assert.equal(choc, false);
      assert.equal(e.chocs, 0);
      assert.equal(e.police, 0);
      assert.ok(e.t > 3);
    });
  });
});

test('un choc vient toujours d\'un obstacle dessiné, dans la voie et à la hauteur du coureur', () => {
  let vus = 0;
  GRAINES_DEPART.slice(0, 80).forEach(g => {
    const e = nouvelleCourse(g);
    let k = 0;
    while (!e.fini && e.d < 900) {
      k += 1;
      // Un balayage de temps en temps, pour croiser aussi les obstacles des autres voies.
      if (k % 47 === 0) S.changerVoie(e, k % 94 === 0 ? -1 : 1);
      const avant = e.objets;
      const ev = avancer(e, 1 / 60);
      if (!ev.choc && !ev.arrete) continue;
      const touche = e.objets.find(o => o.ej && avant.some(a => a.id === o.id && !a.ej)) || null;
      // Déjà dans la liste dessinée avant le choc.
      assert.notEqual(touche, null);
      vus += 1;
      const zr = S.zRelatif(touche, e.d);
      assert.ok(visibilite(zr, zr + touche.longueur) > 0);
      assert.ok(zr < S.DEMI_JOUEUR + 0.3);
      assert.ok(zr + touche.longueur > -S.DEMI_JOUEUR - 0.3);
      const x = touche.mobile ? S.xMobile(touche, e.d) : touche.voie;
      const tolerance = touche.mobile ? (touche.demi + S.DEMI_LARGE_JOUEUR) / S.LARGEUR_VOIE + 0.05 : 0.51;
      assert.ok(Math.abs(x - e.x) < tolerance);
    }
  });
  assert.ok(vus > 80, `${vus} chocs vus`);
});
