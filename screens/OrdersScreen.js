import React, { useEffect, useMemo, useRef, useState, useCallback } from 'react';
import { ScrollView, FlatList, View, Text, StyleSheet, Platform, Switch, TouchableOpacity, Pressable, Dimensions, Alert, AppState, DeviceEventEmitter } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { dirIcon } from '../lib/rtl';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import StatusBarShield from '../components/StatusBarShield';
import { useFocusEffect, useIsFocused } from '@react-navigation/native';
import OrderCard from '../components/OrderCard';
import CarteDemandeVue from '../components/CarteDemandeVue';
import OffreCoursePopup from '../components/OffreCoursePopup';
import DetailsSheet from '../components/DetailsSheet';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { useCurrency } from '../contexts/CurrencyContext';
import { formatKm, formatMinutes } from '../lib/i18nFormat';
import { deliveryService } from '../services/deliveryService';
import { envoyerPosition, positionObligatoire } from '../services/positionLivreur';
import { ouvrirVerification } from '../services/identiteService';
import BandeauDocumentsSeuil, { BandeauCgu } from '../components/BandeauDocumentsSeuil';
import { chargerDocumentsSeuil, donneesConnues, ecouter, estDocumentsRequis, signalerDocumentsRequis } from '../services/documentsSeuil';
import { estStripeIncomplet, signalerStripeIncomplet } from '../services/versementsIncomplets';
import { chargerEtapes, cleCourse, enregistrerEtape, garderSeulement, lireEtape, oublierEtape } from '../services/etapesCourses';
import { annoncerCourses, derniereReleve, marquerCoursesAnnoncees, noterReleve } from '../services/sonCourse';
import { ecouterTempsReel, idCourse, tempsReelConnecte } from '../services/tempsReelCourses';
import { peutSimuler } from '../utils/simulation';
import { cguLivreurAFaire, cotransportAFaire, cotransportBloque, lireEtatCgu, motifCotransport, trajetsDe } from '../services/cotransport';
import NouvellesConditionsScreen from './NouvellesConditionsScreen';

// « Plus tard » choisi sur les nouvelles CGU : vaut jusqu'à la prochaine
// ouverture de l'app (variable du module, remise à zéro au lancement).
let cguReporteeCetteOuverture = false;
import { renvoyerProblemesRemiseEnAttente } from '../services/problemeRemise';
import StatutCotransportScreen from './StatutCotransportScreen';

// Libellé de l'étape en cours d'une course acceptée (index DeliveryFlow).
const ACTIVE_STEP_KEYS = ['pickup', 'enRoute', 'arrived', 'deliveryCode', 'deliveryDone'];

// Étape de l'écran de livraison qui correspond au statut serveur d'une course.
const ETAPE_DU_STATUT = { accepted: 0, picked_up: 1, in_transit: 1, arrived: 2 };
// Étape atteinte : celle gardée sur le téléphone, sinon celle du statut serveur.
function etapeCourse(order) {
  const garde = lireEtape(cleCourse(order));
  const duStatut = ETAPE_DU_STATUT[order?.status] ?? 0;
  return garde && typeof garde.step === 'number' ? Math.max(garde.step, duStatut) : duStatut;
}

/* === Zone d'approche (avant acceptation) ===
   Avant acceptation, le livreur n'a besoin que de la zone : quartier, ville et
   code postal. Ni nom, ni téléphone, ni numéro de rue. Les champs vides sont
   simplement ignorés pour ne jamais afficher un libellé vide. */
// Deux listes de courses aux mêmes données (objets simples d'adaptAssignment).
function memeListe(a, b) {
  if (a === b) return true;
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false;
  try {
    return JSON.stringify(a) === JSON.stringify(b);
  } catch {
    return false;
  }
}

function buildZoneLabel(a) {
  const ua = (a && a.user_address) || {};
  return [ua.road_area_colony, ua.city, ua.pincode || ua.postalCode]
    .map(v => (v == null ? '' : String(v).trim()))
    .filter(Boolean)
    .join(', ');
}

/* === Adaptateur backend assignment → forme attendue par OrderCard ===
   `revealCustomer` : vrai une fois la course acceptée (le backend envoie alors
   l'adresse complète et le téléphone). Faux pour la liste des disponibles. */
