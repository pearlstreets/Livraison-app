import translations from '../contexts/translations';
import { estCotransport } from '../services/cotransport';

// Vocabulaire des livreurs particuliers (cotransportage) : « participation aux
// frais » au lieu de « gains » ou « revenus ». Cherche la clé suivie de
// « Particulier » ; absente, ou livreur non concerné : la clé d'origine.
export function texteSelonStatut(t, cle, user, vars) {
  const variante = `${cle}Particulier`;
  if (estCotransport(user) && translations?.fr?.[variante] != null) return t(variante, vars);
  return t(cle, vars);
}
