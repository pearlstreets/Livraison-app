import React, { useRef, useEffect, useState, useCallback, useMemo } from 'react';
import { View, Text, StyleSheet, Pressable, Linking, Platform, AppState } from 'react-native';
import { useIsFocused } from '@react-navigation/native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import MapView, { Marker, Polyline } from 'react-native-maps';
import { mapsAvailable } from '../lib/maps';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import * as Location from 'expo-location';
import { deliveryService } from '../services/deliveryService';
import { enPoints, recoller, ecartAuTrace } from '../lib/itineraire';
import { lienApplePlansVers } from '../lib/carteDemande';
import BoutonRetour from '../components/BoutonRetour';

const BRAND = '#FF6A13';
const num = (v) => { const n = parseFloat(v); return Number.isFinite(n) ? n : null; };
const RELECTURE_MS = 30000;
const ECART_MAX_M = 60;

// Carte d'itinéraire d'une course : marqueur boutique (récupération) + marqueur
// client (livraison), depuis les VRAIES coordonnées de la commande. Le trait
// suit les rues (tracé Apple Plans lu sur le serveur, vers la boutique avant
// récupération, vers le client ensuite) et ne montre que ce qui reste à
// parcourir depuis la position du livreur, suivie en continu. Sans tracé reçu,
// ou course finie : aucun trait. Boutons de navigation externe (Google Maps,
// Waze, et Apple Plans sur iOS) en secours.
export default function MapScreen({ route, navigation }) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { colors, dark } = useTheme();
  // Couleurs du thème : en mode clair, valeurs identiques à l'écran d'origine.
  const styles = useMemo(() => makeStyles(colors, dark), [colors, dark]);
  const order = route?.params?.order || {};
  const pLat = num(order.pickupLat ?? order.pickup_lat);
  const pLng = num(order.pickupLng ?? order.pickup_lng);
  const dLat = num(order.dropoffLat ?? order.dropoff_lat);
  const dLng = num(order.dropoffLng ?? order.dropoff_lng);
  const hasPickup = pLat != null && pLng != null;
  const hasDrop = dLat != null && dLng != null;
  const mapRef = useRef(null);
  const assignmentId = order._assignmentId || order.id || null;
  // Course d'essai : tracé entier de la boutique au client, sans suivi du livreur.
  const essai = order._isMock ? (order._essai || null) : null;

  // GPS et relecture du tracé coupés quand la carte n'est pas regardée (app
  // derrière Google Maps ou Waze, autre écran par-dessus), repris au retour.
  // Le suivi envoyé au client (services/positionLivreur.js) n'en dépend pas.
  const ecranAffiche = useIsFocused();
  const [appAuPremierPlan, setAppAuPremierPlan] = useState(AppState.currentState !== 'background');
  useEffect(() => {
    const abo = AppState.addEventListener('change', (etat) => setAppAuPremierPlan(etat !== 'background'));
    return () => abo.remove();
  }, []);
  const actif = ecranAffiche && appAuPremierPlan;

  // Autorisation demandée une seule fois, à l'ouverture de l'écran.
  const [gpsAutorise, setGpsAutorise] = useState(false);
  useEffect(() => {
    let vivant = true;
    (async () => {
      try {
        const { status } = await Location.requestForegroundPermissionsAsync();
        if (vivant && status === 'granted') setGpsAutorise(true);
      } catch {}
    })();
    return () => { vivant = false; };
  }, []);

  // Position du livreur, suivie en continu tant que l'écran est affiché.
  const [position, setPosition] = useState(null);
  const positionRef = useRef(null);
  useEffect(() => {
    if (!gpsAutorise || !actif) return undefined;
    let abonnement = null;
    let vivant = true;
    (async () => {
      try {
        const sub = await Location.watchPositionAsync(
          { accuracy: Location.Accuracy.High, distanceInterval: 5 },
          (loc) => {
            const p = { latitude: loc.coords.latitude, longitude: loc.coords.longitude };
            positionRef.current = p;
            setPosition(p);
          },
        );
        if (vivant) abonnement = sub; else sub.remove();
      } catch {}
    })();
    return () => {
      vivant = false;
      if (abonnement) abonnement.remove();
      // Au retour, le tracé n'est pas relu depuis cette ancienne position.
      positionRef.current = null;
    };
  }, [gpsAutorise, actif]);

  // Tracé par les rues lu sur le serveur : au montage, toutes les 30 s, et
  // quand le livreur s'éloigne de plus de 60 m du tracé (au plus une relecture
  // par 30 s). Course finie (ou reprise par un autre livreur) : plus de trait.
  const [trace, setTrace] = useState(null);
  const [finie, setFinie] = useState(false);
  const enCours = useRef(false);
  const derniereLecture = useRef(0);
  const lireTrace = useCallback(async () => {
    if (!assignmentId || enCours.current || (order._isMock && !essai)) return;
    enCours.current = true;
    derniereLecture.current = Date.now();
    try {
      const res = await deliveryService.getItineraire(assignmentId, essai ? null : positionRef.current, essai);
      if (res?.statusCode === 404) {
        setFinie(true);
        setTrace(null);
      } else {
        setTrace(enPoints(res?.data?.trace));
      }
    } catch (err) {
      // Le serveur répond aussi la course finie en HTTP 404 (corps statusCode
      // 404) : plus de trait. Réseau coupé : on garde le dernier tracé.
      if (err?.status === 404) {
        setFinie(true);
        setTrace(null);
      }
    } finally {
      enCours.current = false;
    }
  }, [assignmentId, essai, order._isMock]);

  useEffect(() => {
    if (finie || !assignmentId || !actif) return undefined;
    lireTrace();
    const minuterie = setInterval(lireTrace, RELECTURE_MS);
    return () => clearInterval(minuterie);
  }, [finie, assignmentId, lireTrace, actif]);

  useEffect(() => {
    if (finie || !trace || !position || essai) return;
    if (Date.now() - derniereLecture.current < RELECTURE_MS) return;
    if (ecartAuTrace(trace, position) > ECART_MAX_M) lireTrace();
  }, [position, trace, finie, lireTrace]);

  const trait = !finie && trace ? (essai ? trace : recoller(trace, position)) : null;

  const pts = [];
  if (hasPickup) pts.push({ latitude: pLat, longitude: pLng });
  if (hasDrop) pts.push({ latitude: dLat, longitude: dLng });
  const center = pts.length
    ? { latitude: pts.reduce((s, p) => s + p.latitude, 0) / pts.length,
        longitude: pts.reduce((s, p) => s + p.longitude, 0) / pts.length }
    : { latitude: 48.8566, longitude: 2.3522 };

  useEffect(() => {
    if (mapRef.current && pts.length >= 2) {
      const t = setTimeout(() => {
        try {
          mapRef.current.fitToCoordinates(pts, {
            edgePadding: { top: 90, right: 60, bottom: 240, left: 60 },
            animated: true,
          });
        } catch {}
      }, 500);
      return () => clearTimeout(t);
    }
  }, []);

  // Commande pas encore récupérée : la navigation externe mène à la boutique.
  const versBoutique = route?.params?.recupere === false;
  const openExternal = (app) => {
    const point = versBoutique
      ? (hasPickup ? { lat: pLat, lng: pLng } : null)
      : (hasDrop ? { lat: dLat, lng: dLng } : null);
    const adresse = versBoutique
      ? (order.pickupAddress || order.dropoffAddress || '')
      : (order.dropoffAddress || order.pickupAddress || '');
    const dest = point
      ? `${point.lat},${point.lng}`
      : encodeURIComponent(adresse);
    const url = app === 'waze'
      ? (point ? `https://waze.com/ul?ll=${point.lat},${point.lng}&navigate=yes` : `https://waze.com/ul?q=${dest}&navigate=yes`)
      : app === 'apple'
        ? lienApplePlansVers(dest)
        : `https://www.google.com/maps/dir/?api=1&destination=${dest}`;
    Linking.openURL(url).catch(() => {});
  };

  return (
    <View style={{ flex: 1 }}>
      {mapsAvailable ? (
        <MapView
          ref={mapRef}
          style={StyleSheet.absoluteFillObject}
          initialRegion={{ ...center, latitudeDelta: 0.08, longitudeDelta: 0.08 }}
          showsUserLocation
          showsMyLocationButton={false}
          // Fond de carte du même mode que l'app (iOS).
          userInterfaceStyle={dark ? 'dark' : 'light'}
        >
          {hasPickup && (
            <Marker coordinate={{ latitude: pLat, longitude: pLng }} title={order.shopName || order.restaurant || t('pickup')} pinColor={BRAND} />
          )}
          {hasDrop && (
            <Marker coordinate={{ latitude: dLat, longitude: dLng }} title={t('delivery')} description={order.dropoffAddress || ''} pinColor="#e74c3c" />
          )}
          {!!trait && trait.length >= 2 && (
            <Polyline coordinates={trait} strokeColor={BRAND} strokeWidth={4} lineDashPattern={[2, 6]} />
          )}
        </MapView>
      ) : (
        <View style={[StyleSheet.absoluteFillObject, styles.noMap]}>
          <Ionicons name="map-outline" size={48} color={dark ? colors.textFaint : '#b0b7bf'} />
          <Text style={styles.noMapTxt}>{t('mapUnavailable')}</Text>
        </View>
      )}

      <BoutonRetour onPress={() => navigation?.goBack?.()} style={[styles.back, { top: (insets?.top || 0) + 8 }]} />

      <View style={[styles.card, { paddingBottom: (insets?.bottom || 0) + 12 }]}>
        {!!(order.shopName || order.restaurant) && (
          <View style={styles.shopRow}>
            <MaterialCommunityIcons name="storefront" size={18} color={BRAND} style={{ marginRight: 8 }} />
            <Text style={styles.shop} numberOfLines={1}>{order.shopName || order.restaurant}</Text>
          </View>
        )}
        {!!order.pickupAddress && (
          <View style={styles.row}><View style={[styles.dot, { backgroundColor: BRAND }]} /><Text style={styles.addr} numberOfLines={1}>{order.pickupAddress}</Text></View>
        )}
        {!!order.dropoffAddress && (
          <View style={styles.row}><View style={[styles.dot, { backgroundColor: '#e74c3c' }]} /><Text style={styles.addr} numberOfLines={1}>{order.dropoffAddress}</Text></View>
        )}
        {!hasDrop && !hasPickup && (
          <Text style={styles.noCoords}>{t('gpsUnavailable')}</Text>
        )}
        <View style={styles.btns}>
          <Pressable style={[styles.btn, { backgroundColor: BRAND }]} onPress={() => openExternal('google')}>
            <Ionicons name="navigate" size={16} color="#fff" style={{ marginRight: 6 }} />
            <Text style={styles.btnTxt} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>Google Maps</Text>
          </Pressable>
          <Pressable style={[styles.btn, { backgroundColor: '#33ccff' }]} onPress={() => openExternal('waze')}>
            <Text style={styles.btnTxt} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>Waze</Text>
          </Pressable>
          {Platform.OS === 'ios' && (
            <Pressable style={[styles.btn, { backgroundColor: '#007AFF' }]} onPress={() => openExternal('apple')}>
              <Text style={styles.btnTxt} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>{t('navAppleMaps')}</Text>
            </Pressable>
          )}
        </View>
      </View>
    </View>
  );
}

