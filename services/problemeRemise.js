import AsyncStorage from '@react-native-async-storage/async-storage';
import api from './api';

// Problème à la remise signalé par le livreur (course boutique, 15/12/2026) :
// POST assignments/<id>/probleme-remise/ avec `motif` et `description`. Le
// serveur annule la course, crée le ticket support et prévient l'équipe (et
// rembourse le client s'il refuse la commande). Rejouer l'appel ne refait
// rien (`already_done`).
//
// Réseau coupé ou erreur serveur (5xx) : le signalement est gardé sur le
// téléphone et renvoyé plus tard, jamais perdu.

const CLE_FILE = 'pearl_problemes_remise_en_attente';

// Motifs de l'écran « Problème de code » → motifs du serveur.
const MOTIFS = {
  client_refuse: 'client_refuse',
  wrong_code: 'mauvais_code',
  no_code: 'code_absent',
  other: 'autre',
  // Client absent sans retour au commerçant : dossier confié à l'équipe.
  client_absent: 'autre',
};

export function motifProblemeRemise(probleme) {
  return MOTIFS[probleme] || 'autre';
}

async function lireFile() {
  try {
    const brut = await AsyncStorage.getItem(CLE_FILE);
    const liste = brut ? JSON.parse(brut) : [];
    return Array.isArray(liste) ? liste : [];
  } catch {
    return [];
  }
}

async function ecrireFile(liste) {
  try {
    await AsyncStorage.setItem(CLE_FILE, JSON.stringify(liste.slice(-20)));
  } catch {
    // Stockage indisponible : rien de plus à faire, le livreur n'est pas bloqué.
  }
}

let fileVerrou = Promise.resolve();
function modifierFile(changer) {
  const suite = fileVerrou.then(async () => {
    const liste = await lireFile();
    await ecrireFile(changer(liste));
  });
  fileVerrou = suite.catch(() => {});
  return suite;
}

function envoyerUneFois({ assignmentId, motif, description }) {
  return api.post(
    `/api/v1/delivery/assignments/${assignmentId}/probleme-remise/`,
    { motif, description: String(description || '').slice(0, 2000) },
    { timeout: 15000 },
  );
}

// À garder pour plus tard : réseau coupé, délai dépassé, 5xx, 408, 429.
function aRenvoyer(err) {
  if (!err || err.isNetworkError) return true;
  const code = err.status;
  return !code || code >= 500 || code === 408 || code === 429;
}

const memeCourse = (a, b) => String(a.assignmentId) === String(b.assignmentId);

// Renvoie les signalements gardés (ouverture de l'écran de course, de la
// liste des courses, nouvel envoi). Un seul renvoi à la fois. Ne rejette
// jamais.
let renvoiEnCours = null;
export function renvoyerProblemesRemiseEnAttente() {
  if (!renvoiEnCours) {
    renvoiEnCours = (async () => {
      await fileVerrou;
      const liste = await lireFile();
      if (!liste.length) return;
      const finis = [];
      for (const p of liste) {
        try {
          await envoyerUneFois(p);
          finis.push(p);
        } catch (err) {
          // Refus définitif (course déjà close, inconnue...) : inutile de réessayer.
          if (!aRenvoyer(err)) finis.push(p);
        }
      }
      if (finis.length) await modifierFile((actuelle) => actuelle.filter((p) => !finis.some((f) => memeCourse(f, p) && f.at === p.at)));
    })().catch(() => {}).finally(() => { renvoiEnCours = null; });
  }
  return renvoiEnCours;
}

// Signale le problème. Résout :
// - { etat: 'ok', reponse }        enregistré par le serveur (ou déjà fait) ;
// - { etat: 'en_attente' }         gardé sur le téléphone, renvoyé plus tard ;
// - { etat: 'refus', erreur }      refus définitif du serveur (4xx) ;
// - { etat: 'absent', erreur }     serveur sans cette adresse (ancienne version).
// Ne rejette jamais.
export async function signalerProblemeRemise(assignmentId, probleme, description) {
  const envoi = { assignmentId, motif: motifProblemeRemise(probleme), description: String(description || '').slice(0, 2000), at: Date.now() };
  renvoyerProblemesRemiseEnAttente();
  try {
    const res = await envoyerUneFois(envoi);
    return { etat: 'ok', reponse: res?.data || null };
  } catch (err) {
    if (aRenvoyer(err)) {
      await modifierFile((liste) => [...liste.filter((p) => !memeCourse(p, envoi)), envoi]);
      return { etat: 'en_attente' };
    }
    // 404 sans code : route inconnue du serveur (pas encore à jour).
    if (err.status === 404 && err.code !== 'introuvable') return { etat: 'absent', erreur: err };
    return { etat: 'refus', erreur: err };
  }
}
