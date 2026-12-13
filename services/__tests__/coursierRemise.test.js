/* global describe, test, expect */
// Remise d'un envoi coursier : le livreur n'est jamais bloqué sans issue.
import { optionsArrivee, infosCourse, annulationCourse, etatRetourServeur, codeRefus, motifRetour } from '../coursierRemise';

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

describe('infosCourse', () => {
  test('champs du retour et de l\'annulation, réponse enveloppée ou non', () => {
    const brut = {
      id: 7, status: 'in_transit', courier_status: 'returning', return_to_sender: true,
      return_address: '1 rue A', return_lat: '48.85', return_lng: 2.35, sender_name: 'Alice', sender_phone: '+33600000000',
    };
    const i = infosCourse(brut);
    expect(i.status).toBe('in_transit');
    expect(i.courierStatus).toBe('returning');
    expect(i.returnToSender).toBe(true);
    expect(i.retour).toEqual({ address: '1 rue A', lat: 48.85, lng: 2.35, senderName: 'Alice', senderPhone: '+33600000000' });
    expect(infosCourse({ assignment: brut })).toEqual(i);
    expect(infosCourse({ data: brut })).toEqual(i);
  });

  test('illisible : null', () => {
    expect(infosCourse(null)).toBeNull();
    expect(infosCourse('x')).toBeNull();
  });
});

describe('annulationCourse', () => {
  test('annulation payée : affectation delivered, courier_status cancelled, montant du serveur', () => {
    expect(annulationCourse(infosCourse({ status: 'delivered', courier_status: 'cancelled', cancel_fee_paid: '7,20 €' })))
      .toEqual({ annulee: true, paye: true, frais: '7,20 €' });
  });

  test('annulation payée sans montant : dédommagement annoncé sans chiffre', () => {
    expect(annulationCourse(infosCourse({ status: 'delivered', courier_status: 'cancelled' })))
      .toEqual({ annulee: true, paye: true, frais: null });
  });

  test('annulation non payée : affectation cancelled, frais nuls', () => {
    expect(annulationCourse(infosCourse({ status: 'cancelled', courier_status: 'cancelled', cancel_fee_paid: '0.00' })))
      .toEqual({ annulee: true, paye: false, frais: null });
  });

  test('course livrée ou en cours : pas une annulation', () => {
    expect(annulationCourse(infosCourse({ status: 'delivered', courier_status: 'delivered' })).annulee).toBe(false);
    expect(annulationCourse(infosCourse({ status: 'accepted', courier_status: 'accepted' })).annulee).toBe(false);
    expect(annulationCourse(null).annulee).toBe(false);
  });
});

describe('etatRetourServeur', () => {
  test('retour enregistré : affectation encore en cours avec return_to_sender', () => {
    expect(etatRetourServeur(infosCourse({ status: 'in_transit', courier_status: 'returning', return_to_sender: true }))).toBe('en_cours');
    expect(etatRetourServeur(infosCourse({ status: 'in_transit', courier_status: 'returning' }))).toBe('en_cours');
  });

  test('envoi déjà rendu : affectation delivered, courier_status returned', () => {
    expect(etatRetourServeur(infosCourse({ status: 'delivered', courier_status: 'returned' }))).toBe('termine');
  });

  test('course annulée (même payée) : jamais un retour', () => {
    expect(etatRetourServeur(infosCourse({ status: 'cancelled' }))).toBe('annulee');
    expect(etatRetourServeur(infosCourse({ status: 'delivered', courier_status: 'cancelled', cancel_fee_paid: '7,20 €' }))).toBe('annulee');
  });

  test('retour non enregistré ou statut illisible', () => {
    expect(etatRetourServeur(infosCourse({ status: 'arrived', courier_status: 'picked_up' }))).toBeNull();
    expect(etatRetourServeur(infosCourse({ status: 'delivered', courier_status: 'delivered' }))).toBeNull();
    expect(etatRetourServeur(null)).toBeNull();
  });
});

describe('codeRefus et motifRetour', () => {
  test('code machine lu dans le corps du refus', () => {
    expect(codeRefus({ serverData: { code: 'sender_chose_leave_at_door' } }, 'sender_chose_leave_at_door')).toBe(true);
    expect(codeRefus({ code: 'return_photo_required' }, 'return_photo_required')).toBe(true);
    expect(codeRefus({ serverData: { error: 'autre' } }, 'return_photo_required')).toBe(false);
    expect(codeRefus(null, 'x')).toBe(false);
  });

  test('« laisser à la porte » : toujours door_impossible', () => {
    expect(motifRetour({ remisePhoto: true })).toBe('door_impossible');
    expect(motifRetour({ remisePhoto: true, refus: true })).toBe('door_impossible');
    expect(motifRetour({})).toBe('recipient_absent');
    expect(motifRetour({ refus: true })).toBe('recipient_refused');
  });
});
