/**
 * Liste des objets que les moteurs des jeux « Drone express »
 * (utils/jeux/drone.js) et « Livraison au sommet » (utils/jeux/sommet.js)
 * créent et que les décors doivent dessiner (components/jeux/DecorDrone.js,
 * components/jeux/DecorSommet.js, écrans screens/JeuDroneScreen.js et
 * screens/JeuSommetScreen.js).
 *
 * Chaque clé est marquée dans le fichier qui la dessine par un commentaire
 * `@rendu <clé>` : le test utils/__tests__/rendusDecors.test.mjs vérifie que
 * tout type produit par un moteur figure ici ET qu'il a son marqueur dans le
 * décor. Aucun obstacle invisible : un type sans dessin fait échouer le test.
 * Logique pure, aucun import (lu par node).
 */

export const RENDUS_DRONE = {
  // Fichier qui dessine chaque groupe.
  fichiers: {
    hauts: 'components/jeux/DecorDrone.js',
    options: 'components/jeux/DecorDrone.js',
    bonus: 'components/jeux/DecorDrone.js',
    annonces: 'screens/JeuDroneScreen.js',
  },
  // Morceau du haut d'un obstacle (o.haut).
  hauts: ['grue', 'enseigne', 'cables'],
  // Propriétés d'un obstacle qui ajoutent quelque chose au passage.
  options: ['porte', 'couloir', 'vent', 'colis', 'client', 'bonus', 'signe'],
  // Bonus posés dans un passage (o.bonus).
  bonus: ['bouclier', 'aimant', 'double'],
  // Motifs annoncés au joueur (événement 'motif' et rafale 'vent').
  annonces: ['colis', 'vent', 'couloir', 'portes'],
};

export const RENDUS_SOMMET = {
  fichiers: {
    plateformes: 'components/jeux/DecorSommet.js',
    options: 'components/jeux/DecorSommet.js',
    bonus: 'components/jeux/DecorSommet.js',
    geneurs: 'screens/JeuSommetScreen.js',
    annonces: 'screens/JeuSommetScreen.js',
  },
  // Type d'une plateforme (p.type). « sol » : le trottoir, dessiné par l'écran.
  plateformes: ['sol', 'balcon', 'nacelle', 'store', 'trampo', 'monte', 'volet'],
  // Propriétés d'une plateforme qui changent son dessin.
  options: ['mobile', 'dechire'],
  // Bonus à ramasser (b.type).
  bonus: ['aimant', 'casque', 'filet'],
  // Listes d'objets du monde dessinées par l'écran.
  geneurs: ['colisListe', 'bonusListe', 'pots', 'pigeons', 'rafale'],
  // Motifs de façade annoncés (événement 'motif', motif « libre » jamais annoncé).
  annonces: ['escalier', 'couloir', 'mobiles', 'zigzag', 'volets', 'rafales'],
};
