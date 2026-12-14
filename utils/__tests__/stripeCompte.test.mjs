// node --test utils/__tests__/stripeCompte.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { sirenDuSiret, numeroFiscalValide, corpsJetonSociete } from '../stripeCompte.js';

test('SIREN = 9 premiers chiffres du SIRET, espaces et points retirés', () => {
  assert.equal(sirenDuSiret('732 829 320 00074'), '732829320');
  assert.equal(sirenDuSiret('732.829.320.00074'), '732829320');
  assert.equal(sirenDuSiret(''), '');
});

test('jeton société : tax_id = SIREN', () => {
  const corps = corpsJetonSociete({ companyName: 'X', siret: '732 829 320 00074', line1: 'a', postalCode: '75001', city: 'Paris' }, 'FR');
  assert.match(corps, /account%5Bcompany%5D%5Btax_id%5D=732829320(&|$)/);
});

test('jeton société hors France : numéro d\'immatriculation entier', () => {
  const corps = corpsJetonSociete({ companyName: 'X', siret: '123.456.789-01', line1: 'a', postalCode: '00100', city: 'Roma' }, 'IT');
  assert.match(corps, /account%5Bcompany%5D%5Btax_id%5D=12345678901(&|$)/);
});

test('numéro fiscal : 13 chiffres en France et outre-mer, espaces acceptés', () => {
  assert.equal(numeroFiscalValide('FR', '12 34 567 890 123'), true);
  assert.equal(numeroFiscalValide('RE', '1234567890123'), true);
  assert.equal(numeroFiscalValide('FR', '123456789012'), false);
  assert.equal(numeroFiscalValide('FR', 'AB34567890123'), false);
});

test('numéro fiscal : ailleurs 4 à 32 caractères alphanumériques', () => {
  assert.equal(numeroFiscalValide('DE', 'DE123'), true);
  assert.equal(numeroFiscalValide('DE', 'ABC'), false);
  assert.equal(numeroFiscalValide('ES', 'X'.repeat(33)), false);
  assert.equal(numeroFiscalValide('ES', '12-34'), false);
});
