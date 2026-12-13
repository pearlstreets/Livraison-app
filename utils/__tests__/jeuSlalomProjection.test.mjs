// node --experimental-detect-module --test utils/__tests__/jeuSlalomProjection.test.mjs
/**
 * Rendu 3D du « Slalom urbain » (components/slalom/projection.js) : les
 * formes de base déformées tombent exactement sur les coins voulus, avec la
 * même composition que React Native (translate, rotate, skewX, scale autour
 * du centre), et les faces en perspective se raccordent sans trou.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';

// projection.js importe utils/jeux/slalom (sans extension, à la façon de
// Metro), qui importe AsyncStorage : sous node, l'extension est ajoutée et
// ce module React Native est remplacé par un faux stockage vide.
const FAUX_STOCKAGE = 'export default { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };';
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === '@react-native-async-storage/async-storage') {
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(FAUX_STOCKAGE)}) };
  }
  if (specifier.startsWith('.') && !/\\.[cm]?js$/.test(specifier)) return next(specifier + '.js', context);
  return next(specifier, context);
}`));

const { BASE, affine, quadVertical, quadHorizontal, paraMur, opaciteQuartier, nuance, matriceMur, matriceSol, murDe } = await import('../../components/slalom/projection.js');

/** Applique les transformations comme React Native : la première est la plus extérieure. */
function appliquer(t, x, y, bh = BASE) {
  let px = x - BASE / 2;
  let py = y - bh / 2;
  const v = k => Object.values(t[k])[0];
  const deg = s => parseFloat(s);
  for (let k = t.length - 1; k >= 0; k -= 1) {
    const cle = Object.keys(t[k])[0];
    if (cle === 'scaleX') px *= v(k);
    else if (cle === 'scaleY') py *= v(k);
    else if (cle === 'skewX') px += Math.tan(deg(v(k))) * py;
    else if (cle === 'rotate') {
      const a = deg(v(k));
      [px, py] = [px * Math.cos(a) - py * Math.sin(a), px * Math.sin(a) + py * Math.cos(a)];
    } else if (cle === 'translateX') px += v(k);
    else if (cle === 'translateY') py += v(k);
  }
  return [px + BASE / 2, py + bh / 2];
}

const pres = (a, b) => assert.ok(Math.hypot(a[0] - b[0], a[1] - b[1]) < 1e-6, `${a} ≠ ${b}`);

test('rectangle de base envoyé sur un parallélogramme quelconque', () => {
  const t = affine(true, 30, 40, 120, 10, 50, 140);
  pres(appliquer(t, 0, 0), [30, 40]);
  pres(appliquer(t, BASE, 0), [120, 10]);
  pres(appliquer(t, 0, BASE), [50, 140]);
  pres(appliquer(t, BASE, BASE), [140, 110]);
});

test('triangle de base envoyé sur un triangle quelconque, même retourné', () => {
  [[10, 20, 15, 90, 200, 60], [200, 20, 40, 30, 120, 180]].forEach(([a, b, c, d, e, f]) => {
    const t = affine(false, a, b, c, d, e, f);
    pres(appliquer(t, 0, 0), [a, b]);
    pres(appliquer(t, 0, BASE), [c, d]);
    pres(appliquer(t, BASE, BASE), [e, f]);
  });
  assert.equal(affine(false, 0, 0, 0, 0, 0, 0), null);
});

test('triangles fixes du décor (point de fuite vers le bas, mur vertical)', () => {
  // Chaussée : point de fuite, bas gauche, bas droit.
  const t = affine(false, 195, 210, 60, 700, 330, 700);
  pres(appliquer(t, 0, 0), [195, 210]);
  pres(appliquer(t, 0, BASE), [60, 700]);
  pres(appliquer(t, BASE, BASE), [330, 700]);
  // Mur : point de fuite, haut et bas d'un même bord vertical, hors écran.
  const m = affine(false, 195, 210, -1700, -2400, -1700, 2100);
  pres(appliquer(m, 0, BASE), [-1700, -2400]);
  pres(appliquer(m, BASE, BASE), [-1700, 2100]);
});

const g = { W: 390, H: 700, cx: 195, hy: 210, f: 364, camH: 7, recul: 7 };

test('flanc en perspective : coins exacts, triangle et parallélogramme jointifs', () => {
  const X = 1.2;
  const q = quadVertical(g, X, 2, 11, 0, 2.9, 0, 2.9);
  const sn = g.f / 9;
  const sf = g.f / 18;
  const xn = g.cx + X * sn;
  const xf = g.cx + X * sf;
  // Parallélogramme : bord haut exact, bord lointain entier.
  pres(appliquer(q.para, 0, 0), [xf, g.hy + (g.camH - 2.9) * sf]);
  pres(appliquer(q.para, BASE, 0), [xn, g.hy + (g.camH - 2.9) * sn]);
  pres(appliquer(q.para, 0, BASE), [xf, g.hy + g.camH * sf]);
  // Triangle : jusqu'au bas du bord proche.
  pres(appliquer(q.tri, 0, BASE), [xn, g.hy + g.camH * sn]);
});

test('toit en perspective : bord proche entier couvert', () => {
  const q = quadHorizontal(g, 1.1, 3.3, 0, 9, 2.9, 2.9);
  const sn = g.f / 7;
  const yN = g.hy + (g.camH - 2.9) * sn;
  pres(appliquer(q.para, 0, BASE), [g.cx + 1.1 * sn, yN]);
  pres(appliquer(q.tri, BASE, BASE), [g.cx + 3.3 * sn, yN]);
});

