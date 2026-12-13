// node --experimental-detect-module --test utils/__tests__/jeuBasket.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  reglagesNiveau, tirIdeal, simulerTir, tirDepuisGeste, longueurPourVitesse, vitesseIdeale,
  projeter, creerPartie, enregistrerTir, niveauReussi, passerNiveau, etatSauvegarde, partieReprise,
  multiplicateur, enFeu, DUREE_NIVEAU, BONUS_PARFAIT_S, MULTI_MAX,
} from '../jeuBasket.js';

const NIVEAUX = Array.from({ length: 15 }, (_, i) => i + 1);

test('progression des niveaux : distance, panier mobile, vent, objectif', () => {
  const r = NIVEAUX.map((n) => reglagesNiveau(n));
  assert.ok(r[0].distance < r[1].distance && r[1].distance < r[2].distance, 'distance 1 à 3');
  [0, 1, 2].forEach((i) => { assert.equal(r[i].amplitude, 0); assert.equal(r[i].vent, 0); });
  [3, 4, 5].forEach((i) => { assert.ok(r[i].amplitude > 0); assert.equal(r[i].vent, 0); });
  r.slice(6).forEach((x) => {
    assert.ok(x.ventForce > 0 && x.vent !== 0, `vent au niveau ${x.niveau}`);
    assert.ok(x.periode < r[5].periode, 'panier plus rapide dès 7');
  });
  for (let i = 1; i < r.length; i += 1) {
    assert.ok(r[i].objectif >= r[i - 1].objectif);
    assert.ok(r[i].aide <= r[i - 1].aide);
  }
  assert.equal(reglagesNiveau(500).objectif, 12);
  r.forEach((x) => assert.equal(x.duree, DUREE_NIVEAU));
});

test('tir idéal = parfait à chaque niveau sans vent, au centre ou décalé', () => {
  NIVEAUX.forEach((n) => {
    const reg = { ...reglagesNiveau(n), vent: 0 };
    [0, reg.amplitude * 0.7].forEach((hx) => {
      const s = simulerTir(tirIdeal(reg, hx), reg, hx);
      assert.equal(s.issue, 'parfait', `niveau ${n}, hx ${hx}`);
    });
  });
});

test('le geste de la bonne longueur, droit vers le panier, donne un parfait', () => {
  [1, 2, 3].forEach((n) => {
    const reg = reglagesNiveau(n);
    const L = longueurPourVitesse(vitesseIdeale(reg.distance));
    const s = simulerTir(tirDepuisGeste({ dx: 0, dy: -L }, reg, 0), reg, 0);
    assert.equal(s.issue, 'parfait', `niveau ${n}`);
  });
});

test('trop court ou trop long : raté ; entre les deux : panier avec cercle ou planche', () => {
  const reg = reglagesNiveau(1);
  const v = tirIdeal(reg);
  const fois = (k) => ({ vx: v.vx * k, vy: v.vy * k, vz: v.vz * k });
  assert.equal(simulerTir(fois(0.85), reg).issue, 'rate');
  assert.equal(simulerTir(fois(1.2), reg).issue, 'rate');
  let touche = false;
  for (let k = 0.9; k <= 1.12; k += 0.002) {
    const s = simulerTir(fois(k), reg);
    if (s.issue === 'panier') { assert.ok(s.cercle || s.planche); touche = true; }
  }
  assert.ok(touche, 'au moins un panier non parfait');
});

test('grand angle de côté : raté ; le vent dévie le tir idéal', () => {
  const reg = reglagesNiveau(1);
  const L = longueurPourVitesse(vitesseIdeale(reg.distance));
  assert.equal(simulerTir(tirDepuisGeste({ dx: 0.2, dy: -L }, reg, 0), reg, 0).issue, 'rate');
  const venteux = reglagesNiveau(9);
  const calme = { ...venteux, vent: 0 };
  const avec = simulerTir(tirIdeal(calme), venteux);
  const sans = simulerTir(tirIdeal(calme), calme);
  assert.ok(Math.abs(avec.x - sans.x) > 0.3, `déviation ${avec.x - sans.x}`);
  assert.equal(Math.sign(avec.x - sans.x), venteux.ventSens);
});

