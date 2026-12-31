import AsyncStorage from '@react-native-async-storage/async-storage';
import { Platform } from 'react-native';

let SecureStore = null;
try {
  SecureStore = require('expo-secure-store');
} catch (e) {
  // expo-secure-store not available, fallback to AsyncStorage
}

const EXPIRY_SUFFIX = '__expiry';

// Copie en mémoire : téléphone verrouillé, iOS refuse de lire le trousseau,
// alors que la position du livreur en ligne part encore en arrière-plan.
const memoire = {};

// iOS : jetons lisibles et réécrivables téléphone verrouillé (après le premier
// déverrouillage depuis le démarrage), pour que le rafraîchissement du jeton
// pendant une course, écran éteint, soit bien enregistré. Ignoré sur Android.
function optionsTrousseau() {
  const accessible = SecureStore && SecureStore.AFTER_FIRST_UNLOCK;
  return accessible !== undefined && accessible !== null ? { keychainAccessible: accessible } : undefined;
}

// Les entrées écrites avant ce changement gardent leur accessibilité d'origine
// (WHEN_UNLOCKED) : iOS ne la modifie pas sur une simple mise à jour de valeur.
// Migration unique, faite au premier accès : lecture de l'ancienne valeur,
// suppression, réécriture avec la nouvelle accessibilité. Toutes les lectures
// et écritures attendent sa fin, la valeur reste en mémoire pendant ce temps et
// l'ancienne entrée est restaurée si la réécriture échoue : jamais de
// déconnexion. Téléphone verrouillé (lecture refusée), rien n'est touché et on
// réessaie plus tard.
const CLES_JETONS = ['accessToken', 'refreshToken'];
const MARQUEUR_MIGRATION = 'trousseauApresPremierDeverrouillage';
// Retraits d'appareil à rejouer (services/pushDirect.js) : gardés à la
// déconnexion.
const CLE_REVOCATIONS_PUSH = 'pushDirect.revocationsEnAttente';
const DELAI_NOUVEL_ESSAI_MS = 60 * 1000;
let migrationEnCours = null;
let migrationFaite = false;
let dernierEchec = 0;
const aReecrire = {};
// Clés retirées volontairement (déconnexion) : une lecture partie avant la
// suppression, ou une suppression refusée, ne les fait pas revenir.
const retirees = {};
// Change à chaque écriture ou suppression : une lecture lente ne remplace
// jamais une valeur plus récente.
const versions = {};
// Écritures et suppressions du trousseau, l'une après l'autre.
let fileTrousseau = Promise.resolve();
function enFile(fn) {
  const suite = fileTrousseau.then(fn, fn);
  fileTrousseau = suite.catch(() => {});
  return suite;
}

function noterValeur(cle, valeur) {
  versions[cle] = (versions[cle] || 0) + 1;
  memoire[cle] = valeur;
  delete retirees[cle];
}

function noterRetrait(cle) {
  versions[cle] = (versions[cle] || 0) + 1;
  delete memoire[cle];
  delete aReecrire[cle];
  retirees[cle] = true;
}

// Écrit la valeur la plus récente (celle de la mémoire au moment d'écrire).
// Écriture refusée (iPhone verrouillé, Keystore occupé) : un second essai,
// puis la mémoire sert et la valeur est réécrite à une prochaine lecture.
function ecrireTrousseau(cle) {
  return enFile(async () => {
    for (let essai = 0; essai < 2; essai++) {
      if (retirees[cle] || memoire[cle] == null) return;
      const valeur = memoire[cle];
      try {
        await SecureStore.setItemAsync(cle, valeur, optionsTrousseau());
        if (memoire[cle] === valeur) delete aReecrire[cle];
        return;
      } catch {
        if (memoire[cle] != null) aReecrire[cle] = true;
      }
    }
  });
}

function effacerTrousseau(cle) {
  return enFile(async () => {
    for (let essai = 0; essai < 2; essai++) {
      // Nouvelle connexion entre-temps : son jeton reste.
      if (!retirees[cle]) return;
      try {
        await SecureStore.deleteItemAsync(cle);
        return;
      } catch { /* second essai */ }
    }
  });
}

async function migrerTrousseau() {
  const options = optionsTrousseau();
  if (!SecureStore || Platform.OS !== 'ios' || !options) {
    migrationFaite = true;
    return;
  }
  if ((await AsyncStorage.getItem(MARQUEUR_MIGRATION)) === '1') {
    migrationFaite = true;
    return;
  }
  for (const cle of CLES_JETONS) {
    if (retirees[cle]) continue;
    const lue = await SecureStore.getItemAsync(cle);
    // Écriture encore en attente : la mémoire est plus récente que le trousseau.
    const valeur = aReecrire[cle] && memoire[cle] != null ? memoire[cle] : lue;
    if (valeur == null) continue;
    memoire[cle] = valeur;
    await SecureStore.deleteItemAsync(cle);
    try {
      await SecureStore.setItemAsync(cle, valeur, options);
      delete aReecrire[cle];
    } catch (e) {
      // Réécriture refusée : on remet l'entrée telle qu'elle était. Si même
      // cela échoue, la valeur gardée en mémoire sert et sera réécrite à la
      // prochaine lecture (getSecure).
      try {
        await SecureStore.setItemAsync(cle, valeur);
      } catch {
        aReecrire[cle] = true;
      }
      throw e;
    }
  }
  await AsyncStorage.setItem(MARQUEUR_MIGRATION, '1');
  migrationFaite = true;
}

function attendreMigration() {
  if (migrationFaite) return Promise.resolve();
  if (!migrationEnCours) {
    if (dernierEchec && Date.now() - dernierEchec < DELAI_NOUVEL_ESSAI_MS) return Promise.resolve();
    migrationEnCours = enFile(migrerTrousseau)
      .catch(() => { dernierEchec = Date.now(); })
      .finally(() => { migrationEnCours = null; });
  }
  return migrationEnCours;
}

