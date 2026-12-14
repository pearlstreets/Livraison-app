// node --experimental-detect-module --test lib/__tests__/erreursInscription.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { cleErreurInscription, codesInscription } from '../erreursInscription.js';

test('codes du contrat : clé traduite', () => {
  assert.equal(cleErreurInscription({ siret: 'siret_invalide' }), 'errorSiret');
  assert.equal(cleErreurInscription({ siret: 'numero_activite_invalide' }), 'errorNumeroEntreprise');
  assert.equal(cleErreurInscription({ email: 'email_deja_utilise' }), 'inscErrEmailUtilise');
  assert.equal(cleErreurInscription({ phone: 'telephone_deja_utilise' }), 'inscErrTelephoneUtilise');
  assert.equal(cleErreurInscription({ country: 'pays_non_autorise' }), 'inscErrPays');
  assert.equal(cleErreurInscription({ password: 'mot_de_passe_invalide' }), 'errorPasswordWeak');
});

test('autre, inconnu ou absent : message générique', () => {
  assert.equal(cleErreurInscription({ x: 'autre' }), 'genericError');
  assert.equal(cleErreurInscription({ x: 'zzz' }), 'genericError');
  assert.equal(cleErreurInscription(null), 'genericError');
  assert.equal(cleErreurInscription({ a: 'autre', b: 'nom_invalide' }), 'inscErrNom');
});

test('lecture des codes dans le corps', () => {
  assert.deepEqual(codesInscription({ email: ['x'], codes: { email: 'email_deja_utilise' } }), { email: 'email_deja_utilise' });
  assert.deepEqual(codesInscription({ errors: { codes: { nom: 'nom_invalide' } } }), { nom: 'nom_invalide' });
  assert.equal(codesInscription({ email: ['x'] }), null);
  assert.equal(codesInscription(null), null);
  assert.equal(codesInscription({ codes: ['x'] }), null);
});
