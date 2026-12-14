// Numéro d'activité d'un livreur professionnel selon son pays (14/12/2026).
// Mêmes règles que numero_activite_normalise du serveur
// (DeliveryApp/serializers.py) : SIRET de 14 chiffres en France et outre-mer,
// format national ailleurs, sinon 4 à 20 lettres ou chiffres. Module pur.

export const PAYS_SIRET = ['FR', 'GP', 'MQ', 'RE', 'GF', 'YT'];

const FORMATS = {
  FR: [/^\d{14}$/, ''], GP: [/^\d{14}$/, ''], MQ: [/^\d{14}$/, ''],
  RE: [/^\d{14}$/, ''], GF: [/^\d{14}$/, ''], YT: [/^\d{14}$/, ''],
  IT: [/^\d{11}$/, 'IT'], ES: [/^[A-Z0-9]{9}$/, 'ES'], PT: [/^\d{9}$/, 'PT'],
  DE: [/^\d{10,13}$/, 'DE'], BE: [/^[01]\d{9}$/, 'BE'],
};
const PAR_DEFAUT = [/^[A-Z0-9]{4,20}$/, ''];

const paysDe = (pays) => String(pays || 'FR').toUpperCase();

// Pays où le numéro demandé est un SIRET (libellé, clavier, fiche du registre).
export const estPaysSiret = (pays) => PAYS_SIRET.includes(paysDe(pays));

// Numéro nettoyé (espaces, points, tirets, barres, préfixe pays) s'il est
// valide pour le pays, sinon null.
export function numeroActiviteNormalise(valeur, pays) {
  const [motif, prefixe] = FORMATS[paysDe(pays)] || PAR_DEFAUT;
  let v = String(valeur || '').replace(/[\s.\-/]/g, '').toUpperCase();
  if (prefixe && v.startsWith(prefixe) && !motif.test(v)) v = v.slice(prefixe.length);
  return motif.test(v) ? v : null;
}
