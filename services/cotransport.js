import api from './api';

// Livreurs particuliers, modèle « cotransportage » (30/11/2026) : ils livrent
// sur leurs trajets habituels contre une participation aux frais, après avoir
// accepté les CGU livreur particulier.
//
// URL du serveur : à corriger ici seulement si les routes changent.
export const URL_COTRANSPORT = {
  cgu: '/api/v1/delivery/driver/cgu/',
  trajets: '/api/v1/delivery/driver/trajets/',
  statut: '/api/v1/delivery/driver/statut/',
};

// CGU livreur du 15/12/2026 : une seule version pour TOUS les statuts
// (particulier, auto-entrepreneur, société), mandat de facturation compris.
export const CGU_VERSION = '2026-12-15';
export const MANDAT_FACTURATION_VERSION = '2026-12-15';
const CGU_VERSION_PRECEDENTE = '2026-11-30';
const CGU_PAGE = 'https://pearlstreets.com/cgu-livreur';
export const MAX_TRAJETS = 3;

// Le serveur dit si le livreur relève de ce modèle. Champ absent (ancien
// serveur) : false, l'app reste exactement comme avant.
export function estCotransport(user) {
  return user?.cotransport_requis === true;
}

export function trajetsDe(user) {
  return Array.isArray(user?.trajets) ? user.trajets : [];
}

// Pays où le statut particulier est ouvert (le serveur refuse les autres).
export const PAYS_PARTICULIER = ['FR', 'GP', 'MQ', 'RE', 'GF', 'IE', 'GB', 'DK', 'PL'];
// Pays où le particulier envoie une attestation d'assurance « hire and reward ».
export const PAYS_ASSURANCE_PARTICULIER = ['GB', 'IE'];

// Ce qui manque au particulier pour livrer, selon le serveur
// (cotransport_motif) : '' (rien), 'cgu', 'trajets', 'pays', 'vehicule',
// 'assurance' ou 'plafond' (plafond annuel des participations atteint, plus de
// course jusqu'au 1er janvier). Champ absent (ancien serveur) : déduit de cgu_a_jour et des
// trajets, 'cgu' ou '' ; sans cotransport_requis, toujours ''. Réservé aux
// particuliers : un pro (statut connu autre que particulier) n'est jamais bloqué.
export function motifCotransport(user) {
  if (!estCotransport(user)) return '';
  if (typeof user?.legal_status === 'string' && user.legal_status && user.legal_status !== 'particulier') return '';
  const motif = user?.cotransport_motif;
  if (typeof motif === 'string') {
    if (!motif) return '';
    // Motif inconnu (ajouté plus tard côté serveur) : écran générique.
    return ['cgu', 'trajets', 'pays', 'vehicule', 'assurance', 'plafond'].includes(motif) ? motif : 'inconnu';
  }
  return user?.cgu_a_jour !== true || trajetsDe(user).length === 0 ? 'cgu' : '';
}

// Écran « Nouvelles conditions » à montrer : CGU pas à jour ou aucun trajet.
export function cotransportAFaire(user) {
  const motif = motifCotransport(user);
  return motif === 'cgu' || motif === 'trajets';
}

// Écran « Statut à changer », « Attestation d'assurance » ou « Plafond annuel
// atteint » à montrer.
export function cotransportBloque(user) {
  const motif = motifCotransport(user);
  return motif !== '' && motif !== 'cgu' && motif !== 'trajets';
}

// Page des CGU dans la langue de l'app (adresse du serveur si elle est donnée).
export function urlCgu(user, lang) {
  const base = typeof user?.cgu_url === 'string' && /^https:\/\//.test(user.cgu_url) ? user.cgu_url : CGU_PAGE;
  const code = typeof lang === 'string' && lang ? lang : 'fr';
  return `${base}${base.includes('?') ? '&' : '?'}lang=${encodeURIComponent(code)}`;
}

const nombre = (v) => (typeof v === 'number' ? v : parseFloat(v));
const pointValide = (p) => !!p && Number.isFinite(nombre(p.lat)) && Number.isFinite(nombre(p.lng));

export function trajetComplet(tr) {
  return pointValide(tr?.depart) && pointValide(tr?.arrivee);
}

