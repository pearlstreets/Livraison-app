import api, { rafraichirJetons } from './api';
import AsyncStorage from '@react-native-async-storage/async-storage';
import secureStorage from './secureStorage';
import { isValidEmail, sanitizeForApi } from '../utils/validation';
import { arreterSuivi } from './positionLivreur';
import { retirerAppareil } from './pushDirect';

// « Rester connecté » (case de l'écran de connexion, cochée par défaut).
// Décochée : session effacée au prochain lancement. Aucune minuterie : la
// session ne se ferme jamais pendant l'utilisation.
const CLE_RESTER_CONNECTE = 'resterConnecte';
let resterConnecte = true;

// Seuls ces champs du profil sont gardés en AsyncStorage (non chiffré).
// Jamais l'IBAN, les documents, le téléphone, l'adresse ni l'e-mail : le profil
// complet est relu sur le serveur à chaque ouverture (AuthContext).
const CHAMPS_USER_STOCKES = ['id', 'first_name', 'account_active', 'is_verified'];

function userReduit(user) {
  if (!user || typeof user !== 'object') return null;
  const reduit = {};
  CHAMPS_USER_STOCKES.forEach((k) => {
    if (user[k] !== undefined) reduit[k] = user[k];
  });
  return reduit;
}

// Biometric auth placeholder
// TODO: Implement with expo-local-authentication
// import * as LocalAuthentication from 'expo-local-authentication';
// async function authenticateWithBiometrics() {
//   const hasHardware = await LocalAuthentication.hasHardwareAsync();
//   if (!hasHardware) return false;
//   const result = await LocalAuthentication.authenticateAsync({ promptMessage: 'Authenticate' });
//   return result.success;
// }

