import React, { useEffect, useMemo, useRef, useState, lazy, Suspense } from 'react';
import { View, AppState, DeviceEventEmitter } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';

// Security: Disable React DevTools in production
if (!__DEV__) {
  if (typeof window !== 'undefined') {
    window.__REACT_DEVTOOLS_GLOBAL_HOOK__ = { isDisabled: true };
  }
}

// NOTE: For Android network security, add the following to android/app/src/main/res/xml/network_security_config.xml:
// <network-security-config>
//   <domain-config cleartextTrafficPermitted="false">
//     <domain includeSubdomains="true">api.pearlstreets.com</domain>
//   </domain-config>
// </network-security-config>
import './utils/evitementClavier';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer, DefaultTheme, getFocusedRouteNameFromRoute } from '@react-navigation/native';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { Ionicons } from '@expo/vector-icons';
import * as Notifications from 'expo-notifications';
import { demanderAutorisation, enregistrerAppareil } from './services/pushDirect';
import { annoncerCourse, marquerAnnoncee } from './services/sonCourse';
import { lirePreferences } from './services/preferencesNotifications';
import { useVeilleCourses } from './hooks/useVeilleCourses';
import { signalerNouvelleCourse } from './services/tempsReelCourses';
import { navigationRef } from './services/navigationService';
import { deepLink } from './services/deepLink';
import { AuthProvider, useAuth } from './contexts/AuthContext';
import { CurrencyProvider } from './contexts/CurrencyContext';
import { useLocationTracking } from './hooks/useLocationTracking';
import { LanguageProvider, useLanguage } from './contexts/LanguageContext';
import { ThemeProvider, useTheme } from './contexts/ThemeContext';
import LancementAnime from './components/LancementAnime';
import OrdersScreen from './screens/OrdersScreen';
import CarteDemandeModal from './components/CarteDemandeModal';
import { texteSelonStatut } from './utils/texteSelonStatut';
// Seul l'accueil est chargé au lancement. Les autres écrans (≈ 0,8 Mo de code)
// et les mini-jeux (≈ 1,2 Mo) le sont à leur ouverture (getComponent plus bas) ;
// les plus utilisés sont préparés au calme, une fois l'accueil affiché.
const ECRANS_A_PREPARER = [
  () => require('./screens/DeliveryFlowScreen'),
  () => require('./screens/InboxScreen'),
  () => require('./screens/EarningsScreen'),
  () => require('./screens/MenuScreen'),
];
import { ecranDeplie, largeurMoitie, tabletteDeplie } from './utils/deuxEcrans';
import { createDeuxEcransNavigator, AuMilieu } from './navigation/DeuxEcransStack';
import { demarrerEcransUsage, noterEcran, noterEcranCourant } from './services/ecransUsage';
import { signalerTailleRacine, surveillerRepliEcran, restaurerEcranApresRepli, noterEtatNavigation } from './utils/repliEcran';