const makeStyles = (c, dark) => StyleSheet.create({
  back: { position: 'absolute', left: 12, zIndex: 1000 },
  card: { position: 'absolute', left: 12, right: 12, bottom: 12, backgroundColor: c.card, borderRadius: 18, padding: 14, shadowColor: '#000', shadowOpacity: 0.12, shadowRadius: 12, elevation: 8 },
  shopRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 8 },
  shop: { fontSize: 16, fontWeight: '800', color: c.text, flexShrink: 1 },
  row: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  dot: { width: 10, height: 10, borderRadius: 5, marginRight: 10 },
  addr: { color: dark ? c.textSoft : '#333', flexShrink: 1 },
  noCoords: { color: dark ? c.textMuted : '#888', fontStyle: 'italic', marginBottom: 8 },
  btns: { flexDirection: 'row', gap: 10, marginTop: 8 },
  // Trois boutons sur 375 pt : le libellé rétrécit au lieu de sortir du bouton.
  btn: { flex: 1, paddingHorizontal: 6, height: 44, borderRadius: 12, flexDirection: 'row', alignItems: 'center', justifyContent: 'center' },
  btnTxt: { flexShrink: 1, color: '#fff', fontWeight: '800', fontSize: 15 },
  noMap: { backgroundColor: dark ? c.bg : '#eef1f4', alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 220 },
  noMapTxt: { marginTop: 12, color: c.textMuted, fontSize: 15, fontWeight: '600', textAlign: 'center' },
});
