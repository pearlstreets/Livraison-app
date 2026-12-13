// node --experimental-detect-module --test utils/__tests__/jeuxFinPartie.test.mjs
/**
 * Fenêtres d'accueil et de fin des mini-jeux (utils/jeux/finPartie.js) :
 * place juste au-dessus, ligne du classement, textes choisis, compteur,
 * étoiles ; et présence des nouveaux textes dans les 13 langues.
 */
import test from 'node:test';
import assert from 'node:assert/strict';
import {
  scoreJusteDevant, ligneClassement, texteLigneClassement, dureeCompteur, etoilesFin, grouperMilliers,
  bruitsFin, delaiBadgeRecord, delaiEtoile,
} from '../jeux/finPartie.js';
import socle from '../../contexts/traductionsJeux/socle.js';
import hub from '../../contexts/traductionsJeux/hub.js';

const LANGUES = ['fr', 'en', 'es', 'zh', 'ar', 'de', 'nl', 'it', 'pt', 'ja', 'th', 'sv', 'ru'];
const t = (k, o) => (o ? `${k} ${JSON.stringify(o)}` : k);

test('score de la place juste au-dessus', () => {
  const liste = [{rang: 1, score: 900}, {rang: 2, score: 500}, {rang: 3, score: 420}];
  assert.equal(scoreJusteDevant(liste, 3), 500);
  assert.equal(scoreJusteDevant(liste, 2), 900);
  assert.equal(scoreJusteDevant(liste, 1), null);
  assert.equal(scoreJusteDevant(liste, 30), null); // hors du top
  assert.equal(scoreJusteDevant(null, 3), null);
  assert.equal(scoreJusteDevant([null, 'x'], 2), null);
});

test('ligne du classement : connecter, voir, premier, écart, rang', () => {
  assert.deepEqual(ligneClassement({rang: 4}, false), {type: 'connecter'});
  assert.deepEqual(ligneClassement(null, true), {type: 'voir'});
  assert.deepEqual(ligneClassement({rang: null, record: 300}, true), {type: 'voir'});
  assert.deepEqual(ligneClassement({rang: 1, record: 900}, true), {type: 'premier'});
  assert.deepEqual(ligneClassement({rang: 3, record: 420, devant: 500}, true), {type: 'ecart', rang: 3, n: 81});
  assert.deepEqual(ligneClassement({rang: 3, record: 420, devant: null}, true), {type: 'rang', rang: 3});
  // Égalité ou score abîmé : jamais d'écart négatif.
  assert.deepEqual(ligneClassement({rang: 3, record: 600, devant: 500}, true), {type: 'rang', rang: 3});
});

test('textes de la ligne du classement', () => {
  assert.equal(texteLigneClassement({type: 'connecter'}, t), 'jeuxFinConnecter');
  assert.equal(texteLigneClassement({type: 'voir'}, t), 'jeuxFinVoir');
  assert.equal(texteLigneClassement({type: 'premier'}, t), 'jeuxFinPremier');
  assert.equal(texteLigneClassement({type: 'rang', rang: 2}, t), 'jeuxFinRang {"rang":"jeuxRang {\\"n\\":2}"}');
  assert.equal(
    texteLigneClassement({type: 'ecart', rang: 12, n: 1500}, t),
    `jeuxFinEcart ${JSON.stringify({rang: 'jeuxRang {"n":12}', n: '1 500'})}`,
  );
  assert.equal(texteLigneClassement(undefined, t), 'jeuxFinVoir');
});

test('compteur, étoiles et milliers', () => {
  assert.equal(dureeCompteur(0), 0);
  assert.equal(dureeCompteur(-5), 0);
  assert.ok(dureeCompteur(5) < dureeCompteur(5000));
  assert.ok(dureeCompteur(8) < 400);
  assert.equal(dureeCompteur(1e12), 550);
  assert.equal(etoilesFin(null), null);
  assert.equal(etoilesFin(undefined), null);
  assert.equal(etoilesFin(5), 3);
  assert.equal(etoilesFin(-1), 0);
  assert.equal(etoilesFin(2), 2);
  assert.equal(grouperMilliers(1840), '1 840');
  assert.equal(grouperMilliers('abc'), '0');
});

test('fin de partie affichée en 0,8 s environ : étoiles, compteur et badge', () => {
  assert.deepEqual([0, 1, 2].map(delaiEtoile), [230, 320, 410]);
  assert.ok(delaiBadgeRecord(1e12) <= 630);
  assert.equal(delaiBadgeRecord(0), 80);
});

test('bruitages de fin : tic par étoile pleine, fanfare seulement si record et son actif', () => {
  const noms = o => bruitsFin(o).map(s => s.nom);
  assert.deepEqual(noms({score: 1500, etoiles: 2, record: true, sonActif: true}), ['etoile', 'etoile', 'nouveauRecord']);
  assert.deepEqual(noms({score: 820, etoiles: 3, record: false, sonActif: true}), ['etoile', 'etoile', 'etoile']);
  assert.deepEqual(noms({score: 1500, etoiles: null, record: true, sonActif: true}), ['nouveauRecord']);
  assert.deepEqual(bruitsFin({score: 1500, etoiles: 3, record: true, sonActif: false}), []);
  assert.deepEqual(bruitsFin(), []);
  const fanfare = bruitsFin({score: 1500, etoiles: 0, record: true, sonActif: true})[0];
  assert.equal(fanfare.delai, delaiBadgeRecord(1500));
  assert.ok(bruitsFin({score: 1e9, etoiles: 3, record: true, sonActif: true}).every(s => s.delai < 800));
});

test('nouveaux textes présents dans les 13 langues', () => {
  const cles = Object.keys(socle.fr).filter(k => /^jeux(Fin|Retour|Consigne)/.test(k));
  assert.equal(cles.length, 18);
  for (const l of LANGUES) {
    assert.ok(socle[l], `socle ${l}`);
    for (const k of cles) assert.ok(typeof socle[l][k] === 'string' && socle[l][k].trim(), `${l}.${k}`);
    assert.ok(socle[l].jeuxFinEcart.includes('{rang}') && socle[l].jeuxFinEcart.includes('{n}'), `${l} ecart`);
    assert.ok(socle[l].jeuxFinRang.includes('{rang}'), `${l} rang`);
    // Introduction du menu sur deux lignes.
    assert.equal(hub[l].jeuxIntro.split('\n').length, 2, `${l} intro`);
  }
});