test('glissement trop court : aucun tir', () => {
  assert.equal(tirDepuisGeste({ dx: 0, dy: -0.02 }, reglagesNiveau(1)), null);
  assert.equal(tirDepuisGeste({ dx: 0, dy: 0.3 }, reglagesNiveau(1)), null);
});

test('aide d angle seulement pour un panier fixe sans vent', () => {
  const geste = { dx: 0.01, dy: -0.25 };
  const angle = (v) => Math.atan2(v.vx, v.vz);
  const fixe = reglagesNiveau(1);
  assert.ok(Math.abs(angle(tirDepuisGeste(geste, fixe, 0)) - angle(tirDepuisGeste(geste, { ...fixe, aide: 0 }, 0))) > 1e-4);
  for (const niv of [4, 7]) {
    const reg = reglagesNiveau(niv);
    const ecart = angle(tirDepuisGeste(geste, reg, 0)) - angle(tirDepuisGeste(geste, { ...reg, aide: 0 }, 0));
    assert.ok(Math.abs(ecart) < 1e-9, `niveau ${niv} : ${ecart}`);
  }
});

test('parfaits d affilée : multiplicateur x2 à x5, feu à 3, +2 s, remise à x1', () => {
  const p = creerPartie(1);
  const pts = [1, 2, 3, 4, 5, 6].map(() => enregistrerTir(p, 'parfait'));
  assert.deepEqual(pts.map((x) => x.points), [3, 6, 9, 12, 15, 15]);
  assert.deepEqual(pts.map((x) => x.feu), [false, false, true, true, true, true]);
  pts.forEach((x) => assert.equal(x.bonusTemps, BONUS_PARFAIT_S));
  assert.equal(multiplicateur(50), MULTI_MAX);
  const panier = enregistrerTir(p, 'panier');
  assert.equal(panier.points, 2);
  assert.equal(panier.serie, 0);
  assert.equal(enregistrerTir(p, 'parfait').points, 3);
  const rate = enregistrerTir(p, 'rate');
  assert.equal(rate.points, 0);
  assert.equal(enregistrerTir(p, 'parfait').points, 3);
  assert.equal(enFeu(2), false);
  assert.equal(p.meilleureSerie, 6);
  assert.equal(p.score, 3 + 6 + 9 + 12 + 15 + 15 + 2 + 3 + 3);
});

test('objectif du niveau puis niveau suivant', () => {
  const p = creerPartie(1);
  const obj = reglagesNiveau(1).objectif;
  for (let i = 0; i < obj - 1; i += 1) enregistrerTir(p, 'panier');
  assert.equal(niveauReussi(p), false);
  enregistrerTir(p, 'parfait');
  assert.equal(niveauReussi(p), true);
  passerNiveau(p);
  assert.equal(p.niveau, 2);
  assert.equal(p.paniersNiveau, 0);
});

test('projection : panier plus loin = plus petit et plus haut', () => {
  const pres = projeter(0, 3.05, 3.5, 390, 750);
  const loin = projeter(0, 3.05, 6.5, 390, 750);
  assert.ok(loin.s < pres.s);
  assert.ok(loin.y < pres.y);
});

test('sauvegarde puis reprise', () => {
  const p = creerPartie(4);
  enregistrerTir(p, 'parfait');
  enregistrerTir(p, 'parfait');
  const etat = JSON.parse(JSON.stringify(etatSauvegarde(p, 12345)));
  const { partie, tempsRestant } = partieReprise(etat);
  assert.deepEqual(partie, p);
  assert.equal(tempsRestant, 12345);
  assert.equal(partieReprise({}).tempsRestant, DUREE_NIVEAU * 1000);
  assert.equal(partieReprise(null).partie.niveau, 1);
});

// Variété du 13/12/2026 (reprise d'AppUser, PR #11778) : graine de partie, formes du mouvement, cercle qui rétrécit.
const B = await import('../jeuBasket.js');

