/* global describe, test, expect */
// Remise d'un envoi coursier : le livreur n'est jamais bloqué sans issue.
import { optionsArrivee, retourDejaEnregistre } from '../coursierRemise';

describe('optionsArrivee', () => {
  test('course boutique : glissière vers le code, attente et rappel, pas de retour expéditeur', () => {
    expect(optionsArrivee({})).toEqual({ glissiereCode: true, attente: true, rappelAppel: true, retourExpediteur: false });
  });

  test('envoi coursier avec code : glissière, attente, rappel et retour à l\'expéditeur', () => {
    expect(optionsArrivee({ coursier: true })).toEqual({ glissiereCode: true, attente: true, rappelAppel: true, retourExpediteur: true });
  });

  test('« laisser à la porte » : photo seule, ni décompte ni rappel d\'appel, retour possible', () => {
    expect(optionsArrivee({ coursier: true, remisePhoto: true })).toEqual({ glissiereCode: false, attente: false, rappelAppel: false, retourExpediteur: true });
  });

  test('photo impossible ou refusée : la remise avec le code revient', () => {
    const o = optionsArrivee({ coursier: true, remisePhoto: true, repliCode: true });
    expect(o.glissiereCode).toBe(true);
    expect(o.retourExpediteur).toBe(true);
    expect(o.rappelAppel).toBe(false);
  });
});

describe('retourDejaEnregistre', () => {
  test('course déjà close : retour acquis', () => {
    expect(retourDejaEnregistre('cancelled')).toBe(true);
    expect(retourDejaEnregistre('returned')).toBe(true);
  });

  test('course encore en cours ou statut illisible : retour non acquis', () => {
    expect(retourDejaEnregistre('arrived')).toBe(false);
    expect(retourDejaEnregistre('delivered')).toBe(false);
    expect(retourDejaEnregistre(null)).toBe(false);
  });
});