export const authService = {
  async chargerResterConnecte() {
    try {
      resterConnecte = (await AsyncStorage.getItem(CLE_RESTER_CONNECTE)) !== '0';
    } catch {
      // Stockage illisible : on garde le choix par défaut (connecté).
    }
    return resterConnecte;
  },

  async definirResterConnecte(valeur) {
    resterConnecte = !!valeur;
    try {
      await AsyncStorage.setItem(CLE_RESTER_CONNECTE, resterConnecte ? '1' : '0');
    } catch {
      // Choix gardé en mémoire pour cette ouverture.
    }
  },

  async login(email, password) {
    // Validate email format
    if (!isValidEmail(email)) {
      throw new Error('Invalid email format');
    }

    const { data } = await api.post('/api/v1/delivery/login/', {
      email: sanitizeForApi(email),
      password,
    });

    // Store tokens securely
    await secureStorage.setSecure('refreshToken', data.refresh_token);
    await secureStorage.setSecure('accessToken', data.access_token);
    // Profil réduit seulement (voir CHAMPS_USER_STOCKES).
    const reduit = userReduit(data.user);
    if (reduit) await AsyncStorage.setItem('userData', JSON.stringify(reduit));

    return data;
  },

  // Inscription en une page (26/10/2026) : clé publique Stripe sans session,
  // et si le pays de résidence ouvre le compte de virement dès l'inscription.
  // Fiche publique d'une entreprise française depuis son SIRET (sans connexion).
  async verifierSiret(siret) {
    const { data } = await api.get('/api/v1/userprofessional/verify-registration/', { params: { country: 'FR', number: siret }, timeout: 9000 });
    return data;
  },

  async getStripeInscription(country) {
    const { data } = await api.get('/api/v1/delivery/stripe/cle-inscription/', { params: { country } });
    return data;
  },

  async register(payload) {
    // Validate email
    if (!isValidEmail(payload.email)) {
      throw new Error('Invalid email format');
    }

    // Hash password before sending
    const sanitizedPayload = {
      ...payload,
      email: sanitizeForApi(payload.email),
      userName: payload.userName ? sanitizeForApi(payload.userName) : undefined,
      password: payload.password,
    };

    const { data } = await api.post('/api/v1/delivery/register/', sanitizedPayload);
    return data;
  },

  async logout() {
    // Plus aucun push vers ce téléphone pour ce livreur. Avant l'appel de
    // déconnexion : la route qui retire l'appareil exige la session.
    await retirerAppareil();
    try {
      const refreshToken = await secureStorage.getSecure('refreshToken');
      if (refreshToken) {
        await api.post('/api/v1/delivery/logout/', { refresh: refreshToken });
      }
    } catch (e) {
      // Logout API failure should not block local cleanup
    }

    // Clear ALL sensitive data from storage
    // Plus aucune position envoyée après la déconnexion (tâche d'arrière-plan
    // arrêtée), quel que soit le chemin qui a mené ici.
    arreterSuivi().catch(() => {});
    await secureStorage.clearAll();
    // clearAll vide AsyncStorage : on garde le choix « Rester connecté ».
    if (!resterConnecte) await AsyncStorage.setItem(CLE_RESTER_CONNECTE, '0').catch(() => {});
  },

  // Suppression de compte in-app (exigence Apple 5.1.1(v)). On appelle
  // l'endpoint AUTHENTIFIÉ (donc avant tout nettoyage local), et seulement en
  // cas de succès on purge la session locale. Si l'appel échoue, on relance
  // l'erreur SANS vider la session (le compte n'a pas été supprimé côté serveur).
  async deleteAccount() {
    const res = await api.delete('/api/v1/delivery/delete-account/');
    // Le serveur peut répondre HTTP 200 avec status: false (échec de la
    // suppression) : le compte existe toujours, la session reste.
    if (res?.data?.status === false) {
      throw new Error(res.data.message || 'Account deletion failed');
    }
    // Après la suppression seulement (le serveur retire déjà les jetons du
    // compte) : si elle échoue, l'appareil reste enregistré.
    await retirerAppareil();
    arreterSuivi().catch(() => {});
    await secureStorage.clearAll();
  },

  // RGPD (droit d'accès et portabilité) : copie de toutes les données du
  // livreur, renvoyée telle quelle par le serveur.
  async exporterMesDonnees() {
    const res = await api.get('/api/v1/delivery/profile/mes-donnees/');
    return res?.data?.data ?? res?.data ?? {};
  },

  async refreshToken() {
    // Même chemin que l'intercepteur : un seul rafraîchissement à la fois.
    const access = await rafraichirJetons();
    if (!access) throw new Error('No refresh token');
    return { access };
  },

  async getProfile() {
    const { data } = await api.get('/api/v1/delivery/profile/');
    return data;
  },

  async updateProfile(updates) {
    const { data } = await api.put('/api/v1/delivery/profile/', updates);
    return data;
  },

  async getStoredUser() {
    const stored = await AsyncStorage.getItem('userData');
    return stored ? JSON.parse(stored) : null;
  },

  // Migration : les versions précédentes gardaient le profil complet (IBAN,
  // documents, téléphone) en clair. Réécrit l'objet réduit au démarrage.
  // Ne touche jamais aux jetons : la session reste ouverte.
  async reduireUserDataStocke() {
    try {
      const stored = await AsyncStorage.getItem('userData');
      if (!stored) return;
      let reduit = null;
      try {
        reduit = userReduit(JSON.parse(stored));
      } catch {
        reduit = null;
      }
      if (reduit) {
        await AsyncStorage.setItem('userData', JSON.stringify(reduit));
      } else {
        await AsyncStorage.removeItem('userData');
      }
    } catch {
      // Stockage indisponible : on retentera au prochain démarrage.
    }
  },

  async forgotPassword(email) {
    if (!isValidEmail(email)) {
      throw new Error('Invalid email format');
    }
    const { data } = await api.post('/api/v1/delivery/forgot-password/', { email: sanitizeForApi(email) });
    return data;
  },

  async resetPassword(payload) {
    const { data } = await api.post('/api/v1/delivery/reset-password/', payload);
    return data;
  },

  async updatePassword(oldPassword, newPassword) {
    const { data } = await api.post('/api/v1/delivery/update-password/', {
      old_password: oldPassword,
      new_password: newPassword,
    });
    return data;
  },
};
