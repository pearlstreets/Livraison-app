// node --experimental-detect-module --test lib/__tests__/numeroActivite.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { estPaysSiret, numeroActiviteNormalise } from '../numeroActivite.js';

test('France et outre-mer : SIRET de 14 chiffres, espaces acceptés', () => {
  assert.equal(numeroActiviteNormalise('123 456 789 00012', 'FR'), '12345678900012');
  assert.equal(numeroActiviteNormalise('1234567890001', 'FR'), null);
  assert.equal(numeroActiviteNormalise('12345678900012', 're'), '12345678900012');
  assert.equal(estPaysSiret('YT'), true);
  assert.equal(estPaysSiret(undefined), true);
});

test('autres pays : format national, préfixe pays retiré', () => {
  assert.equal(estPaysSiret('IT'), false);
  assert.equal(numeroActiviteNormalise('IT 123.456.789-01', 'IT'), '12345678901');
  assert.equal(numeroActiviteNormalise('b12345678', 'ES'), 'B12345678');
  assert.equal(numeroActiviteNormalise('BE0123456789', 'BE'), '0123456789');
  assert.equal(numeroActiviteNormalise('2123456789', 'BE'), null);
  assert.equal(numeroActiviteNormalise('12345678', 'DE'), null);
});

test('pays sans format connu : 4 à 20 lettres ou chiffres', () => {
  assert.equal(numeroActiviteNormalise('gb-1234', 'GB'), 'GB1234');
  assert.equal(numeroActiviteNormalise('123', 'GB'), null);
  assert.equal(numeroActiviteNormalise('', 'GB'), null);
  assert.equal(numeroActiviteNormalise(null, 'PL'), null);
});
