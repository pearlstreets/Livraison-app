// Versements Stripe pas encore prêts (14/12/2026) : le serveur refuse le
// passage en ligne et l'acceptation d'une course par un 403
// { code: 'stripe_incomplet' }. Message traduit et accès direct à la
// configuration des versements (écran PayoutSetup, onglet Profil).
import { Alert } from 'react-native';
import { deepLink } from './deepLink';

export function estStripeIncomplet(err) {
  return !!err && err.status === 403 && err.code === 'stripe_incomplet';
}

export function signalerStripeIncomplet(t) {
  Alert.alert(t('stripeIncompletTitre'), t('stripeIncompletMsg'), [
    { text: t('docsSeuilPlusTard'), style: 'cancel' },
    { text: t('stripeIncompletOuvrir'), onPress: () => deepLink('PayoutSetup') },
  ]);
}
