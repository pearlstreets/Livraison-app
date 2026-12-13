import { AppState, DeviceEventEmitter } from 'react-native';
import api, { rafraichirJetons } from './api';
import secureStorage from './secureStorage';

// Temps réel des courses : un seul WebSocket pour toute l'app,
// wss://<hôte API>/ws/delivery/driver/?token=<jeton d'accès>
// (DeliveryApp/consumers.py). Messages reçus, relayés tels quels aux écrans
// abonnés (ecouterTempsReel) :
//   { type: 'connected', driver_id }
//   { type: 'new_order', order }              course ajoutée au pool
//   { type: 'order_cancelled', order_id }     course retirée du pool
//   { type: 'order_taken', order_id }         course prise par un livreur
//   { type: 'offer', order_id, expires_at, order }  offre réservée à ce livreur
// C'est un plus : la relève des courses (15 s, 30 s socket connecté) reste le
// filet. Socket ouvert seulement livreur en ligne et app au premier plan ;
// reconnexion de plus en plus espacée (1, 2, 5, 10 puis 30 s).

const EVENEMENT = 'tempsReelCourses';
const DELAIS_S = [1, 2, 5, 10, 30];

let voulu = false;
let socket = null;
let connecte = false;
let essai = 0;
let minuteur = null;
// Jeton déjà renouvelé depuis la dernière connexion réussie : un second refus
// du serveur (compte coupé, pas livreur) arrête les essais jusqu'au prochain
// passage en ligne ou retour au premier plan.
let jetonRenouvele = false;
// Chaque ouverture ou fermeture invalide les ouvertures encore en route.
let generation = 0;
let abonnementEtat = null;

// Hôte de l'API (services/api.js) en ws:// ou wss://.
function adresseSocket(jeton) {
  const base = String(api.defaults.baseURL || '').replace(/\/+$/, '').replace(/^http/, 'ws');
  return `${base}/ws/delivery/driver/?token=${encodeURIComponent(jeton)}`;
}

function emettre(message) {
  try { DeviceEventEmitter.emit(EVENEMENT, message); } catch { /* aucun écran abonné */ }
}

function annulerMinuteur() {
  if (minuteur) clearTimeout(minuteur);
  minuteur = null;
}

function planifier(delaiS) {
  annulerMinuteur();
  if (!voulu) return;
  const d = delaiS != null ? delaiS : DELAIS_S[Math.min(essai, DELAIS_S.length - 1)];
  essai += 1;
  minuteur = setTimeout(() => { minuteur = null; ouvrir(); }, d * 1000);
}

function fermer() {
  generation += 1;
  annulerMinuteur();
  const s = socket;
  socket = null;
  connecte = false;
  if (s) {
    try { s.close(1000); } catch { /* déjà fermé */ }
  }
}

// `avaitConnecte` : faux si le serveur a refusé la poignée de main (il ferme
// alors avant d'accepter, l'app ne voit souvent qu'un code 1006).
function surFermeture(code, avaitConnecte) {
  if (!voulu) return;
  // Pas un livreur : inutile d'insister.
  if (code === 4004) return;
  const refusJeton = code === 4001 || code === 4003;
  // Jeton absent, expiré ou refusé : renouvelé une fois par le mécanisme de l'API.
  if ((refusJeton || !avaitConnecte) && !jetonRenouvele) {
    jetonRenouvele = true;
    const gen = generation;
    rafraichirJetons()
      .then((jeton) => {
        if (gen !== generation || !voulu) return;
        if (jeton) planifier(0);
        else { jetonRenouvele = false; planifier(); }
      })
      .catch((e) => {
        if (gen !== generation || !voulu) return;
        // Session refusée (400/401) : l'API déconnectera le livreur au
        // prochain appel. Réseau coupé ou serveur indisponible (5xx) : le
        // renouvellement n'a pas eu lieu, il sera retenté au prochain essai.
        const statut = e?.response?.status;
        if (statut === 400 || statut === 401) return;
        jetonRenouvele = false;
        planifier();
      });
    return;
  }
  // Refusé malgré un jeton neuf (compte coupé) : plus d'essai jusqu'au
  // prochain passage en ligne ou retour au premier plan.
  if (refusJeton) return;
  planifier();
}

function ouvrir() {
  if (!voulu || socket || AppState.currentState === 'background') return;
  annulerMinuteur();
  generation += 1;
  const gen = generation;
  (async () => {
    let jeton = null;
    try { jeton = await secureStorage.getSecure('accessToken'); } catch { /* sans jeton */ }
    if (gen !== generation || !voulu || socket) return;
    if (!jeton) return;
    let s;
    try {
      s = new WebSocket(adresseSocket(jeton));
    } catch {
      planifier();
      return;
    }
    socket = s;
    let aConnecte = false;
    s.onmessage = (ev) => {
      if (socket !== s) return;
      let message;
      try { message = JSON.parse(ev?.data); } catch { return; }
      if (!message || typeof message !== 'object' || typeof message.type !== 'string') return;
      if (message.type === 'connected') {
        connecte = true;
        aConnecte = true;
        essai = 0;
        jetonRenouvele = false;
      }
      emettre(message);
    };
    s.onerror = () => { /* suivi de onclose */ };
    s.onclose = (ev) => {
      if (socket !== s) return;
      socket = null;
      connecte = false;
      surFermeture(ev?.code, aConnecte);
    };
  })();
}

function surEtatApp(etat) {
  if (etat === 'active') {
    essai = 0;
    jetonRenouvele = false;
    ouvrir();
  } else if (etat === 'background') {
    fermer();
  }
}

// Allume (livreur connecté et en ligne) ou éteint le temps réel.
export function activerTempsReel(actif) {
  const suivant = !!actif;
  if (suivant === voulu) return;
  voulu = suivant;
  if (voulu) {
    essai = 0;
    jetonRenouvele = false;
    if (!abonnementEtat) abonnementEtat = AppState.addEventListener('change', surEtatApp);
    ouvrir();
  } else {
    if (abonnementEtat) abonnementEtat.remove();
    abonnementEtat = null;
    fermer();
  }
}

// Vrai quand le socket est connecté (message « connected » reçu).
export function tempsReelConnecte() {
  return connecte;
}

// Abonnement aux messages du serveur ; renvoie la fonction de désabonnement.
export function ecouterTempsReel(fn) {
  const abonnement = DeviceEventEmitter.addListener(EVENEMENT, fn);
  return () => abonnement.remove();
}

// Nouvelle course signalée hors socket (push reçue app ouverte) : même
// traitement qu'un « new_order » du serveur.
export function signalerNouvelleCourse() {
  emettre({ type: 'new_order', source: 'push' });
}

// Identifiant de course comparé aux messages du serveur : `order_id` envoyé
// à POST /api/v1/delivery/accept/ (adaptAssignment, écran des courses).
export function idCourse(course) {
  const v = course?.order_id != null ? course.order_id : course?.id;
  return v == null ? '' : String(v);
}
