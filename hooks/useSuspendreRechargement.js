/**
 * Saisie en cours (`actif`) sur l'écran affiché : le rechargement du pliage ou
 * de la rotation attend (utils/repliEcran.js). Repris dès que la saisie est
 * vide, l'écran quitté ou démonté.
 */
import { useEffect } from 'react';
import { useIsFocused } from '@react-navigation/native';
import { suspendreRechargement } from '../utils/repliEcran';

export default function useSuspendreRechargement(actif) {
  const affiche = useIsFocused();
  const suspendu = !!actif && affiche;
  useEffect(() => (suspendu ? suspendreRechargement() : undefined), [suspendu]);
}