// Simple XOR-based obfuscation for sensitive data in AsyncStorage fallback
// Not true encryption -- use expo-secure-store for real security
function obfuscate(text) {
  const key = 'pearl_k3y';
  let result = '';
  for (let i = 0; i < text.length; i++) {
    result += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length));
  }
  return btoa(result);
}

function deobfuscate(encoded) {
  try {
    const key = 'pearl_k3y';
    const decoded = atob(encoded);
    let result = '';
    for (let i = 0; i < decoded.length; i++) {
      result += String.fromCharCode(decoded.charCodeAt(i) ^ key.charCodeAt(i % key.length));
    }
    return result;
  } catch {
    return null;
  }
}

// Blocked keys -- never store passwords
const BLOCKED_KEYS = ['password', 'pwd', 'passwd'];

function isBlockedKey(key) {
  const lower = key.toLowerCase();
  return BLOCKED_KEYS.some((b) => lower.includes(b));
}

const secureStorage = {
  /**
   * Store a sensitive value. Uses expo-secure-store if available, otherwise
   * falls back to AsyncStorage with obfuscation.
   * @param {string} key
   * @param {string} value
   * @param {number} [ttlMs] - optional time-to-live in milliseconds
   */
  async setSecure(key, value, ttlMs) {
    if (isBlockedKey(key)) {
      console.warn('[secureStorage] Refusing to store password-like key:', key);
      return;
    }

    if (typeof value !== 'string') throw new Error('Invalid secure value');

    await attendreMigration();
    noterValeur(key, value);
    if (SecureStore) {
      await ecrireTrousseau(key);
    } else {
      await AsyncStorage.setItem(key, obfuscate(value));
    }

    if (ttlMs) {
      const expiry = Date.now() + ttlMs;
      await AsyncStorage.setItem(key + EXPIRY_SUFFIX, String(expiry));
    }
  },

  /**
   * Retrieve a sensitive value. Returns null if expired or missing.
   */
  async getSecure(key) {
    await attendreMigration();
    // Check expiry
    const expiryStr = await AsyncStorage.getItem(key + EXPIRY_SUFFIX).catch(() => null);
    if (expiryStr && Date.now() > Number(expiryStr)) {
      await this.removeSecure(key);
      return null;
    }

    if (retirees[key]) return null;
    if (SecureStore) {
      // Dernière écriture refusée : la mémoire est plus récente que le trousseau.
      if (aReecrire[key] && memoire[key] != null) {
        await ecrireTrousseau(key);
        return memoire[key] ?? null;
      }
      const version = versions[key];
      try {
        const value = await SecureStore.getItemAsync(key, optionsTrousseau());
        // Écrite ou retirée pendant la lecture : la mémoire fait foi.
        if (versions[key] !== version) return memoire[key] ?? null;
        if (value == null && memoire[key] != null) {
          // Entrée perdue par le téléphone : on la réécrit depuis la mémoire.
          await ecrireTrousseau(key);
          return memoire[key] ?? null;
        }
        if (value != null) memoire[key] = value;
        return value;
      } catch (e) {
        if (retirees[key]) return null;
        if (memoire[key] != null) return memoire[key];
        throw e;
      }
    }

    const version = versions[key];
    const raw = await AsyncStorage.getItem(key);
    if (versions[key] !== version) return memoire[key] ?? null;
    if (!raw) return null;
    return deobfuscate(raw);
  },

  /**
   * Range la paire reçue d'un rafraîchissement, seulement si `ancien` est
   * encore le jeton en place : jamais par-dessus une déconnexion ni une
   * connexion plus récente. Renvoie false si rien n'a été écrit.
   */
  async remplacerJetons(ancien, access, refresh) {
    if ((await this.getSecure('refreshToken')) !== ancien) return false;
    await Promise.all([
      refresh ? this.setSecure('refreshToken', refresh) : null,
      this.setSecure('accessToken', access),
    ]);
    return true;
  },

  /**
   * Retire les jetons, seulement si `refuse` est encore le jeton en place
   * (une connexion plus récente reste). Renvoie false si rien n'a été retiré.
   */
  async retirerJetonsRefuses(refuse) {
    if ((await this.getSecure('refreshToken')) !== refuse) return false;
    await Promise.all(CLES_JETONS.map((cle) => this.removeSecure(cle)));
    return true;
  },

  /**
   * Remove a secure value and its expiry marker.
   */
  async removeSecure(key) {
    await attendreMigration();
    noterRetrait(key);
    if (SecureStore) await effacerTrousseau(key);
    await AsyncStorage.multiRemove([key, key + EXPIRY_SUFFIX]).catch(() => {});
  },

  /**
   * Clear all known sensitive keys.
   */
  async clearAll() {
    await attendreMigration();
    // SecureStore does not have a "clear all", so remove known keys.
    // Jetons retirés en premier : un stockage illisible ensuite n'empêche pas
    // la déconnexion.
    new Set([...CLES_JETONS, ...Object.keys(memoire)]).forEach(noterRetrait);
    if (SecureStore) await Promise.all(CLES_JETONS.map(effacerTrousseau));
    // Le marqueur de migration reste : les jetons écrits ensuite ont déjà la
    // bonne accessibilité.
    const keys = (await AsyncStorage.getAllKeys()).filter((k) => k !== MARQUEUR_MIGRATION && k !== CLE_REVOCATIONS_PUSH);
    if (keys.length > 0) {
      await AsyncStorage.multiRemove(keys);
    }
  },
};

export default secureStorage;