test('graine : niveaux 1 à 3 inchangés, ensuite mouvement, départ et distance propres à la partie', () => {
  for (let n = 1; n <= 3; n += 1) assert.deepEqual(reglagesNiveau(n, 123), reglagesNiveau(n));
  const suite = (g) => Array.from({ length: 12 }, (_, i) => {
    const r = reglagesNiveau(i + 4, g);
    return `${r.forme}:${r.dephasage.toFixed(3)}:${r.distance.toFixed(2)}`;
  }).join('|');
  assert.equal(suite(77), suite(77));
  assert.ok(new Set([1, 2, 3, 4, 5, 6].map(suite)).size >= 5);
  const formes = new Set();
  for (const g of [1, 2, 3, 4, 5, 6, 7, 8]) {
    for (let n = 4; n <= 40; n += 1) {
      const r = reglagesNiveau(n, g);
      const base = reglagesNiveau(n);
      formes.add(r.forme);
      assert.ok(B.FORMES_PANIER.includes(r.forme));
      assert.ok(r.dephasage >= 0 && r.dephasage < 1);
      assert.ok(Math.abs(r.distance - base.distance) <= 0.2 + 1e-9 && r.distance >= 4.3 && r.distance <= 6.5);
      // Objectif, temps, vent et amplitude inchangés : seule la façon de bouger change.
      ['objectif', 'duree', 'vent', 'amplitude', 'periode', 'rayon'].forEach((k) => assert.equal(r[k], base[k], `${k} niveau ${n}`));
    }
  }
  assert.equal(formes.size, 3);
});

test('formes du mouvement : toujours entre -1 et 1, saccade avec arrêts aux bords', () => {
  for (const f of B.FORMES_PANIER) {
    for (let p = 0; p <= 1; p += 0.01) assert.ok(Math.abs(B.formePanier(f, p)) <= 1 + 1e-9, `${f} ${p}`);
  }
  assert.equal(B.formePanier('saccade', 0.25), 1);
  assert.equal(B.formePanier('saccade', 0.2), 1);
  const r = reglagesNiveau(5, 9);
  for (let p = 0; p < 1; p += 0.05) assert.ok(Math.abs(B.xPanier(r, p)) <= r.amplitude + 1e-9);
});

test('cercle : même taille jusqu au niveau 7, puis rétrécit sans passer sous le minimum', () => {
  for (let n = 1; n <= 7; n += 1) assert.equal(reglagesNiveau(n).rayon, B.RAYON_CERCLE);
  assert.ok(reglagesNiveau(8).rayon < B.RAYON_CERCLE);
  for (let n = 9; n <= 60; n += 1) {
    assert.ok(reglagesNiveau(n).rayon <= reglagesNiveau(n - 1).rayon);
    assert.ok(reglagesNiveau(n).rayon >= B.RAYON_MINI);
  }
  assert.equal(reglagesNiveau(500).rayon, B.RAYON_MINI);
});

test('toujours faisable avec la graine : tir idéal parfait à chaque niveau, panier où qu il soit', () => {
  for (const g of [3, 99, 2024]) {
    for (let n = 1; n <= 30; n += 1) {
      const reg = { ...reglagesNiveau(n, g), vent: 0 };
      for (let p = 0; p < 1; p += 0.125) {
        const hx = B.xPanier(reg, p);
        assert.equal(simulerTir(tirIdeal(reg, hx), reg, hx).issue, 'parfait', `graine ${g} niveau ${n} phase ${p}`);
      }
    }
  }
});

test('graine gardée par la sauvegarde, nouvelle à chaque partie', () => {
  const p = creerPartie(6, 4242);
  assert.equal(p.graine, 4242);
  const { partie } = partieReprise(JSON.parse(JSON.stringify(etatSauvegarde(p, 9000))));
  assert.equal(partie.graine, 4242);
  assert.ok(partieReprise({ niveau: 2 }).partie.graine > 0);
  assert.ok(new Set(Array.from({ length: 5 }, () => creerPartie(1).graine)).size > 1);
});
