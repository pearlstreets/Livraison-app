import { useEffect } from 'react';
import { AppState } from 'react-native';
import { deliveryService } from '../services/deliveryService';
import { annoncerCourses, derniereReleve, noterReleve } from '../services/sonCourse';
import { activerTempsReel, ecouterTempsReel, tempsReelConnecte } from '../services/tempsReelCourses';

const INTERVALLE_MS = 15000;
// Temps réel connecté (services/tempsReelCourses.js) : relève espacée.
const INTERVALLE_TEMPS_REEL_MS = 30000;

/**
 * Veille des nouvelles courses, montée au niveau de l'app (App.js) : le son
 * d'une nouvelle course retentit quelle que soit la page ouverte (Revenus,
 * Profil, Messages, parcours de livraison). Quand l'accueil relève déjà les
 * courses (toutes les 15 s), la veille ne refait pas la requête.
 * Elle porte aussi le seul WebSocket des courses de l'app, ouvert tant que le
 * livreur est en ligne : une nouvelle course signalée par le serveur est
 * relevée aussitôt (sauf si l'accueil vient de le faire).
 */
export function useVeilleCourses(actif) {
  useEffect(() => {
    if (!actif) return undefined;
    let annule = false;
    activerTempsReel(true);
    const relever = async (force = false) => {
      if (AppState.currentState !== 'active') return;
      const intervalle = tempsReelConnecte() ? INTERVALLE_TEMPS_REEL_MS : INTERVALLE_MS;
      if (!force && Date.now() - derniereReleve() < intervalle - 3000) return;
      noterReleve();
      try {
        const res = await deliveryService.getAvailableOrders();
        if (annule) return;
        annoncerCourses(Array.isArray(res?.data) ? res.data : []);
      } catch {
        // Réseau coupé : nouvel essai au prochain passage.
      }
    };
    const minuteur = setInterval(() => relever(), INTERVALLE_MS);
    // Nouvelle course ou offre : relève immédiate, laissée à l'accueil s'il
    // l'a faite dans l'instant (il relève aussi à ces messages).
    let attente = null;
    const desabonner = ecouterTempsReel((message) => {
      if (message?.type !== 'new_order' && message?.type !== 'offer') return;
      if (attente) clearTimeout(attente);
      attente = setTimeout(() => {
        attente = null;
        if (!annule && Date.now() - derniereReleve() > 2000) relever(true);
      }, 300);
    });
    return () => {
      annule = true;
      clearInterval(minuteur);
      if (attente) clearTimeout(attente);
      desabonner();
      activerTempsReel(false);
    };
  }, [actif]);
}