// Tap sur une notification : écran concerné. La destination arrive dans
// `data.route` (backend DeliveryApp/notifications). Push en envoi direct
// (Firebase / Apple, services/pushDirect.js) : plus de OneSignal dans l'app.
// Enregistré au chargement du module pour capter aussi le tap qui LANCE
// l'app ; un même tap n'est traité qu'une fois. Tap qui lance l'app : la
// destination est gardée en attente et ouverte par Main une fois la session
// rechargée et les onglets affichés (sinon l'accueil la recouvrait). Une
// destination trop ancienne n'est plus ouverte.
// Le dernier tap traité est aussi gardé quelques minutes en stockage : un
// rechargement du JS (pliage) rejoue le tap de lancement côté natif.
const CLE_DERNIER_TAP = 'push.dernierTap';
const DUREE_DERNIER_TAP = 5 * 60 * 1000;
const DUREE_DESTINATION = 120 * 1000;
let _dernierTap = null;
let _destinationEnAttente = null;
let _ongletsAffiches = false;
function ouvrirDestinationEnAttente() {
  if (!_destinationEnAttente) return;
  if (Date.now() - _destinationEnAttente.pose > DUREE_DESTINATION) {
    _destinationEnAttente = null;
    return;
  }
  if (!_ongletsAffiches) return;
  const { route, donnees } = _destinationEnAttente;
  _destinationEnAttente = null;
  deepLink(route, donnees);
}
async function dejaTraite(cle) {
  try {
    const brut = await AsyncStorage.getItem(CLE_DERNIER_TAP);
    const dernier = brut ? JSON.parse(brut) : null;
    if (dernier && dernier.cle === cle && Date.now() - dernier.a < DUREE_DERNIER_TAP) return true;
    await AsyncStorage.setItem(CLE_DERNIER_TAP, JSON.stringify({ cle, a: Date.now() }));
  } catch (_) {}
  return false;
}
// Courses déjà présentées en notification (son joué par la push) : pas de
// second son au retour dans l'app.
function marquerCourseDeNotification(notification) {
  try {
    const d = donneesDe(notification);
    if (d.status === 'available' && d.order_id != null) marquerAnnoncee(String(d.order_id));
  } catch (_) {}
}
async function marquerCoursesPresentees() {
  try {
    const liste = await Notifications.getPresentedNotificationsAsync();
    (liste || []).forEach(marquerCourseDeNotification);
  } catch (_) {}
}
async function ouvrirDepuisNotification(reponse) {
  try {
    const notification = reponse && reponse.notification;
    marquerCourseDeNotification(notification);
    const requete = notification && notification.request;
    // Sans identifiant, la date de la notification sert de repère.
    const cle = (requete && requete.identifier) || (notification && notification.date ? `date:${notification.date}` : null);
    if (cle) {
      if (cle === _dernierTap) return;
      _dernierTap = cle;
      if (await dejaTraite(cle)) return;
    }
    // iOS : les données d'une push distante sont dans trigger.payload.
    const brut = requete && requete.content && requete.content.data;
    const donnees = (brut && Object.keys(brut).length ? brut : requete && requete.trigger && requete.trigger.payload) || {};
    console.log('[push] toucher, route :', donnees.route || '(aucune)');
    signalerCourseAnnulee(donnees);
    _destinationEnAttente = { route: donnees.route, donnees, pose: Date.now() };
    ouvrirDestinationEnAttente();
    try {
      if (typeof Notifications.clearLastNotificationResponse === 'function') Notifications.clearLastNotificationResponse();
    } catch (_) {}
  } catch (_) {}
}
// Course annulée (push « course_cancelled », ou « course_annulee » du
// contrat 14/12/2026, DeliveryApp/notifications) :
// l'écran de livraison relit la course et la quitte si elle est annulée, la
// liste des courses se relit sur le serveur.
function signalerCourseAnnulee(donnees) {
  if (donnees && (donnees.action === 'course_cancelled' || donnees.type === 'course_annulee')) DeviceEventEmitter.emit('courseAnnulee', donnees);
}
try {
  Notifications.addNotificationReceivedListener((notification) => {
    try { signalerCourseAnnulee(donneesDe(notification)); } catch (_) {}
    // Nouvelle course reçue app ouverte : liste des courses relue aussitôt.
    try { if (estCourseProposee(notification)) signalerNouvelleCourse(); } catch (_) {}
  });
  Notifications.addNotificationResponseReceivedListener(ouvrirDepuisNotification);
  Notifications.getLastNotificationResponseAsync()
    .then((reponse) => { if (reponse) ouvrirDepuisNotification(reponse); })
    .catch(() => {});
} catch (_) {}

const BRAND = '#FF6A13';
const Tab = createBottomTabNavigator();
// Pliable deplie : chaque onglet en deux moities, ecran de navigation a
// gauche, page ouverte a droite (navigation/DeuxEcransStack.js). Plie ou
// telephone : piles natives, rien ne change. Fixe au chargement, l'app se
// recharge au pliage (utils/repliEcran.js).
const DEPLIE = ecranDeplie();
// Tablette : un seul ecran, agrandi (utils/agrandiTablette.js) ; connexion
// en colonne au milieu.
const TABLETTE = tabletteDeplie();
const createPile = DEPLIE ? createDeuxEcransNavigator : createNativeStackNavigator;
const HomeStack = createPile();
const MenuStack = createPile();
const EarningsStack = createPile();
const InboxStack = DEPLIE ? createDeuxEcransNavigator() : null;
// Ecrans de navigation (moitie gauche) de chaque onglet ; les autres
// s'ouvrent a droite. Le parcours de livraison remplace la liste des
// courses a gauche, sans barre d'onglets, comme sur le telephone.
const moitiesAccueil = DEPLIE ? { gauche: ['OrdersMain', 'DeliveryFlow'], sansBarre: ['DeliveryFlow'] } : {};
const moitiesRevenus = DEPLIE ? { gauche: ['EarningsMain', 'VersementsList'] } : {};
const moitiesProfil = DEPLIE ? { gauche: ['MenuMain', 'DeliveryHistory', 'Opportunities', 'TicketsList', 'Help', 'VersementsList'] } : {};
// Deplie, la barre d'onglets est posee sous la moitie gauche seulement.
const BARRE = DEPLIE
  ? { backgroundColor: '#fff', position: 'absolute', left: 0, bottom: 0, width: largeurMoitie() }
  : { backgroundColor: '#fff' };