// Trajets au format du serveur : {depart:{lat,lng,adresse}, arrivee:{...}}.
export function trajetsPourServeur(liste) {
  const point = (p) => ({ lat: nombre(p.lat), lng: nombre(p.lng), adresse: String(p.adresse || '').slice(0, 255) });
  return (Array.isArray(liste) ? liste : [])
    .filter(trajetComplet)
    .slice(0, MAX_TRAJETS)
    .map((tr) => ({ depart: point(tr.depart), arrivee: point(tr.arrivee) }));
}

// Profil renvoyé par le serveur ({data: profil} ou profil seul).
const profilDe = (res) => res?.data?.data || res?.data || null;

// CGU (et mandat de facturation) à accepter, quel que soit le statut : le
// serveur renvoie `cgu_a_jour: false`. Champ absent (ancien serveur) : rien à
// demander. Le particulier qui doit aussi saisir ses trajets passe par
// cotransportAFaire.
export function cguLivreurAFaire(user) {
  return !!user && user.cgu_a_jour === false;
}

// État des CGU lu sur le serveur (GET driver/cgu/) : {cgu_a_jour,
// cgu_en_grace, cgu_bloque, cgu_version_actuelle, cgu_url,
// mandat_facturation_version, mandat_facturation_url, cgu_fin_grace}, ou null
// (ancien serveur, réseau coupé). Ne rejette jamais.
export async function lireEtatCgu() {
  try {
    const res = await api.get(URL_COTRANSPORT.cgu, { timeout: 10000 });
    const cgu = res?.data?.cgu;
    return cgu && typeof cgu === 'object' ? cgu : null;
  } catch {
    return null;
  }
}

// Acceptation des CGU livreur et du mandat de facturation. Versions données
// par le serveur (GET driver/cgu/) si elles sont connues, sinon celles de
// l'app.
export async function accepterCgu(etat) {
  const version = typeof etat?.cgu_version_actuelle === 'string' && etat.cgu_version_actuelle ? etat.cgu_version_actuelle : CGU_VERSION;
  const mandat = typeof etat?.mandat_facturation_version === 'string' && etat.mandat_facturation_version ? etat.mandat_facturation_version : MANDAT_FACTURATION_VERSION;
  try {
    return profilDe(await api.post(URL_COTRANSPORT.cgu, { version, mandat_facturation_version: mandat }));
  } catch (e) {
    // Serveur pas encore à jour (ne connaît que la version du 30/11) :
    // version précédente, une seule fois.
    if (!etat && e?.status === 400 && e?.code === 'cgu_version_inconnue') {
      return profilDe(await api.post(URL_COTRANSPORT.cgu, { version: CGU_VERSION_PRECEDENTE }));
    }
    throw e;
  }
}

export async function enregistrerTrajets(trajets, domicile) {
  const corps = { trajets: trajetsPourServeur(trajets) };
  if (pointValide(domicile)) {
    corps.domicile_lat = nombre(domicile.lat);
    corps.domicile_lng = nombre(domicile.lng);
  }
  return profilDe(await api.put(URL_COTRANSPORT.trajets, corps));
}

// Passage du particulier en auto-entrepreneur (Profil > Mon statut). Le
// serveur dit si le livreur peut le faire ; champ absent (ancien serveur) :
// menu masqué.
export function statutModifiable(user) {
  return user?.statut_modifiable === true;
}

