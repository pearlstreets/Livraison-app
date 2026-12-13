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

const { BASE, affine, quadVertical, quadHorizontal, opaciteQuartier, nuance } = await import('../../components/slalom/projection.js');

/** Applique les transformations comme React Native : la première est la plus extérieure. */
function appliquer(t, x, y) {
  let px = x - BASE / 2;
  let py = y - BASE / 2;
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
  return [px + BASE / 2, py + BASE / 2];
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