// Mode sombre : fonds et textes de la navigation (en-têtes, onglets).
function navThemeDe(c) {
  return { ...DefaultTheme, dark: c.dark, colors: { ...DefaultTheme.colors, primary: BRAND, background: c.bg, card: c.card, text: c.text, border: c.border } };
}

// Nouvelle course proposée (status « available », DeliveryApp/notifications) :
// son joué même app ouverte, pour ne pas la manquer. Les autres push restent
// silencieuses quand l'app est au premier plan.
function donneesDe(notification) {
  const requete = notification && notification.request;
  const brut = requete && requete.content && requete.content.data;
  return (brut && Object.keys(brut).length ? brut : requete && requete.trigger && requete.trigger.payload) || {};
}

function estCourseProposee(notification) {
  return donneesDe(notification).status === 'available';
}

function estSonSeul(notification) {
  const d = notification && notification.request && notification.request.content && notification.request.content.data;
  return !!(d && d.sonSeul);
}

Notifications.setNotificationHandler({
  handleNotification: async (notification) => {
    // sonSeul : son d'une nouvelle course (services/sonCourse.js), sans
    // bannière. Push « available » reçue app ouverte : son joué par
    // annoncerCourse, une seule fois par course, jamais en double avec la
    // fenêtre « Nouvelle course » ou la relève des courses.
    const sonSeul = estSonSeul(notification);
    if (!sonSeul && estCourseProposee(notification)) {
      const donnees = donneesDe(notification);
      annoncerCourse(donnees.order_id != null ? String(donnees.order_id) : '');
    }
    return {
      shouldShowBanner: !sonSeul,
      shouldShowList: !sonSeul,
      shouldPlaySound: sonSeul,
      shouldSetBadge: false,
    };
  },
});

function HomeStackScreen() {
  return (
    <HomeStack.Navigator {...moitiesAccueil} screenOptions={{ headerShown: false, detachInactiveScreens: true }}>
      <HomeStack.Screen name="OrdersMain" component={OrdersScreen} />
      <HomeStack.Screen name="DeliveryFlow" getComponent={() => require('./screens/DeliveryFlowScreen').default} />
      <HomeStack.Screen name="Heatmap" getComponent={() => require('./screens/HeatmapScreen').default} />
      <HomeStack.Screen name="RouteMap" getComponent={() => require('./screens/MapScreen').default} />
      <HomeStack.Screen name="VerificationIdentite" getComponent={() => require('./screens/VerificationIdentiteScreen').default} />
      <HomeStack.Screen name="DocumentsSeuil" getComponent={() => require('./screens/DocumentsSeuilScreen').default} />
      {/* Ouverts depuis l'écran « Comment livrez-vous ? » de l'accueil : le retour revient à l'accueil. */}
      <HomeStack.Screen name="Vehicle" getComponent={() => require('./screens/VehicleScreen').default} />
      <HomeStack.Screen name="MonStatut" getComponent={() => require('./screens/MonStatutScreen').default} />
      <HomeStack.Screen name="ContactSupport" getComponent={() => require('./screens/ContactSupportScreen').default} />
      <HomeStack.Screen name="TicketChat" getComponent={() => require('./screens/TicketChatScreen').default} />
      <HomeStack.Screen name="DocumentDetail" getComponent={() => require('./screens/DocumentDetailScreen').default} />
    </HomeStack.Navigator>
  );
}

