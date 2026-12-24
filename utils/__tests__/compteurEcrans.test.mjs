// node --test utils/__tests__/compteurEcrans.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { creerCompteurEcrans, ECRANS_KEY } from '../compteurEcrans.js';

const memoire = () => {
  const m = new Map();
  return {
    m,
    getItem: async k => (m.has(k) ? m.get(k) : null),
    setItem: async (k, v) => {
      m.set(k, v);
    },
  };
};
const attendre = ms => new Promise(r => setTimeout(r, ms));
const nav = {route: null, getCurrentRoute: () => nav.route};
const monter = () => {
  const s = memoire();
  const envois = [];
  const etat = {code: 204};
  global.fetch = async (url, o) => {
    envois.push({url, o});
    if (!etat.code) throw new Error('réseau');
    return {status: etat.code};
  };
  let cb;
  const c = creerCompteurEcrans({app: 'APP', url: 'https://t/x/', stockage: s});
  c.demarrerEcransUsage(
    {addEventListener: (_, f) => ((cb = f), {remove() {}})},
    nav,
  );
  const file = () =>
    JSON.parse(s.m.get(ECRANS_KEY) || '[]').map(x => `${x.g}:${x.n}`);
  const aller = async (name, key = name) => {
    nav.route = {name, key, params: {id: 7}};
    c.noterEcranCourant(nav);
    await attendre(300);
  };
  return {c, s, envois, etat, file, aller, app: e => cb(e)};
};

test('chaque ouverture comptée, même écran non recompté, conteneur ignoré', async () => {
  const x = monter();
  nav.route = {name: 'Conteneur', key: 'c'};
  x.c.noterEcranCourant(nav);
  await x.aller('Accueil');
  await x.aller('Accueil');
  await x.aller('Commandes');
  await x.aller('Accueil');
  assert.deepEqual(x.file(), ['ecran:Accueil', 'ecran:Commandes', 'ecran:Accueil']);
  await x.c.envoyerEcrans();
});

test('app quittée : dernier écran une fois, corps exact, sans jeton', async () => {
  const x = monter();
  await x.aller('Accueil', 'k');
  x.app('inactive');
  x.app('background');
  x.app('background');
  await attendre(50);
  assert.deepEqual(x.envois.length, 1);
  const {url, o} = x.envois[0];
  assert.deepEqual(url, 'https://t/x/');
  assert.deepEqual(o.credentials, 'omit');
  assert.deepEqual(Object.keys(o.headers), ['Content-Type']);
  assert.deepEqual(JSON.parse(o.body), {
    app: 'APP',
    events: [
      {g: 'ecran', n: 'Accueil'},
      {g: 'sortie', n: 'Accueil'},
    ],
  });
  assert.deepEqual(x.file(), []);
});

test('hors connexion : gardé, 50 au plus ; refusé : abandonné', async () => {
  const x = monter();
  for (let i = 0; i < 55; i++) x.c.noterEcran(i % 2 ? 'A' : 'B');
  x.c.noterEcran('a@b.fr');
  await attendre(50);
  assert.deepEqual(x.file().length, 50);
  x.etat.code = 0;
  await x.c.envoyerEcrans();
  assert.deepEqual(x.file().length, 50);
  x.etat.code = 400;
  await x.c.envoyerEcrans();
  assert.deepEqual(x.file(), []);
});

test('file pleine : un écran ouvert pendant un envoi n’est pas perdu', async () => {
  const x = monter();
  for (let i = 0; i < 50; i++) x.c.noterEcran(i % 2 ? 'A' : 'B');
  await attendre(50);
  const fetchDirect = global.fetch;
  global.fetch = async (...a) => {
    global.fetch = fetchDirect; // premier envoi seulement
    x.c.noterEcran('C');
    x.c.noterEcran('D');
    await attendre(50);
    return fetchDirect(...a);
  };
  await x.c.envoyerEcrans();
  assert.deepEqual(x.file(), ['ecran:C', 'ecran:D']);
});
