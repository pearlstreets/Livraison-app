// node --experimental-detect-module --test lib/__tests__/accesLogement.test.mjs (Node 20 ; option inutile dès Node 22)
import test from 'node:test';
import assert from 'node:assert/strict';
import { lignesAccesLogement } from '../accesLogement.js';

const t = (k) => k;

test('aucun accès (pool, course annulée) : aucune ligne', () => {
  assert.deepEqual(lignesAccesLogement({ access: null }, t), []);
  assert.deepEqual(lignesAccesLogement({}, t), []);
  assert.deepEqual(lignesAccesLogement(null, t), []);
});

test('valeurs vides ignorées, code d\'entrée en premier et mis en avant', () => {
  const l = lignesAccesLogement({ access: {
    floor: 3, elevator: false, door_code: ' 12A34 ', building: 'B', apartment: '', intercom: '  ', delivery_instructions: '',
  } }, t);
  assert.deepEqual(l.map((x) => x.cle), ['code', 'etage', 'ascenseur', 'batiment']);
  assert.equal(l[0].valeur, '\u206612A34\u2069');
  assert.equal(l[3].valeur, '\u2066B\u2069');
  assert.equal(l[0].important, true);
  assert.equal(l[1].valeur, '3');
  assert.equal(l[2].valeur, 'accesAscenseurNon');
});

test('étage 0 = rez-de-chaussée, étage et ascenseur inconnus ignorés', () => {
  assert.equal(lignesAccesLogement({ access: { floor: 0 } }, t)[0].valeur, 'accesRdc');
  assert.deepEqual(lignesAccesLogement({ access: { floor: null, elevator: null } }, t), []);
});

test('note du client ajoutée, consignes non doublées', () => {
  const o = { access: { delivery_instructions: 'Laisser à la porte' }, deliveryNotes: 'Laisser à la porte / sonner fort' };
  assert.deepEqual(lignesAccesLogement(o, t).map((x) => x.cle), ['notes']);
  assert.deepEqual(lignesAccesLogement(o, t, { avecNotes: false }).map((x) => x.cle), ['consignes']);
  const o2 = { access: { delivery_instructions: 'Appeler en arrivant' }, deliveryNotes: 'Sonner fort' };
  assert.deepEqual(lignesAccesLogement(o2, t).map((x) => x.cle), ['consignes', 'notes']);
});

test('code, bâtiment, appartement, interphone isolés en LTR (livreur en arabe)', () => {
  const l = lignesAccesLogement({ access: { door_code: '4589*', building: 'A12B#', apartment: '3-2', intercom: 'Dupont 12' } }, t);
  assert.deepEqual(l.map((x) => x.valeur), ['\u20664589*\u2069', '\u2066A12B#\u2069', '\u20663-2\u2069', '\u2066Dupont 12\u2069']);
});
