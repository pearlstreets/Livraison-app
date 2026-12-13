/**
 * Bouton « Retour / Quitter » d'un mini-jeu : ramène toujours au menu des
 * mini-jeux (écran « Jeux » de la pile du menu, App.js), jamais sur un autre
 * jeu resté dans la pile. popTo retire tout ce qui est au-dessus du menu ;
 * repli navigate si popTo manque ou si le menu n'est pas dans la pile.
 */
export const ROUTE_MENU_JEUX = 'Jeux';

export function quitterVersMenuJeux(navigation) {
  if (!navigation) return;
  try {
    if (typeof navigation.popTo === 'function') {
      navigation.popTo(ROUTE_MENU_JEUX);
      return;
    }
  } catch (_e) {
    // Repli ci-dessous.
  }
  navigation.navigate?.(ROUTE_MENU_JEUX);
}
