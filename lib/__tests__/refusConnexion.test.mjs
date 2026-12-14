// node --experimental-detect-module --test lib/__tests__/refusConnexion.test.mjs (Node 20 ; option inutile dès Node 22)
import test from 'node:test';
import assert from 'node:assert/strict';
import { estCompteEnAttente, cleRefusConnexion } from '../refusConnexion.js';

test('compte en attente : reconnu par son code exact', () => {
  assert.equal(estCompteEnAttente('compte_en_attente'), true);
  assert.equal(estCompteEnAttente('compte_refuse'), false);
  assert.equal(estCompteEnAttente(undefined), false);
});

test('refusé ou suspendu : clé de traduction dédiée', () => {
  assert.equal(cleRefusConnexion('compte_refuse'), 'loginAccountRefused');
  assert.equal(cleRefusConnexion('compte_suspendu'), 'loginAccountSuspended');
});

test('sans code connu (ancien serveur) : null, message habituel', () => {
  assert.equal(cleRefusConnexion(undefined), null);
  assert.equal(cleRefusConnexion(null), null);
  assert.equal(cleRefusConnexion('compte_en_attente'), null);
  assert.equal(cleRefusConnexion('documents_requis'), null);
  assert.equal(cleRefusConnexion('toString'), null);
});