// Numéro d'activité selon le pays du livreur : clés du libellé et de l'aide,
// nettoyage et contrôle de forme. Le serveur garde le dernier mot.
const PAYS_SIRET = ['FR', 'GP', 'MQ', 'RE', 'GF', 'YT'];
const sansSeparateurs = (v) => String(v || '').replace(/[\s.\-/]/g, '').toUpperCase();
const CHAMPS_NUMERO = {
  siret: { label: 'monStatutNumFr', aide: 'monStatutNumFrHint', clavier: 'number-pad', nettoyer: (v) => sansSeparateurs(v), valide: (v) => /^\d{14}$/.test(v) },
  IT: { label: 'monStatutNumIt', aide: 'monStatutNumItHint', clavier: 'number-pad', nettoyer: (v) => sansSeparateurs(v).replace(/^IT/, ''), valide: (v) => /^\d{11}$/.test(v) },
  ES: { label: 'monStatutNumEs', aide: 'monStatutNumEsHint', clavier: 'default', nettoyer: (v) => sansSeparateurs(v).replace(/^ES(?=[0-9A-Z]{9}$)/, ''), valide: (v) => /^[0-9A-Z]{9}$/.test(v) },
  PT: { label: 'monStatutNumPt', aide: 'monStatutNumPtHint', clavier: 'number-pad', nettoyer: (v) => sansSeparateurs(v).replace(/^PT/, ''), valide: (v) => /^\d{9}$/.test(v) },
  DE: { label: 'monStatutNumDe', aide: 'monStatutNumDeHint', clavier: 'default', nettoyer: (v) => sansSeparateurs(v), valide: (v) => /^\d{10,13}$/.test(v) },
  BE: { label: 'monStatutNumBe', aide: 'monStatutNumBeHint', clavier: 'number-pad', nettoyer: (v) => sansSeparateurs(v).replace(/^BE/, ''), valide: (v) => /^[01]\d{9}$/.test(v) },
  autre: { label: 'monStatutNumOther', aide: 'monStatutNumOtherHint', clavier: 'default', nettoyer: (v) => sansSeparateurs(v), valide: (v) => /^[0-9A-Z]{4,32}$/.test(v) },
};

export function champNumeroActivite(pays) {
  const code = typeof pays === 'string' ? pays.toUpperCase() : '';
  if (PAYS_SIRET.includes(code)) return { ...CHAMPS_NUMERO.siret, siret: true, ficheRegistre: code === 'FR' };
  return { ...(CHAMPS_NUMERO[code] || CHAMPS_NUMERO.autre), siret: false, ficheRegistre: false };
}

// Réponse 200 : {status, data: profil, message}. Profil null s'il manque.
export async function passerAutoEntrepreneur({ numero, rcProUrl }) {
  const res = await api.post(URL_COTRANSPORT.statut, { legal_status: 'auto_entrepreneur', siret: numero, rc_pro_url: rcProUrl });
  const profil = res?.data?.data;
  const message = res?.data?.message;
  return {
    profil: profil && typeof profil === 'object' && !Array.isArray(profil) ? profil : null,
    message: typeof message === 'string' && message.trim() && message.length <= 400 ? message.trim() : '',
  };
}

// Suggestions d'adresse : Photon (OpenStreetMap), comme l'inscription. Photon
// refuse l'identifiant par défaut d'Android : User-Agent explicite.
const PHOTON = 'https://photon.komoot.io/api/';
const ENTETES_PHOTON = { 'User-Agent': 'PearlDelivery', Accept: 'application/json' };

function libelle(pr) {
  const rue = [pr.housenumber, pr.street || pr.name].filter(Boolean).join(' ');
  const ville = [pr.postcode, pr.city || pr.district].filter(Boolean).join(' ');
  return [rue, ville].filter(Boolean).join(', ');
}

export async function chercherAdresses(q, { signal, lang } = {}) {
  const texte = String(q || '').trim();
  if (texte.length < 3) return [];
  const langue = ['fr', 'en', 'de', 'it'].includes(lang) ? lang : 'fr';
  const res = await fetch(`${PHOTON}?q=${encodeURIComponent(texte)}&limit=6&lang=${langue}`, { headers: ENTETES_PHOTON, signal });
  const json = await res.json();
  const vus = new Set();
  return (Array.isArray(json?.features) ? json.features : [])
    .map((f) => {
      const c = Array.isArray(f?.geometry?.coordinates) ? f.geometry.coordinates : [];
      return { adresse: libelle(f?.properties || {}), lat: nombre(c[1]), lng: nombre(c[0]) };
    })
    .filter((s) => s.adresse && pointValide(s) && !vus.has(s.adresse) && vus.add(s.adresse))
    .slice(0, 5);
}

// Géocodage silencieux (domicile à l'inscription) : null en cas d'échec,
// jamais d'erreur ni d'attente de plus de 6 s.
export async function geocoderAdresse(adresse) {
  const controleur = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const minuteur = controleur ? setTimeout(() => controleur.abort(), 6000) : null;
  try {
    const [premier] = await chercherAdresses(adresse, { signal: controleur?.signal });
    return premier ? { lat: premier.lat, lng: premier.lng } : null;
  } catch {
    return null;
  } finally {
    if (minuteur) clearTimeout(minuteur);
  }
}