// Nombre fourni par le serveur (float ou chaîne décimale), sinon null.
function serverNumber(v) {
  if (v == null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

export function adaptAssignment(a, { revealCustomer = true } = {}) {
  const fee = typeof a.delivery_fee === 'number' ? a.delivery_fee : 0;
  const tip = typeof a.tip_amount === 'number' ? a.tip_amount : 0;
  // Bonus de demande (zone de forte demande), figé à l'acceptation.
  const bonus = serverNumber(a.bonus_demande) || 0;
  // Gain du livreur calculé par le serveur (frais + pourboire + bonus -
  // commission) : affiché tel quel. Repli sur frais + pourboire + bonus.
  const gainNet = serverNumber(a.gain_net);
  const total = gainNet != null ? gainNet : fee + tip + bonus;
  // Distance et temps calculés par le serveur : 0 = inconnu, donc non affiché.
  const distanceKm = serverNumber(a.distance_km);
  const etaMinutes = serverNumber(a.estimated_time_minutes);
  const items = Array.isArray(a.order_items)
    ? a.order_items.map(it => ({ name: it.name || '', qty: typeof it.quantity === 'number' ? it.quantity : 1 }))
    : [];
  // Avant acceptation : la zone remplace l'adresse de livraison si elle est
  // disponible, sinon on garde ce que le backend a envoyé (déjà restreint).
  const zone = revealCustomer ? '' : buildZoneLabel(a);
  const dropoff = revealCustomer ? (a.dropoff_address || '') : (zone || a.dropoff_address || '');
  return {
    // identifiants
    id: String(a.order_id || a.id || ''),   // clé numérique (accept / API)
    orderNumber: a.order_number || '',       // numéro OFFICIEL affiché (code marchand)
    _assignmentId: a.id,          // conservé pour les appels updateDeliveryStatus
    order_id: a.order_id,
    // affichage — vraie boutique (nom réel + image + adresse réelle du shop)
    restaurant: a.shop_name || a.pickup_address || '',
    shopName: a.shop_name || '',
    shopImage: a.shop_image || '',
    address: a.pickup_address || dropoff || '',
    dropoffAddress: dropoff,
    pickupAddress: a.pickup_address || '',
    distanceText: distanceKm > 0 ? formatKm(distanceKm.toFixed(1)) : '',
    etaText: etaMinutes > 0 ? formatMinutes(Math.round(etaMinutes)) : '',
    priceText: `${total.toFixed(2)} €`,
    priceEur: total,
    gainNet,
    bonusEur: bonus > 0 ? bonus : 0,
    delivery_fee: fee,
    tip_amount: tip,
    // Bonus compris dans le prix (zone calme), calculés serveur.
    bonus: Array.isArray(a.bonus?.details) ? a.bonus.details : [],
    // Heure à laquelle la commande sera prête en boutique (ISO UTC ou null).
    readyAt: a.ready_at || null,
    // Délais calculés par le serveur pour une course acceptée : étape en cours
    // (boutique avant récupération, client après), boutique, client.
    etapeEtaMinutes: serverNumber(a.etape_eta_minutes),
    etapeEtaAt: a.etape_eta_at || null,
    pickupEtaMinutes: serverNumber(a.pickup_eta_minutes),
    pickupEtaAt: a.pickup_eta_at || null,
    dropoffEtaMinutes: serverNumber(a.eta_minutes),
    dropoffEtaAt: a.eta_at || null,
    itemsCount: items.reduce((s, it) => s + it.qty, 0),
    items,
    // coordonnées
    dropoffLat: a.dropoff_lat,
    dropoffLng: a.dropoff_lng,
    pickupLat: a.pickup_lat,
    pickupLng: a.pickup_lng,
    // méta
    status: a.status || '',
    // Commande avec alcool : pièce d'identité contrôlée à la remise.
    contientAlcool: a.contient_alcool === true,
    // Arrivée chez le client (serveur), base du minuteur d'attente.
    arrivedAt: a.arrived_at || null,
    // Offre réservée à ce livreur pour un temps limité (fin donnée par le
    // serveur) : seule une telle offre a un compte à rebours et un refus auto.
    offerExpiresAt: a.offer_expires_at || null,
    delivery_code: a.delivery_code || '',
    // Options de remise posées par le commerçant (fragile / alcool / consigne
    // si le client est absent). Visibles dès le pool pour décider d'accepter.
    is_fragile: !!a.is_fragile,
    has_alcohol: !!a.has_alcohol,
    absent_policy: a.absent_policy || 'return',
    // Nom du client : jamais affiché tant que la course n'est pas acceptée.
    customer_name: revealCustomer ? (a.customer_name || '') : '',
    // Téléphone client : le backend l'expose dans user_address.phone_number
    // (une fois la course acceptée) → permet un vrai appel depuis l'app.
    customerPhone: revealCustomer
      ? ((a.user_address && (a.user_address.phone_number || a.user_address.phone)) || a.customer_phone
        || (a.recipient && a.recipient.phone) || '')
      : '',
    user_address: revealCustomer ? (a.user_address || {}) : {},
    created_at: a.created_at || '',
    // Envoi de documents et colis (coursier, sans boutique) : champs additifs
    // du serveur. Contacts (expéditeur, destinataire) seulement une fois la
    // course acceptée par ce livreur, le serveur les vide après la fin.
    serviceType: a.service_type || '',
    parcel: a.parcel && typeof a.parcel === 'object' ? a.parcel : null,
    leaveAtDoor: !!a.leave_at_door,
    proof: a.proof || '',
    pickupContact: revealCustomer && a.pickup_contact ? a.pickup_contact : null,
    pickupDetails: revealCustomer ? (a.pickup_details || '') : '',
    recipient: revealCustomer && a.recipient ? a.recipient : null,
    deliveryNotes: revealCustomer ? (a.delivery_notes || '') : '',
    // Accès au logement (étage, ascenseur, code d'entrée, bâtiment,
    // appartement, interphone, consignes) : livreur assigné seulement.
    access: revealCustomer && a.access && typeof a.access === 'object' ? a.access : null,
    // Statut de l'envoi coursier, dédommagement d'une annulation payée et
    // retour à l'expéditeur en cours (adresse, contact) : champs du serveur.
    courierStatus: a.courier_status || '',
    cancelFeePaid: a.cancel_fee_paid || null,
    returnToSender: a.return_to_sender === true,
    returnAddress: a.return_address || '',
    returnLat: a.return_lat ?? null,
    returnLng: a.return_lng ?? null,
    senderName: revealCustomer ? (a.sender_name || '') : '',
    senderPhone: revealCustomer ? (a.sender_phone || '') : '',
  };
}

/* ---------- Helpers clé ---------- */
const rint = (min, max) => Math.floor(Math.random()*(max-min+1))+min;

/* ---------- Mock generator (outil dev — simule une commande sans backend) ---------- */
const MOCK_RESTAURANTS = ['Burger Pearl', 'Pizza Marco', 'Sushi Yama', 'Tacos Express', 'Curry House', 'Le Petit Bistrot'];
// Adresses et VRAIES coordonnées des courses d'essai. ⛔ Même ordre que
// `ESSAI_RETRAITS` / `ESSAI_LIVRAISONS` du serveur (DeliveryApp/itineraire.py) :
// la carte demande le tracé par les rues avec `essai=<retrait>,<livraison>`.
const MOCK_PICKUPS = [
  { address: '12 Rue du Commerce, 75015 Paris', lat: 48.8469, lng: 2.2945 },
  { address: '34 Avenue Foch, 75116 Paris', lat: 48.8724, lng: 2.2840 },
  { address: '8 Rue de Rivoli, 75004 Paris', lat: 48.8553, lng: 2.3601 },
  { address: '45 Boulevard Haussmann, 75009 Paris', lat: 48.8735, lng: 2.3311 },
];
const MOCK_DROPOFFS = [
  { address: '56 Rue Lafayette, 75009 Paris', lat: 48.8751, lng: 2.3433 },
  { address: '21 Boulevard Voltaire, 75011 Paris', lat: 48.8649, lng: 2.3700 },
  { address: '7 Rue de la Roquette, 75011 Paris', lat: 48.8538, lng: 2.3713 },
  { address: '99 Avenue des Champs-Élysées, 75008 Paris', lat: 48.8718, lng: 2.3006 },
];
const MOCK_ITEMS_SETS = [
  [{ name: 'Burger Classique', qty: 1 }, { name: 'Frites', qty: 1 }, { name: 'Coca 33cl', qty: 1 }],
  [{ name: 'Pizza Margherita', qty: 1 }, { name: 'Tiramisu', qty: 1 }],
  [{ name: 'Sushi mix 12 pcs', qty: 1 }, { name: 'Soupe miso', qty: 2 }],
  [{ name: 'Tacos M', qty: 2 }, { name: 'Eau plate', qty: 1 }],
  [{ name: 'Poulet curry', qty: 1 }, { name: 'Naan', qty: 2 }, { name: 'Riz basmati', qty: 1 }],
];
const MOCK_CUSTOMERS = ['Sophie M.', 'Lucas D.', 'Léa P.', 'Hugo R.', 'Emma F.', 'Noah B.', 'Chloé V.'];
let __MOCK_SEQ = 1;
function makeMockOrder() {
  const pick = (a) => a[Math.floor(Math.random() * a.length)];
  const distance = +(0.8 + Math.random() * 5.2).toFixed(1);
  const eta = Math.round(8 + distance * 3);
  const fee = +(3 + Math.random() * 5).toFixed(2);
  const tip = Math.random() > 0.5 ? +(1 + Math.random() * 3).toFixed(2) : 0;
  const total = +(fee + tip).toFixed(2);
  const items = pick(MOCK_ITEMS_SETS);
  const iRetrait = Math.floor(Math.random() * MOCK_PICKUPS.length);
  const iLivraison = Math.floor(Math.random() * MOCK_DROPOFFS.length);
  const retrait = MOCK_PICKUPS[iRetrait];
  const livraison = MOCK_DROPOFFS[iLivraison];
  const seq = __MOCK_SEQ++;
  return {
    _isMock: true,
    _uid: `mock-${Date.now()}-${seq}`,
    id: `ESSAI-${String(seq).padStart(4, '0')}`,
    _assignmentId: `mock-asg-${seq}`,
    order_id: `mock-${seq}`,
    restaurant: pick(MOCK_RESTAURANTS),
    _essai: `${iRetrait},${iLivraison}`,
    address: livraison.address,
    dropoffAddress: livraison.address,
    pickupAddress: retrait.address,
    distanceText: formatKm(distance.toFixed(1)),
    etaText: formatMinutes(eta),
    priceText: `${total.toFixed(2)} €`,
    priceEur: total,
    delivery_fee: fee,
    tip_amount: tip,
    itemsCount: items.reduce((s, it) => s + it.qty, 0),
    items,
    dropoffLat: livraison.lat,
    dropoffLng: livraison.lng,
    pickupLat: retrait.lat,
    pickupLng: retrait.lng,
    status: 'available',
    delivery_code: String(Math.floor(1000 + Math.random() * 9000)),
    customer_name: pick(MOCK_CUSTOMERS),
    user_address: {},
    created_at: new Date().toISOString(),
  };
}

/* ---------- Écran ---------- */
export const orderKey = (o) => o?._uid || o?.id || o?.code;

// Refus 403 « driver_offline » : le serveur voit le livreur hors ligne.
function estHorsLigneServeur(e) {
  if (e?.status !== 403) return false;
  const d = e.serverData || {};
  return [e.code, d.code, d.error, d.detail].some((v) => v === 'driver_offline');
}

// Refus 409 « vehicle_cannot_carry » : envoi coursier que le véhicule du
// livreur ne peut pas porter (taille ou poids).
function estVehiculeInadapte(e) {
  if (e?.status !== 409) return false;
  const d = e.serverData || {};
  return [e.code, d.code, d.error, d.reason].some((v) => v === 'vehicle_cannot_carry');
}

// Refus 409 d'attente à l'acceptation : acceptation déjà en cours, course
// réservée quelques secondes à un autre livreur. La course reste disponible,
// rien n'est retiré.
function estAttenteAcceptation(e) {
  if (e?.status !== 409) return false;
  const d = e.serverData || {};
  if ([e.code, d.code].some((v) => v === 'acceptation_en_cours' || v === 'reservee_autre_livreur')) return true;
  const msg = String(d.message || '');
  return msg.includes('acceptation est déjà en cours') || msg.includes('reserved for another driver');
}

// Relève des courses : 15 s, 30 s quand le temps réel est connecté.
const RELEVE_MS = 15000;
const RELEVE_TEMPS_REEL_MS = 30000;

// Livraison pas encore ouverte : message d'ouverture pour tous.
const SIMULATION_POUR_TOUS = true;

export default function OrdersScreen({ navigation, route }) {
  const insets = useSafeAreaInsets();
  const { accountActive, addToHistory, isOnline, setIsOnline, user, refreshProfile } = useAuth();
  const { t, lang } = useLanguage();
  const { colors, dark } = useTheme();
  const { fmtPrice } = useCurrency();

  // CGU livreur à accepter : état lu sur le serveur (GET driver/cgu/).
  // undefined = pas encore lu, null = serveur muet (jamais bloquant).
  // Bloquant seulement si le serveur dit cgu_bloque ; sinon (délai de grâce)
  // écran une fois par ouverture avec « Plus tard », puis bandeau de rappel.
  const cguConcernee = cguLivreurAFaire(user) || motifCotransport(user) === 'cgu';
  const [etatCgu, setEtatCgu] = useState(undefined);
  useEffect(() => {
    if (!cguConcernee) return undefined;
    let actif = true;
    lireEtatCgu().then((e) => { if (actif) setEtatCgu(e); });
    return () => { actif = false; };
  }, [cguConcernee]);
  const [cguReportee, setCguReportee] = useState(cguReporteeCetteOuverture);
  const reporterCgu = useCallback(() => {
    cguReporteeCetteOuverture = true;
    setCguReportee(true);
  }, []);
  const cguBloque = etatCgu?.cgu_bloque === true;
  const finGraceCgu = useMemo(() => {
    if (!etatCgu?.cgu_en_grace || !etatCgu?.cgu_fin_grace) return '';
    const d = new Date(etatCgu.cgu_fin_grace);
    if (Number.isNaN(d.getTime())) return '';
    try { return d.toLocaleDateString(lang || 'fr', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return d.toISOString().slice(0, 10); }
  }, [etatCgu, lang]);
  const bandeauCgu = cguConcernee && !cguBloque && cguReportee
    ? <BandeauCgu date={finGraceCgu} onPress={() => { cguReporteeCetteOuverture = false; setCguReportee(false); }} />
    : null;
  // Couleurs du thème : en mode clair, valeurs identiques à l'écran d'origine.
  const styles = useMemo(() => makeStyles(colors, dark), [colors, dark]);
  const gris = dark ? colors.textMuted : '#888';
  const scrollRef = useRef(null);

  useFocusEffect(useCallback(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, []));

  // Documents demandés par le serveur (seuil de gains) : lus à chaque retour
  // sur l'accueil, une seule requête, et mis à jour après chaque envoi.
  const [docsSeuil, setDocsSeuil] = useState(donneesConnues);
  useEffect(() => ecouter(setDocsSeuil), []);
  useFocusEffect(useCallback(() => {
    chargerDocumentsSeuil();
  }, []));

  // --- Relève des courses disponibles quand En ligne, écran et app au premier plan ---
  const isFocused = useIsFocused();
  const [appAuPremierPlan, setAppAuPremierPlan] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const abo = AppState.addEventListener('change', (etat) => setAppAuPremierPlan(etat !== 'background'));
    return () => abo.remove();
  }, []);
  // Offre réservée à ce livreur annoncée par le temps réel ({ id, expiresAt }) :
  // mise en tête de liste, échéance du serveur si la relève ne la donne pas.
  const offreServeurRef = useRef(null);

  // Courses dont l'acceptation est partie : leur carte reste affichée,
  // bouton Accepter désactivé avec un indicateur (`acceptations`, état lu par
  // les cartes), jusqu'à la réponse. Courses en cours : jamais remontrées dans
  // les disponibles par un rafraîchissement.
  const acceptEnCours = useRef(new Set());
  const [acceptations, setAcceptations] = useState(() => new Set());
  const activeRef = useRef([]);

  const fetchAvailableOrders = useCallback(async () => {
    // Relève notée : la veille globale (App.js) ne la double pas.
    noterReleve();
    try {
      const res = await deliveryService.getAvailableOrders();
      const data = Array.isArray(res?.data) ? res.data : [];
      const exclues = new Set(activeRef.current.map(o => orderKey(o)));
      // Liste des disponibles : coordonnées client masquées tant que la course
      // n'est pas acceptée (zone + distance suffisent pour décider).
      let disponibles = data
        .filter(Boolean)
        .map(a => adaptAssignment(a, { revealCustomer: false }))
        .filter(o => !exclues.has(orderKey(o)));
      const offreServeur = offreServeurRef.current;
      if (offreServeur) {
        const fin = Date.parse(offreServeur.expiresAt || '');
        const i = disponibles.findIndex(o => idCourse(o) === offreServeur.id);
        if (Number.isFinite(fin) && fin <= Date.now()) offreServeurRef.current = null;
        else if (i >= 0) {
          const o = disponibles[i];
          const enTete = o.offerExpiresAt || !offreServeur.expiresAt ? o : { ...o, offerExpiresAt: offreServeur.expiresAt };
          disponibles = [enTete, ...disponibles.slice(0, i), ...disponibles.slice(i + 1)];
        }
      }
      // Même liste qu'avant (cas courant) : l'état est gardé tel quel, sans
      // redessiner l'accueil ni sa carte toutes les 15 s, même pendant un
      // mini-jeu ouvert dans un autre onglet (saccades).
      setAvailable(prev => (memeListe(prev, disponibles) ? prev : disponibles));
      // Son d'une nouvelle course, une fois par course, même si l'accueil
      // n'est pas affiché (services/sonCourse.js). App en arrière-plan : la
      // push a déjà sonné, les courses sont notées sans son au retour.
      if (AppState.currentState === 'active') annoncerCourses(disponibles);
      else marquerCoursesAnnoncees(disponibles);
    } catch {
      // Silencieux : on garde la liste actuelle plutôt que de crasher
    }
  }, []);

  const [detailsOrder, setDetailsOrder] = useState(null);
  const [detailsVisible, setDetailsVisible] = useState(false); //__DETAILS_STATE_ANCHOR

  const online = isOnline;
  const setOnline = setIsOnline;
  // Comme Uber : pas en ligne sans position. La position part d'abord, pour que
  // le serveur ait une position fraîche dès le passage en ligne.
  const passerEnLigne = useCallback(async () => {
    const coords = await positionObligatoire(t);
    if (!coords) return;
    if (coords.latitude != null) {
      await envoyerPosition(coords.latitude, coords.longitude, { forcer: true, mocked: coords.mocked });
    }
    setOnline(true);
  }, [t, setOnline]);
  const [active, setActive] = useState([]);           // En cours
  const [available, setAvailable] = useState([]);     // Disponibles (backend)
  const [mockOrders, setMockOrders] = useState([]);   // Disponibles simulées (dev)
  activeRef.current = active;
  // Relu au retour sur l'accueil : l'étape atteinte vit dans etapesCourses.
  const [, setRelecture] = useState(0);

  // Courses déjà acceptées, relues sur le serveur au lancement et à chaque
  // passage en ligne : une course en cours ne disparaît jamais de l'écran
  // (app fermée, téléphone redémarré). Réseau coupé : on garde l'affichage.
  const restaurerCourses = useCallback(async () => {
    await chargerEtapes();
    let liste;
    try {
      liste = await deliveryService.getActiveDeliveries();
    } catch {
      setRelecture(n => n + 1);
      return;
    }
    // Réponse inattendue : jamais de .map sur autre chose qu'un tableau.
    const courses = (Array.isArray(liste) ? liste : []).filter(Boolean).map(a => adaptAssignment(a));
    garderSeulement(courses.map(cleCourse));
    setActive(prev => [...courses, ...prev.filter(o => o._isMock)]);
    return courses;
  }, []);

  useEffect(() => {
    if (accountActive) restaurerCourses();
  }, [accountActive, online, restaurerCourses]);

  // Course annulée (notification course_cancelled ou course_annulee, App.js) :
  // retirée tout de suite de l'écran si elle y est, message traduit si
  // l'accueil est affiché (sinon l'écran de livraison le donne), liste relue.
  const accueilAfficheRef = useRef(isFocused);
  accueilAfficheRef.current = isFocused;
  // Même annulation reçue deux fois (réception puis toucher) : un seul message.
  const derniereAnnulation = useRef({ cle: '', le: 0 });
  useEffect(() => {
    const abo = DeviceEventEmitter.addListener('courseAnnulee', (d) => {
      try {
        const idA = d && d.assignment_id != null ? String(d.assignment_id) : '';
        const idO = d && d.order_id != null ? String(d.order_id) : '';
        if (idA || idO) {
          const visee = (o) => !!o && ((idA && String(o._assignmentId ?? '') === idA) || (idO && String(o.order_id ?? o.id ?? '') === idO));
          setActive(prev => (Array.isArray(prev) && prev.some(visee) ? prev.filter(o => !visee(o)) : prev));
          setAvailable(prev => (Array.isArray(prev) && prev.some(visee) ? prev.filter(o => !visee(o)) : prev));
        }
        const cleAnnulation = `${idA}|${idO}`;
        const dejaVue = derniereAnnulation.current.cle === cleAnnulation && Date.now() - derniereAnnulation.current.le < 15000;
        derniereAnnulation.current = { cle: cleAnnulation, le: Date.now() };
        if (accueilAfficheRef.current && !dejaVue) Alert.alert(t('courseAnnuleeTitre'), t('courseAnnuleeParCommande'));
      } catch (_) {}
      if (accountActive) restaurerCourses();
    });
    return () => abo.remove();
  }, [accountActive, restaurerCourses, t]);

  const addMockOrder = useCallback(() => {
    setMockOrders(prev => [makeMockOrder(), ...prev]);
  }, []);

  // Course d'essai demandée depuis l'écran Mini-jeux (« Simuler une course »),
  // réservée au compte King et aux builds de développement : une seule fois,
  // et passage en ligne si besoin, sinon la course n'apparaîtrait pas.
  const canSimulate = peutSimuler(user);
  useEffect(() => {
    const demande = route?.params?.simulerCourse;
    if (!demande) return;
    navigation.setParams({ simulerCourse: undefined });
    if (!canSimulate) return;
    addMockOrder();
    if (!online) passerEnLigne();
  }, [route?.params?.simulerCourse]);

  const displayedAvailable = useMemo(() => [...mockOrders, ...available], [mockOrders, available]);

  // Handle completed order from DeliveryFlow
  useEffect(() => {
    const completedOrder = route?.params?.completedOrder;
    if (completedOrder) {
      const key = orderKey(completedOrder);
      setActive(prev => prev.filter(o => orderKey(o) !== key));
      oublierEtape(cleCourse(completedOrder));
      addToHistory(completedOrder);
      navigation.setParams({ completedOrder: undefined });
    }
  }, [route?.params?.completedOrder]);

  // Handle cancelled order from DeliveryFlow
  useEffect(() => {
    const cancelledOrder = route?.params?.cancelledOrder;
    if (cancelledOrder) {
      const key = orderKey(cancelledOrder);
      setActive(prev => prev.filter(o => orderKey(o) !== key));
      oublierEtape(cleCourse(cancelledOrder));
      addToHistory(cancelledOrder);
      navigation.setParams({ cancelledOrder: undefined });
    }
  }, [route?.params?.cancelledOrder]);

  // Retour depuis l'écran de livraison : étape atteinte relue (etapesCourses).
  useEffect(() => {
    const unsubscribe = navigation.addListener('focus', () => setRelecture(n => n + 1));
    return unsubscribe;
  }, [navigation]);

  // Relève toutes les 15 s (30 s temps réel connecté) quand En ligne, accueil
  // affiché et app au premier plan ; ailleurs, la veille de l'app (App.js)
  // garde le son des nouvelles courses. Retour sur l'accueil ou dans l'app
  // (par exemple après un refus depuis un mini-jeu) : relève aussitôt.
  useEffect(() => {
    if (!online) {
      setAvailable([]);
      return undefined;
    }
    if (!isFocused || !appAuPremierPlan) return undefined;
    let annule = false;
    let minuteur = null;
    const tour = async () => {
      await fetchAvailableOrders();
      if (annule) return;
      minuteur = setTimeout(tour, tempsReelConnecte() ? RELEVE_TEMPS_REEL_MS : RELEVE_MS);
    };
    tour();
    return () => {
      annule = true;
      if (minuteur) clearTimeout(minuteur);
    };
  }, [online, isFocused, appAuPremierPlan, fetchAvailableOrders]);

  const onAccept = useCallback(async (order) => {
    const key = orderKey(order);
    // Commande simulée : aucun appel backend, transition directe vers active
    if (order?._isMock) {
      setMockOrders(prev => prev.filter(o => orderKey(o) !== key));
      const accepted = { ...order, status: 'accepted' };
      setActive(prev => [accepted, ...prev]);
      enregistrerEtape(cleCourse(accepted), { step: 0, statut: 'accepted' });
      navigation.navigate('DeliveryFlow', { order: accepted });
      return;
    }
    // Une seule demande par course, même sur un double appui.
    if (acceptEnCours.current.has(key)) return false;
    acceptEnCours.current.add(key);
    setAcceptations(new Set(acceptEnCours.current));
    // Retirée des disponibles une fois acceptée, ou si elle n'est plus pour lui.
    const retirer = () => setAvailable(prev => prev.filter(o => orderKey(o) !== key));
    try {
      const res = await deliveryService.acceptDelivery(order.order_id);
      retirer();
      const assignment = res?.data ? adaptAssignment(res.data) : { ...order, status: 'accepted' };
      setActive(prev => [assignment, ...prev.filter(o => orderKey(o) !== orderKey(assignment))]);
      enregistrerEtape(cleCourse(assignment), { step: 0, statut: 'accepted' });
      navigation.navigate('DeliveryFlow', { order: assignment });
      return true;
    } catch (e) {
      // Réponse perdue ou course déjà attribuée : elle est peut-être à ce
      // livreur (premier envoi reçu par le serveur), ses courses en cours sont
      // relues ; trouvée, on l'ouvre comme une acceptation réussie.
      if (e?.isNetworkError || e?.status === 409) {
        const courses = await restaurerCourses();
        const aLui = Array.isArray(courses) && courses.find(o => idCourse(o) === idCourse(order));
        if (aLui) {
          retirer();
          enregistrerEtape(cleCourse(aLui), { step: 0, statut: 'accepted' });
          navigation.navigate('DeliveryFlow', { order: aLui });
          return true;
        }
      }
      // Livreur hors ligne pour le serveur : message, le profil relu remet
      // l'état En ligne à jour. La course reste proposée.
      if (estHorsLigneServeur(e)) {
        setAvailable(prev => (prev.some(o => orderKey(o) === key) ? prev : [order, ...prev]));
        Alert.alert(t('error'), t('acceptDriverOffline'));
        if (typeof refreshProfile === 'function') refreshProfile().catch(() => {});
        return false;
      }
      // Versements Stripe pas encore prêts : la course reste proposée, accès
      // direct à la configuration des versements.
      if (estStripeIncomplet(e)) {
        setAvailable(prev => (prev.some(o => orderKey(o) === key) ? prev : [order, ...prev]));
        signalerStripeIncomplet(t);
        return false;
      }
      // Attente côté serveur (acceptation en cours, course réservée) : la
      // course reste proposée, le livreur réessaie.
      if (estAttenteAcceptation(e)) {
        setAvailable(prev => (prev.some(o => orderKey(o) === key) ? prev : [order, ...prev]));
        Alert.alert(e.serverMessage || t('retry'));
        return false;
      }
      // Course prise par un autre livreur, retirée ou refusée pour ce
      // livreur : elle ne revient pas. Autre échec : remise dans la liste.
      const plusPourLui = [403, 404, 409, 423].includes(e?.status);
      if (plusPourLui) retirer();
      else setAvailable(prev => (prev.some(o => orderKey(o) === key) ? prev : [order, ...prev]));
      // Vérification d'identité en attente ou compte bloqué : plus de nouvelle course.
      if (e?.status === 423) {
        Alert.alert(t('idvTitre'), e.serverMessage || t('idvAcceptRefuse'), [
          { text: t('cancel'), style: 'cancel' },
          { text: t('idvOuvrir'), onPress: () => ouvrirVerification(e.identite || null) },
        ]);
        return false;
      }
      // Envoi coursier trop grand ou trop lourd pour le véhicule du livreur.
      if (estVehiculeInadapte(e)) Alert.alert(t('courierVehicleCannotCarryTitle'), t('courierVehicleCannotCarry'));
      // Documents demandés par le serveur : pas d'erreur générique.
      else if (estDocumentsRequis(e)) signalerDocumentsRequis(e, t);
      else if (e?.status === 409 || e?.status === 404) Alert.alert(t('error'), t('orderNoLongerAvailable'));
      else if (e?.isNetworkError) Alert.alert(t('error'), t('errorNetwork'));
      else Alert.alert(t('error'), (e?.status === 403 && e.serverMessage) || t('acceptOrderError'));
      // Refus lié au statut (plafond, trajets, CGU) : le profil relu affiche
      // tout de suite l'écran qui explique quoi faire.
      if (e?.status === 403 && typeof refreshProfile === 'function') refreshProfile().catch(() => {});
      return false;
    } finally {
      acceptEnCours.current.delete(key);
      setAcceptations(new Set(acceptEnCours.current));
    }
  }, [navigation, t, restaurerCourses, refreshProfile]);

  // Problèmes à la remise signalés hors réseau : renvoyés à l'ouverture.
  useEffect(() => { renvoyerProblemesRemiseEnAttente(); }, []);

  const onResumeActive = useCallback((order) => {
    navigation.navigate('DeliveryFlow', { order, initialStep: etapeCourse(order) });
  }, [navigation]);

  const onDecline = useCallback(async (order) => {
    const key = orderKey(order);
    setAvailable(prev => prev.filter(o => orderKey(o) !== key));
    setMockOrders(prev => prev.filter(o => orderKey(o) !== key));
    // Refus RÉEL de l'offre chronométrée → le backend la ré-offre au suivant.
    try { if (order?.order_id) await deliveryService.declineDelivery(order.order_id); } catch (e) {}
  }, []);

    const keyOf = (o, i) => String(o?._uid || o?.id || o?.code || `order-${i}`);

  const onOpen = useCallback((order)=>{ setDetailsOrder(order); setDetailsVisible(true); }, []);

  // Course acceptée ou ouverte depuis la fenêtre d'un mini-jeu
  // (components/AlerteCourseJeu.js) : même parcours qu'ici, une seule fois.
  useEffect(() => {
    const order = route?.params?.accepterCourse;
    if (!order) return;
    navigation.setParams({ accepterCourse: undefined });
    offresVues.current.add(String(orderKey(order)));
    setOffre(o => (o && orderKey(o) === orderKey(order) ? null : o));
    onAccept(order);
  }, [route?.params?.accepterCourse]);
  useEffect(() => {
    const order = route?.params?.ouvrirCourse;
    if (!order) return;
    navigation.setParams({ ouvrirCourse: undefined });
    offresVues.current.add(String(orderKey(order)));
    setOffre(o => (o && orderKey(o) === orderKey(order) ? null : o));
    onOpen(order);
  }, [route?.params?.ouvrirCourse]);

  // Accueil sans course en cours : la carte de la demande (même vue que le
  // bouton carte), demande du 05/11/2026. Les courses proposées arrivent en
  // cartes par-dessus. L'icône liste revient à la liste.
  const [vueListe, setVueListe] = useState(false);
  const carteVide = active.length === 0;

  // Fenêtre « Nouvelle course » : chaque course proposée s'ouvre une fois.
  const offresVues = useRef(new Set());
  const [offre, setOffre] = useState(null);
  // Stable : le minuteur de la fenêtre ne repart pas à chaque rendu.
  const fermerOffre = useCallback(() => setOffre(null), []);
  useEffect(() => {
    if (!online || !carteVide || offre) return;
    const nouvelle = displayedAvailable.find((o, i) => !offresVues.current.has(keyOf(o, i)));
    if (nouvelle) {
      offresVues.current.add(keyOf(nouvelle, displayedAvailable.indexOf(nouvelle)));
      setOffre(nouvelle);
    }
  }, [displayedAvailable, online, carteVide, offre]);
  // Course retirée (prise par un autre, expirée) : la fenêtre se ferme.
  // Comparaison par clé : la relève des 15 s recrée les objets, la fenêtre ne
  // doit pas se fermer pour autant tant que la course est toujours proposée.
  const cleOffre = offre ? orderKey(offre) : null;
  useEffect(() => {
    if (offre && !displayedAvailable.some(o => (cleOffre != null ? orderKey(o) === cleOffre : o === offre))) setOffre(null);
  }, [displayedAvailable, offre, cleOffre]);
  const estOffre = (o) => !!offre && (cleOffre != null ? orderKey(o) === cleOffre : o === offre);

  // Temps réel (services/tempsReelCourses.js), clé comparée : `order_id`
  // envoyé à l'acceptation (idCourse). Course retirée du pool ou prise par un
  // autre : retirée tout de suite, sa fenêtre et sa fiche se ferment. Nouvelle
  // course ou offre réservée : liste relue, l'offre en tête avec l'échéance
  // du serveur. Reconnexion : liste relue si elle date.
  const detailsOrderRef = useRef(null);
  detailsOrderRef.current = detailsOrder;
  useEffect(() => {
    if (!online) return undefined;
    let attente = null;
    const relire = () => {
      if (attente) clearTimeout(attente);
      attente = setTimeout(() => { attente = null; fetchAvailableOrders(); }, 300);
    };
    const desabonner = ecouterTempsReel((m) => {
      const type = m?.type;
      const id = m?.order_id == null ? '' : String(m.order_id);
      if (type === 'order_cancelled' || type === 'order_taken') {
        if (!id) return;
        if (offreServeurRef.current?.id === id) offreServeurRef.current = null;
        setAvailable(prev => (prev.some(o => idCourse(o) === id) ? prev.filter(o => idCourse(o) !== id) : prev));
        if (detailsOrderRef.current && idCourse(detailsOrderRef.current) === id) setDetailsVisible(false);
      } else if (type === 'offer') {
        if (id) {
          offreServeurRef.current = { id, expiresAt: typeof m.expires_at === 'string' ? m.expires_at : null };
          // L'offre s'ouvre en fenêtre même si la course a déjà été montrée ;
          // une fenêtre sans compte à rebours lui laisse la place.
          offresVues.current.delete(id);
          setOffre(o => (o && !o.offerExpiresAt ? null : o));
        }
        relire();
      } else if (type === 'new_order') {
        relire();
      } else if (type === 'connected' && Date.now() - derniereReleve() > 5000) {
        relire();
      }
    });
    return () => {
      if (attente) clearTimeout(attente);
      desabonner();
    };
  }, [online, fetchAvailableOrders]);

  if (!accountActive) {
    return (
      <View style={[styles.deactivatedContainer, { paddingTop: insets.top + 16 }]}>
        <Ionicons name="lock-closed" size={48} color={colors.danger} />
        <Text style={styles.deactivatedTitle}>{t('accountDeactivated')}</Text>
        <Text style={styles.deactivatedSub}>{t('accountDeactivatedMsg')}</Text>
      </View>
    );
  }

  // Livreur particulier : nouvelles conditions (CGU, trajets) avant l'accueil.
  // Jamais pendant une course en cours, qui reste accessible.
  // Tous les statuts (15/12/2026) : CGU livreur et mandat de facturation à
  // accepter, même écran sans les trajets.
  // Trajets du particulier manquants : écran bloquant comme avant. CGU seules :
  // bloquant si cgu_bloque, sinon une fois par ouverture avec « Plus tard ».
  const trajetsManquants = cotransportAFaire(user) && trajetsDe(user).length === 0;
  if (active.length === 0 && (trajetsManquants || (cguConcernee && (cguBloque || (etatCgu !== undefined && !cguReportee))))) {
    return (
      <NouvellesConditionsScreen
        etatInitial={etatCgu}
        onPlusTard={!trajetsManquants && !cguBloque ? reporterCgu : undefined}
      />
    );
  }
  // Pays, véhicule ou attestation d'assurance : ce qu'il faut faire pour livrer.
  if (cotransportBloque(user) && active.length === 0) {
    return <StatutCotransportScreen navigation={navigation} />;
  }

  if (carteVide && !vueListe) {
    return (
      <CarteDemandeVue
        navigation={navigation}
        onList={() => setVueListe(true)}
        onStatusPress={() => (online ? setOnline(false) : passerEnLigne())}
      >
        <BandeauDocumentsSeuil donnees={docsSeuil} onPress={() => navigation.navigate('DocumentsSeuil')} />
        {bandeauCgu}
        {!online && (
          <Pressable style={[styles.goOnlineBtn, { marginHorizontal: 0, marginBottom: 0 }]} onPress={passerEnLigne}>
            <Ionicons name="power" size={20} color="#fff" style={{ marginRight: 8 }} />
            <Text style={styles.goOnlineBtnTxt}>{t('goOnline')}</Text>
          </Pressable>
        )}
        {online && displayedAvailable.length > 0 && (
          <FlatList
            style={{ maxHeight: Dimensions.get('window').height * 0.45 }}
            showsVerticalScrollIndicator={false}
            data={displayedAvailable}
            extraData={[cleOffre, acceptations]}
            keyExtractor={keyOf}
            // La course de la fenêtre « Nouvelle course » n'est pas répétée derrière elle.
            renderItem={({ item }) => (estOffre(item) ? null : (
              <View style={styles.cardWrap}>
                <OrderCard order={item} onAccept={onAccept} onDecline={onDecline} onOpen={onOpen} enAcceptation={acceptations.has(orderKey(item))} />
              </View>
            ))}
          />
        )}
        <DetailsSheet visible={detailsVisible} order={detailsOrder} onClose={() => setDetailsVisible(false)} />
        <OffreCoursePopup order={offre} onAccept={onAccept} onDecline={onDecline} onOpen={onOpen} onClose={fermerOffre} />
      </CarteDemandeVue>
    );
  }

  return (
    <>
    <ScrollView
      ref={scrollRef}
      contentContainerStyle={[styles.container, { paddingTop: insets.top + 12, flexGrow: 1 }]}
      alwaysBounceVertical={Platform.OS === 'ios'}
      showsVerticalScrollIndicator={false}
    >
      {/* Bandeau En ligne / Hors ligne */}
      <View style={[styles.onlineCard, !online && { borderWidth: 1, borderColor: dark ? colors.borderStrong : '#E6E8EB' }]}>
        {/* Icône carte tout à gauche, puis l'état. */}
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Pressable style={styles.mapBtn} onPress={() => (carteVide ? setVueListe(false) : navigation.navigate('Heatmap'))}>
            <Ionicons name="map" size={18} color="#FF6A13" />
          </Pressable>
          <Text style={[styles.onlineText, !online && { color: colors.textFaint }]}>{online ? t('online') : t('offline')}</Text>
        </View>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12 }}>
          <Switch
            value={online}
            onValueChange={(val) => {
              if (!val && active.length > 0) {
                Alert.alert(t('cannotGoOfflineTitle') || 'Impossible', t('cannotGoOfflineMsg') || 'Vous avez une commande en cours. Terminez-la avant de passer hors ligne.');
                return;
              }
              if (val) passerEnLigne();
              else setOnline(false);
            }}
            trackColor={{ true: '#FF6A13', false: dark ? colors.borderStrong : '#E6E8EB' }}
            thumbColor={online ? '#fff' : '#fff'}
          />
        </View>
      </View>

      <BandeauDocumentsSeuil donnees={docsSeuil} onPress={() => navigation.navigate('DocumentsSeuil')} />
      {bandeauCgu}

      {/* Hors ligne message — centered vertically */}
      {!online && active.length === 0 && (
        <View style={{ alignItems: 'center', justifyContent: 'center', flex: 1, minHeight: 240 }}>
          <Ionicons name="moon-outline" size={48} color={colors.chevron} />
          <Text style={styles.offlineTitle}>{t('youAreOffline')}</Text>
          <Text style={styles.offlineSub}>{t('offlineMsg')}</Text>
        </View>
      )}

      {/* Bottom go-online button */}
      {!online && (
        <Pressable style={styles.goOnlineBtn} onPress={passerEnLigne}>
          <Ionicons name="power" size={20} color="#fff" style={{ marginRight: 8 }} />
          <Text style={styles.goOnlineBtnTxt}>{t('goOnline')}</Text>
        </Pressable>
      )}

      {/* En cours */}
      {active.length > 0 && (
        <>
          <Text style={styles.sectionTitle}>{t('inProgress')}</Text>
          <View style={styles.cardsBlock}>
            {active.map((order, i) => {
              const stepInfo = { stepIndex: etapeCourse(order) };
              return (
                <Pressable key={keyOf(order, i)} style={styles.cardWrap} onPress={() => onResumeActive(order)}>
                  <View style={styles.activeCard}>
                    {/* Step status badge */}
                    <View style={styles.activeStepBadge}>
                      <Ionicons name={
                        stepInfo?.stepIndex === 0 ? 'storefront-outline' :
                        stepInfo?.stepIndex === 1 ? ({ car: 'car', walk: 'walk' }[user?.vehicle] || 'bicycle') :
                        stepInfo?.stepIndex === 2 ? 'location' :
                        stepInfo?.stepIndex === 3 ? 'keypad' : 'checkmark-circle'
                      } size={14} color="#fff" />
                      <Text style={styles.activeStepText}>{t(ACTIVE_STEP_KEYS[stepInfo?.stepIndex || 0] || 'pickup')}</Text>
                    </View>
                    {/* Order info */}
                    <View style={styles.activeHeader}>
                      {/* Numéro officiel de commande (comme la carte), puis gain en devise du livreur. */}
                      <Text style={styles.activeCode} numberOfLines={1}>{order.orderNumber || order.id || order.code}</Text>
                      <Text style={styles.activePrice}>{order.priceEur != null ? fmtPrice(order.priceEur) : (order.priceText || order.price)}</Text>
                    </View>
                    <View style={styles.activeDetailRow}>
                      <Ionicons name="storefront-outline" size={14} color={gris} />
                      <Text style={styles.activeDetailText} numberOfLines={1}>{order.restaurant || order.merchantName}</Text>
                    </View>
                    <View style={styles.activeDetailRow}>
                      <Ionicons name="location-outline" size={14} color={gris} />
                      <Text style={styles.activeDetailText} numberOfLines={1}>{order.dropoffAddress || order.address}</Text>
                    </View>
                    <View style={styles.activeFooter}>
                      <Text style={styles.activeContinue}>{t('continueDelivery')}</Text>
                      <Ionicons name={dirIcon('chevron-forward')} size={16} color="#FF6A13" />
                    </View>
                  </View>
                </Pressable>
              );
            })}
          </View>
        </>
      )}

      {/* Disponibles (only when online) */}
      {online && (
        <>
          <View style={styles.sectionHeaderRow}>
            <Text style={[styles.sectionTitle, active.length > 0 && styles.sectionTitleGap, { flexShrink: 1 }]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
              {t('available')}
            </Text>
          </View>
          <View style={[styles.cardsBlock, SIMULATION_POUR_TOUS && available.length === 0 && styles.cardsBlockCentre]}>
            {SIMULATION_POUR_TOUS && available.length === 0 && (
              <View style={styles.opensSoonCard}>
                <Ionicons name="time-outline" size={28} color="#FF6A13" />
                <Text style={styles.opensSoonTitle}>{t('deliveryOpensSoonTitle')}</Text>
                {/* « Simuler une course » : seulement si le bouton de simulation est proposé. */}
                <Text style={styles.opensSoonText}>{t(canSimulate ? 'deliveryOpensSoonText' : 'deliveryOpensSoonTextSansSimulation')}</Text>
              </View>
            )}
            {displayedAvailable.length > 0 ? (
              displayedAvailable.map((order, i) => (
                <View key={keyOf(order, i)} style={styles.cardWrap}>
                  <OrderCard
                    order={order}
                    onAccept={onAccept}
                    onDecline={onDecline}
                    onOpen={onOpen}
                    enAcceptation={acceptations.has(orderKey(order))}
                  />
                </View>
              ))
            ) : SIMULATION_POUR_TOUS ? null : (
              <Text style={styles.emptyText}>{t('noOrders')}</Text>
            )}
          </View>
        </>
      )}
      <DetailsSheet visible={detailsVisible} order={detailsOrder} onClose={() => setDetailsVisible(false)} />
    </ScrollView>
    <StatusBarShield color={dark ? colors.bg : 'rgb(242, 242, 242)'} />
    </>
  );
}