function EarningsStackScreen() {
  return (
    <EarningsStack.Navigator {...moitiesRevenus} screenOptions={{ headerShown: false, detachInactiveScreens: true }}>
      <EarningsStack.Screen name="EarningsMain" getComponent={() => require('./screens/EarningsScreen').default} />
      <EarningsStack.Screen name="WeekDetail" getComponent={() => require('./screens/WeekDetailScreen').default} />
      <EarningsStack.Screen name="Wallet" getComponent={() => require('./screens/WalletScreen').default} />
      <EarningsStack.Screen name="EditIban" getComponent={() => require('./screens/EditIbanScreen').default} />
      <EarningsStack.Screen name="PayoutSetup" getComponent={() => require('./screens/PayoutSetupScreen').default} />
      <EarningsStack.Screen name="VersementsList" getComponent={() => require('./screens/VersementsListScreen').default} />
      <EarningsStack.Screen name="VersementDetail" getComponent={() => require('./screens/VersementDetailScreen').default} />
      <EarningsStack.Screen name="ReleveComptable" getComponent={() => require('./screens/ReleveComptableScreen').default} />
    </EarningsStack.Navigator>
  );
}

function MenuStackScreen() {
  return (
    <MenuStack.Navigator {...moitiesProfil} screenOptions={{ detachInactiveScreens: true }}>
      <MenuStack.Screen name="MenuMain" getComponent={() => require('./screens/MenuScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="EditProfile" getComponent={() => require('./screens/EditProfileScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="Wallet" getComponent={() => require('./screens/WalletScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="Documents" getComponent={() => require('./screens/DocumentsScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="Vehicle" getComponent={() => require('./screens/VehicleScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="Ratings" getComponent={() => require('./screens/RatingsScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="Opportunities" getComponent={() => require('./screens/OpportunitiesScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="OpportunityDetail" getComponent={() => require('./screens/OpportunityDetailScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="Help" getComponent={() => require('./screens/HelpScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="HelpDetail" getComponent={() => require('./screens/HelpDetailScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="ContactSupport" getComponent={() => require('./screens/ContactSupportScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="DocumentDetail" getComponent={() => require('./screens/DocumentDetailScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="DocumentsSeuil" getComponent={() => require('./screens/DocumentsSeuilScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="DeliveryHistory" getComponent={() => require('./screens/DeliveryHistoryScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="DeliveryDetail" getComponent={() => require('./screens/DeliveryDetailScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="TicketChat" getComponent={() => require('./screens/TicketChatScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="ReportProblem" getComponent={() => require('./screens/ReportProblemScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="TicketsList" getComponent={() => require('./screens/TicketsListScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="EditIban" getComponent={() => require('./screens/EditIbanScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="PayoutSetup" getComponent={() => require('./screens/PayoutSetupScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="VersementsList" getComponent={() => require('./screens/VersementsListScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="VersementDetail" getComponent={() => require('./screens/VersementDetailScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="Warnings" getComponent={() => require('./screens/WarningsScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="ChangePassword" getComponent={() => require('./screens/ChangePasswordScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="NotificationsReglages" getComponent={() => require('./screens/NotificationsReglagesScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="MesTrajets" getComponent={() => require('./screens/MesTrajetsScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="MonStatut" getComponent={() => require('./screens/MonStatutScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="Jeux" getComponent={() => require('./screens/JeuxScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="JeuToits" getComponent={() => require('./screens/JeuToitsScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="JeuSommet" getComponent={() => require('./screens/JeuSommetScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="JeuDrone" getComponent={() => require('./screens/JeuDroneScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="JeuSlalom" getComponent={() => require('./screens/JeuSlalomScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="JeuCoupe" getComponent={() => require('./screens/JeuCoupeScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="JeuMemoire" getComponent={() => require('./screens/JeuMemoireScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="JeuBasket" getComponent={() => require('./screens/JeuBasketScreen').default} options={{ headerShown: false }} />
      <MenuStack.Screen name="JeuPile" getComponent={() => require('./screens/JeuPileScreen').default} options={{ headerShown: false }} />
    </MenuStack.Navigator>
  );
}

// Deplie seulement : la messagerie a gauche, le panneau de repos a droite.
function InboxStackScreen() {
  return (
    <InboxStack.Navigator screenOptions={{ headerShown: false }}>
      <InboxStack.Screen name="InboxMain" getComponent={() => require('./screens/InboxScreen').default} />
    </InboxStack.Navigator>
  );
}

function Main() {
  const { user, bootstrapping, isOnline, activeDelivery, getUnreadTicketCount, getUnreadOpportunitiesCount } = useAuth();
  // Track the driver's GPS whenever they're online OR a delivery is in progress
  // (so the customer never loses the live pin if the driver toggles offline
  // mid-course).
  useLocationTracking(isOnline || activeDelivery);
  // Son des nouvelles courses sur toutes les pages, pas seulement l'accueil.
  useVeilleCourses(Boolean(user) && isOnline);
  const totalProfileNotifs = getUnreadTicketCount() + getUnreadOpportunitiesCount();
  const { colors } = useTheme();
  const { t } = useLanguage();

  // Tap qui a lancé l'app (méthode recommandée par Expo pour le démarrage à
  // froid), puis ouverture de la destination dès que les onglets existent.
  const derniereReponse = Notifications.useLastNotificationResponse();
  useEffect(() => {
    if (derniereReponse) ouvrirDepuisNotification(derniereReponse);
  }, [derniereReponse]);
  const ongletsAffiches = Boolean(user) && !bootstrapping;
  const ongletsDejaAffiches = useRef(false);
  useEffect(() => {
    _ongletsAffiches = ongletsAffiches;
    // Déconnexion : la destination en attente n'est plus pour ce compte.
    if (ongletsDejaAffiches.current && !ongletsAffiches) _destinationEnAttente = null;
    ongletsDejaAffiches.current = ongletsAffiches;
    if (!ongletsAffiches) return undefined;
    const minuteur = setTimeout(ouvrirDestinationEnAttente, 0);
    return () => clearTimeout(minuteur);
  }, [ongletsAffiches]);

  // Écrans les plus ouverts chargés un par un, une fois l'accueil affiché.
  useEffect(() => {
    if (!ongletsAffiches) return undefined;
    const minuteurs = ECRANS_A_PREPARER.map((charger, i) => setTimeout(() => { try { charger(); } catch (_) {} }, 2500 + i * 500));
    return () => minuteurs.forEach(clearTimeout);
  }, [ongletsAffiches]);

  // Une seule demande d'autorisation, au premier lancement (et le canal
  // Android des courses). L'enregistrement du téléphone suit la connexion
  // (contexts/AuthContext.js).
  useEffect(() => {
    demanderAutorisation().catch(() => {});
  }, []);

  // Réglage « Son de nouvelle course » relu à chaque connexion.
  const idCompte = user ? (user.id ?? user.email ?? 'connecte') : null;
  useEffect(() => {
    if (idCompte) lirePreferences().catch(() => {});
  }, [idCompte]);

  // Retour au premier plan (autorisation accordée dans les réglages, envoi
  // précédent échoué) : nouvel enregistrement, sans effet s'il est à jour.
  useEffect(() => {
    if (!user) return undefined;
    marquerCoursesPresentees();
    const abonnement = AppState.addEventListener('change', (etat) => {
      if (etat === 'active') {
        marquerCoursesPresentees();
        enregistrerAppareil();
      }
    });
    return () => abonnement.remove();
  }, [user]);

  // Carte de la demande : depuis le 05/11/2026 l'accueil EST la carte sombre
  // (légende, gains, en ligne) tant qu'aucune course n'est affichée ; plus
  // d'écran carte poussé au lancement, il doublait l'accueil.
  const [carteDemande, setCarteDemande] = useState(false);

  // Compteur anonyme : la connexion est hors navigation.
  const horsConnexion = !bootstrapping && !user;
  useEffect(() => {
    if (horsConnexion) noterEcran('Connexion');
  }, [horsConnexion]);

  if (bootstrapping) return null;
  if (!user) {
    const LoginScreen = require('./screens/LoginScreen').default;
    return DEPLIE || TABLETTE ? <AuMilieu><LoginScreen /></AuMilieu> : <LoginScreen />;
  }

  const barre = [BARRE, { backgroundColor: colors.card, borderTopColor: colors.border }];

  return (
    <>
    <CarteDemandeModal visible={carteDemande} onClose={() => setCarteDemande(false)} />
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerTitleAlign: 'center',
        headerStyle: { backgroundColor: colors.card },
        headerTintColor: colors.text,
        tabBarActiveTintColor: BRAND,
        tabBarInactiveTintColor: '#8e8e93',
        tabBarStyle: barre,
        // Deplie : etiquettes sous les icones, comme sur le telephone.
        ...(DEPLIE ? { tabBarLabelPosition: 'below-icon' } : null),
        detachInactiveScreens: true,
        tabBarIcon: ({ color, size }) => {
          if (route.name === 'Accueil') return <Ionicons name="home-outline" size={size} color={color} />;
          if (route.name === 'MessagesTab') return <Ionicons name="notifications-outline" size={size} color={color} />;
          if (route.name === 'Revenus') return <Ionicons name="wallet-outline" size={size} color={color} />;
          if (route.name === 'Profil') return <Ionicons name="person-outline" size={size} color={color} />;
          return null;
        }
      })}
    >
      <Tab.Screen name="Accueil" component={HomeStackScreen} options={({ route }) => {
          const routeName = getFocusedRouteNameFromRoute(route) ?? 'OrdersMain';
          return { headerShown: false, tabBarLabel: t('tabHome'), tabBarStyle: routeName === 'DeliveryFlow' ? { display: 'none' } : barre };
        }} />
      <Tab.Screen name="MessagesTab" {...(DEPLIE ? { component: InboxStackScreen } : { getComponent: () => require('./screens/InboxScreen').default })} options={{ headerShown: false, tabBarLabel: t('tabMessages') }} />
      <Tab.Screen name="Revenus" component={EarningsStackScreen} options={{ headerShown: false, tabBarLabel: texteSelonStatut(t, 'tabEarnings', user) }} />
      <Tab.Screen name="Profil" component={MenuStackScreen} options={({ route }) => ({ headerShown: false, tabBarLabel: t('tabProfile'), tabBarBadge: totalProfileNotifs > 0 ? totalProfileNotifs : undefined, tabBarBadgeStyle: { backgroundColor: '#e74c3c', fontSize: 10 }, ...(['JeuToits', 'JeuSommet', 'JeuDrone', 'JeuSlalom', 'JeuCoupe', 'JeuMemoire', 'JeuBasket', 'JeuPile'].includes(getFocusedRouteNameFromRoute(route)) ? { tabBarStyle: { display: 'none' } } : {}) })}
        listeners={({ navigation }) => ({
          tabPress: () => { navigation.navigate('Profil', { screen: 'MenuMain' }); },
        })}
      />
    </Tab.Navigator>
    </>
  );
}

/**
 * Monte le fournisseur de devise SOUS AuthProvider : la devise d'affichage par
 * défaut est celle du pays du livreur (profil), donc il faut que l'auth soit
 * déjà disponible. Sans profil chargé → EUR, comme avant.
 */
function CurrencyGate({ children }) {
  const { profile, user } = useAuth() || {};
  const country = profile?.country || user?.country || null;
  return <CurrencyProvider country={country}>{children}</CurrencyProvider>;
}

// Navigation et barre d'état aux couleurs du mode clair ou sombre.
function NavigationTheme() {
  const { colors, dark } = useTheme();
  const theme = useMemo(() => navThemeDe(colors), [colors]);
  return (
    <NavigationContainer theme={theme} ref={navigationRef} onReady={() => { restaurerEcranApresRepli(); noterEcranCourant(navigationRef); }} onStateChange={(etat) => { noterEtatNavigation(etat); noterEcranCourant(navigationRef); }}>
      <StatusBar style={dark ? 'light' : 'dark'} />
      <Main />
    </NavigationContainer>
  );
}

// Animation de lancement (P + vélo), effacée quand la session est prête.
function Lancement() {
  const { bootstrapping } = useAuth() || {};
  const [visible, setVisible] = useState(true);
  if (!visible) return null;
  return <LancementAnime pret={!bootstrapping} onFini={() => setVisible(false)} />;
}

export default function App() {
  // Pliable : rechargement au pliage et au depliage (utils/repliEcran.js).
  useEffect(() => surveillerRepliEcran(), []);
  useEffect(() => demarrerEcransUsage(AppState, navigationRef), []);
  return (
    <SafeAreaProvider>
      <LanguageProvider>
        <AuthProvider>
          <ThemeProvider>
          <CurrencyGate>
            <View style={{ flex: 1 }} onLayout={signalerTailleRacine}>
              <NavigationTheme />
              <Lancement />
            </View>
          </CurrencyGate>
          </ThemeProvider>
        </AuthProvider>
      </LanguageProvider>
    </SafeAreaProvider>
  );
}
