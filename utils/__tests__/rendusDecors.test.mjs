// node --experimental-detect-module --test utils/__tests__/rendusDecors.test.mjs
//
// Aucun obstacle invisible : chaque type d'objet que les moteurs « Drone
// express » et « Livraison au sommet » créent doit figurer dans
// utils/jeux/rendusDecors.js ET avoir son marqueur `@rendu <clé>` dans le
// fichier qui le dessine (décor ou écran).
import test from 'node:test';
import assert from 'node:assert/strict';
import { register } from 'node:module';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const FAUX_STOCKAGE = 'export default { getItem: async () => null, setItem: async () => {}, removeItem: async () => {} };';
const FAUX_COMMUN = [
  'export function cleSauvegardeJeu(jeu, idUser) { const s = idUser != null && idUser !== "" ? String(idUser) : "local"; return "USER_JEU_" + String(jeu).toUpperCase() + "_V1_" + s; }',
  'export function entierJeu(x, min = 0) { const n = Math.floor(Number(x)); return Number.isFinite(n) && n >= min ? n : min; }',
].join('\n');
register('data:text/javascript,' + encodeURIComponent(`
export async function resolve(specifier, context, next) {
  if (specifier === '@react-native-async-storage/async-storage') {
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(FAUX_STOCKAGE)}) };
  }
  const parent = String(context.parentURL || '');
  if (specifier === './commun' && (parent.endsWith('/utils/jeux/drone.js') || parent.endsWith('/utils/jeux/sommet.js'))) {
    return { shortCircuit: true, url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(FAUX_COMMUN)}) };
  }
  return next(specifier, context);
}`));

const D = await import('../jeux/drone.js');
const S = await import('../jeux/sommet.js');
const { RENDUS_DRONE, RENDUS_SOMMET } = await import('../jeux/rendusDecors.js');

const RACINE = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const source = (f) => readFileSync(join(RACINE, f), 'utf8');

function marqueursPresents(rendus, groupes) {
  for (const g of groupes) {
    const fichier = rendus.fichiers[g];
    assert.ok(fichier, `fichier du groupe ${g}`);
    const texte = source(fichier);
    for (const cle of rendus[g]) {
      assert.ok(
        new RegExp(`@rendu ${cle}\\b`).test(texte),
        `${g} « ${cle} » sans dessin (@rendu ${cle}) dans ${fichier}`,
      );
    }
  }
}

function inclus(vus, liste, quoi) {
  for (const v of vus) assert.ok(liste.includes(v), `${quoi} « ${v} » créé par le moteur mais absent de rendusDecors.js`);
}

test('Drone : chaque type créé par le moteur a un dessin', () => {
  const hauts = new Set();
  const options = new Set();
  const bonus = new Set();
  const annonces = new Set();
  for (const graine of [1, 7, 42, 999, 31337]) {
    const m = D.creerMonde(420, graine);
    for (let i = 0; i < 1500; i += 1) {
      const o = D.nouvelObstacle(m);
      hauts.add(o.haut);
      for (const k of RENDUS_DRONE.options) if (o[k]) options.add(k);
      if (o.bonus) bonus.add(o.bonus);
      if (o.annonce) annonces.add(o.annonce);
      if (o.vent) annonces.add('vent');
      // Le moteur ajoute des propriétés : toute nouvelle option visible doit être listée.
      if (m.obstacles.length > 6) {
        m.obstacles.shift();
        m.passes += 1;
      }
    }
  }
  inclus(hauts, RENDUS_DRONE.hauts, 'haut');
  inclus(bonus, RENDUS_DRONE.bonus, 'bonus');
  inclus(annonces, RENDUS_DRONE.annonces, 'annonce');
  // Tous les motifs annoncés par le moteur, et les nouveautés (portes, couloir, vent, pluie de colis), sortent bien.
  for (const k of D.MOTIFS_ANNONCES) assert.ok(RENDUS_DRONE.annonces.includes(k), `annonce ${k}`);
  for (const k of ['porte', 'couloir', 'vent', 'colis']) assert.ok(options.has(k), `option ${k} jamais créée`);
  inclus(D.TYPES_HAUT, RENDUS_DRONE.hauts, 'haut');
  inclus(D.BONUS, RENDUS_DRONE.bonus, 'bonus');
  marqueursPresents(RENDUS_DRONE, ['hauts', 'options', 'bonus', 'annonces']);
});

test('Sommet : chaque type créé par le moteur a un dessin', () => {
  const types = new Set();
  const options = new Set();
  const bonus = new Set();
  const motifs = new Set();
  for (const graine of [1, 7, 42, 999, 31337]) {
    const e = S.partieNeuve(640, graine);
    for (const k of RENDUS_SOMMET.geneurs) assert.ok(k in e, `liste ${k} absente du monde`);
    S.genererJusqua(e, 40000);
    for (const p of e.plateformes) {
      types.add(p.type);
      for (const k of RENDUS_SOMMET.options) if (p[k]) options.add(k);
    }
    for (const b of e.bonusListe) bonus.add(b.type);
    for (const g of e.segments || []) if (g.nom !== 'libre') motifs.add(g.nom);
  }
  inclus(types, RENDUS_SOMMET.plateformes, 'plateforme');
  inclus(bonus, RENDUS_SOMMET.bonus, 'bonus');
  inclus(motifs, RENDUS_SOMMET.annonces, 'motif');
  inclus(S.TYPES_BONUS, RENDUS_SOMMET.bonus, 'bonus');
  inclus(Object.keys(S.LARGEURS), RENDUS_SOMMET.plateformes, 'plateforme');
  inclus(S.NOMS_MOTIFS.filter((k) => k !== 'libre'), RENDUS_SOMMET.annonces, 'motif');
  for (const k of ['volet', 'nacelle', 'store']) assert.ok(types.has(k), `plateforme ${k} jamais créée`);
  assert.ok(options.has('mobile'), 'balcon mobile jamais créé');
  marqueursPresents(RENDUS_SOMMET, ['plateformes', 'options', 'bonus', 'geneurs', 'annonces']);
});

test('Sommet : un volet est dessiné à sa largeur de collision à chaque instant', () => {
  const e = S.partieNeuve(640, 42);
  S.genererJusqua(e, 40000);
  const volet = e.plateformes.find((p) => p.type === 'volet');
  assert.ok(volet, 'volet créé');
  // Le décor reçoit x et l de la plateforme (pas de largeur propre) : vérifie que le moteur les tient à jour.
  const avant = volet.l;
  for (let i = 0; i < 30; i += 1) S.avancer(e, 1 / 60, 0);
  const v = e.plateformes.find((p) => p.id === volet.id);
  if (v) {
    assert.ok(v.l >= S.VOLET_L_MIN - 1e-9 && v.l <= S.VOLET_L_MAX + 1e-9);
    assert.ok(Math.abs(v.x + v.l / 2 - v.cx) < 1e-6, 'volet centré sur cx');
    assert.notEqual(v.l, avant);
  }
});