test('fondu des quartiers : une seule couche hors passage, somme cohérente au passage', () => {
  assert.deepEqual([0, 1, 2, 3].map(k => opaciteQuartier(k, 500, 1000, 4)), [1, 0, 0, 0]);
  assert.deepEqual([0, 1, 2, 3].map(k => opaciteQuartier(k, 1035, 1000, 4)), [1, 0.5, 0, 0]);
  assert.deepEqual([0, 1, 2, 3].map(k => opaciteQuartier(k, 4035, 1000, 4)), [1, 0, 0, 0.5]);
  assert.equal(nuance('#808080', 0.5), '#c0c0c0');
  assert.equal(nuance('#808080', -0.5), '#404040');
});

test('bande de façade (View de BASE x bh) : coins exacts, chaque rangée fuit vers le point de fuite', () => {
  const t = affine(true, 30, 40, 120, 10, 30, 52, 12);
  pres(appliquer(t, 0, 0, 12), [30, 40]);
  pres(appliquer(t, BASE, 0, 12), [120, 10]);
  pres(appliquer(t, 0, 12, 12), [30, 52]);
  // Rangées de fenêtres à différentes hauteurs d'un mur à droite : la ligne
  // du milieu de chaque bande passe par le point de fuite (cx, hy), au-dessus
  // comme au-dessous de la caméra.
  [[11.6, 12.96], [8.37, 9.85], [5.0, 6.48], [0.67, 3.5]].forEach(([yb, yh]) => {
    const bh = 11;
    const b = paraMur(g, 6.4, 12, 14.7, yb, yh, bh);
    const [x1, y1] = appliquer(b, 0, bh / 2, bh);
    const [x2, y2] = appliquer(b, BASE, bh / 2, bh);
    const yFuite = y1 + ((y2 - y1) * (g.cx - x1)) / (x2 - x1);
    assert.ok(Math.abs(yFuite - g.hy) < 1e-6);
    // Bord loin vertical, hauteur fidèle à la vraie hauteur à mi-longueur (à 6 % près).
    const [xa, ya] = appliquer(b, 0, 0, bh);
    const [xb, yb2] = appliquer(b, 0, bh, bh);
    assert.ok(Math.abs(xa - xb) < 1e-6);
    const vraie = ((yh - yb) * g.f) / (13.35 + g.recul);
    assert.ok(Math.abs(yb2 - ya - vraie) / vraie < 0.06);
  });
});

// Feuilles en perspective (iOS) : la matrice 4x4 posée autour du centre de la
// vue envoie chaque point de la feuille exactement sur sa projection.
/** Point (px, py) d'une vue ww x hh posée en (0, 0), transformé comme Core Animation (autour du centre). */
function appliquerMatrice(matrice, ww, hh, px, py) {
  const m = matrice[0].matrix;
  const vx = px - ww / 2;
  const vy = py - hh / 2;
  const w = vx * m[3] + vy * m[7] + m[15];
  return [ww / 2 + (vx * m[0] + vy * m[4] + m[12]) / w, hh / 2 + (vx * m[1] + vy * m[5] + m[13]) / w];
}

// Géométrie de components/SceneSlalom3D.js (geometrie(400, 720)), sans React Native.
function geoTest(W, H) {
  const s0 = (0.88 * W) / (3 * 2.2);
  const hy = Math.round(H * 0.3);
  return { W, H, cx: W / 2, hy, f: s0 * 7, camH: (H * 0.82 - hy) / s0, recul: 7 };
}

test('feuille de mur : chaque point tombe sur sa projection, motif de 81 m', () => {
  const g = geoTest(400, 720);
  const projete = (X, Y, z) => {
    const s = g.f / (z + g.recul);
    return [g.cx + X * s, g.hy + (g.camH - Y) * s];
  };
  for (const cote of [-1, 1]) {
    const mur = murDe(cote, { periode: 3, nb: 27, long: 2.7, derriere: 6, kz: BASE / 2.7 });
    assert.equal(mur.periode, 81);
    const X = cote * (6.4 - 0.02);
    const M = matriceMur(g, X, 13.9, mur, BASE / 13.5);
    for (const [px, py] of [[0, 0], [mur.ww, 100], [mur.ww * 0.5, 30], [mur.ww * 0.93, 77], [123, 64]]) {
      const z = mur.zMax - (px / 100) * 2.7;
      const y = 13.9 - (py / 100) * 13.5;
      const [ex, ey] = projete(X, y, z);
      const [ax, ay] = appliquerMatrice(M, mur.ww, 100, px, py);
      assert.ok(Math.abs(ax - ex) < 1e-6 * Math.max(1, Math.abs(ex)), `x ${ax} != ${ex}`);
      assert.ok(Math.abs(ay - ey) < 1e-6 * Math.max(1, Math.abs(ey)), `y ${ay} != ${ey}`);
    }
  }
});

test('feuille de chaussée : chaque point tombe sur sa projection', () => {
  const g = geoTest(400, 720);
  const kx = 10 / 0.12;
  const kz = 100 / 2.6;
  const sol = { ww: 2 * 1.3 * kx, hh: (79 + 6) * kz, kx, kz, x: 1.3, loin: 79 };
  const M = matriceSol(g, sol);
  for (const [px, py] of [[0, 0], [sol.ww, sol.hh], [sol.ww / 2, sol.hh * 0.9], [40, 1200]]) {
    const z = sol.loin - py / sol.kz;
    const s = g.f / (z + g.recul);
    const ex = g.cx + (px / sol.kx - sol.x) * s;
    const ey = g.hy + g.camH * s;
    const [ax, ay] = appliquerMatrice(M, sol.ww, sol.hh, px, py);
    assert.ok(Math.abs(ax - ex) < 1e-6 * Math.max(1, Math.abs(ex)));
    assert.ok(Math.abs(ay - ey) < 1e-6 * Math.max(1, Math.abs(ey)));
  }
});