/* ---------- Styles ---------- */
const makeStyles = (c, dark) => StyleSheet.create({
  container: { paddingHorizontal: 16, paddingVertical: 12 },

  onlineCard: {
    backgroundColor: c.card,
    borderRadius: 16,
    paddingHorizontal: 16,
    paddingVertical: 12,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
    marginBottom: 12,
    shadowColor: '#000',
    shadowOpacity: 0.06,
    shadowRadius: 8,
    elevation: 2
  },
  onlineText: { color: '#FF6A13', fontWeight: '700', fontSize: 16 },
  mapBtn: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' },

  sectionTitle: { fontSize: 28, fontWeight: '800', color: c.text, marginTop: 4, marginBottom: 8 },
  sectionTitleGap: {  marginTop: 8  },
  sectionHeaderRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' },
  opensSoonCard: { backgroundColor: c.card, borderRadius: 16, paddingVertical: 24, paddingHorizontal: 20, alignItems: 'center', marginBottom: 12 },
  opensSoonTitle: { fontSize: 17, fontWeight: '700', color: dark ? c.text : '#1c1c1e', marginTop: 10, textAlign: 'center' },
  opensSoonText: { fontSize: 14, color: dark ? c.textMuted : '#6b6b70', marginTop: 6, textAlign: 'center', lineHeight: 20 },
  jeuBtn: { flexDirection: 'row', alignItems: 'center', gap: 6, backgroundColor: c.card, borderWidth: 1, borderColor: '#FF6A13', borderRadius: 14, paddingHorizontal: 12, paddingVertical: 8 },
  jeuBtnTxt: { color: '#FF6A13', fontWeight: '700', fontSize: 13 },
  cardsBlock: {  marginBottom: 0  },
  // Box « La livraison ouvre bientôt » centrée verticalement dans l'espace libre.
  cardsBlockCentre: { flex: 1, justifyContent: 'center' },
  cardWrap: { marginBottom: 8 },
  emptyText: { color: dark ? c.textMuted : '#8E8E93', paddingVertical: 8, paddingHorizontal: 4 },

  // Offline
  offlineTitle: { fontSize: 18, fontWeight: '800', color: c.textFaint, marginTop: 12 },
  offlineSub: { fontSize: 14, color: dark ? c.textFaint : '#bbb', marginTop: 4, textAlign: 'center', paddingHorizontal: 32 },
  goOnlineBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: '#FF6A13', borderRadius: 14, paddingVertical: 16, marginHorizontal: 16, marginBottom: 16 },
  goOnlineBtnTxt: { color: '#fff', fontWeight: '800', fontSize: 16 },

  // Deactivated
  deactivatedContainer: { flex: 1, backgroundColor: c.bg, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32 },
  deactivatedTitle: { fontSize: 22, fontWeight: '900', color: c.danger, marginTop: 16, marginBottom: 8 },
  deactivatedSub: { fontSize: 14, color: dark ? c.textMuted : '#666', textAlign: 'center', lineHeight: 20 },

  // Active (en cours)
  activeCard: { backgroundColor: c.card, borderRadius: 16, padding: 14, borderLeftWidth: 4, borderLeftColor: '#FF6A13' },
  activeStepBadge: { flexDirection: 'row', alignItems: 'center', alignSelf: 'flex-start', backgroundColor: '#FF6A13', borderRadius: 12, paddingVertical: 4, paddingHorizontal: 10, gap: 5, marginBottom: 8 },
  activeStepText: { color: '#fff', fontSize: 12, fontWeight: '800' },
  activeHeader: { flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', marginBottom: 6 },
  activeCode: { flex: 1, fontWeight: '800', fontSize: 15, color: c.text },
  activePrice: { flexShrink: 0, marginLeft: 8, fontWeight: '900', fontSize: 16, color: '#FF6A13' },
  activeDetailRow: { flexDirection: 'row', alignItems: 'center', gap: 6, marginBottom: 3 },
  activeDetailText: { fontSize: 13, color: dark ? c.textMuted : '#666', flexShrink: 1 },
  activeFooter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', marginTop: 6, gap: 4 },
  activeContinue: { fontSize: 13, fontWeight: '700', color: '#FF6A13' },

});
