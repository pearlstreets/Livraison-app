import React, { useEffect, useMemo, useRef } from 'react';
import { Modal, View, Text, StyleSheet, Pressable, Animated, ScrollView, Linking, Image, useWindowDimensions } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../contexts/LanguageContext';
import { formatKm, formatMinutes, formatTime } from '../lib/i18nFormat';
import { useCurrency } from '../contexts/CurrencyContext';
import { useTheme } from '../contexts/ThemeContext';
import { ecranDeplie, largeurMoitie, dimensionsReelles } from '../utils/deuxEcrans';
import { estCoursier, PastillesColis } from './ColisCoursier';
import { lignesAccesLogement } from '../lib/accesLogement';

const BRAND = '#FF6A13';
const BTN_H = 40, BTN_R = 12;

// Deplie : feuille a la largeur d'un telephone, centree (plie : inchange).
const feuilleDeplie = () => {
  if (!ecranDeplie()) return null;
  const moitie = largeurMoitie();
  return { left: Math.round((dimensionsReelles().width - moitie) / 2), right: undefined, width: moitie };
};

const isObj = v => v && typeof v === 'object';
const pickTop = (obj, keys) => {
  for (const k of keys) {
    const path = k.split('.');
    let v = obj;
    for (const p of path) { if (!isObj(v)) { v = undefined; break; } v = v?.[p]; }
    if (v !== undefined && v !== null) return v;
  }
  return undefined;
};
const findByKeyRegex = (root, rx) => {
  if (!isObj(root)) return;
  const q=[root], seen=new Set();
  while(q.length){ const cur=q.shift(); if(seen.has(cur)) continue; seen.add(cur);
    for(const k of Object.keys(cur)){ const v=cur[k]; if(rx.test(k)) return v; if(isObj(v)) q.push(v); }
  }
};
const pick = (obj, tops, rx) => pickTop(obj, tops) ?? findByKeyRegex(obj, rx);

// Valeur absente : null, chaîne vide (distance ou temps inconnus) ou non numérique.
const vide = v => v == null || (typeof v === 'string' && !v.trim());
const fmt = {
  price: v => v==null?undefined : (typeof v==='number' ? `${(Number.isInteger(v)&&v>1000? v/100:v).toFixed(2)} €`
    : (String(v).includes('€') ? String(v) : `${String(v)} €`)),
  km: v => vide(v) || v === 0 ? undefined : (typeof v==='number' ? formatKm((v>1000? v/1000:v).toFixed(1))
    : (/km/i.test(String(v))?String(v):(n => Number.isNaN(n) ? undefined : formatKm(n.toFixed(1)))(parseFloat(String(v).replace(',','.'))))),
  min: v => vide(v) || v === 0 ? undefined : (typeof v==='number' ? formatMinutes(Math.round(v>180? v/60:v))
    : (/(min|mn)/i.test(String(v))?String(v):(n => Number.isNaN(n) ? undefined : formatMinutes(Math.round(n)))(parseFloat(String(v))))),
};

function openItinerary(order){
  try{
    const addr = pick(order, ['dropoffAddress','destinationAddress','address','dropoff.address'], /(dropoff|destination).*address|^address$/i);
    const lat  = pick(order, ['dropoffLat','destination.lat','lat'], /(dropoff|destination).*lat$|^lat$/i);
    const lng  = pick(order, ['dropoffLng','destination.lng','lng','lon','longitude'], /(dropoff|destination).*(lng|lon|longitude)$|^(lng|lon|longitude)$/i);
    let url;
    if(lat!=null && lng!=null) url=`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
    else if(addr) url=`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(String(addr))}`;
    else url='https://www.google.com/maps';
    // Promesse : une erreur d'ouverture ne doit pas remonter en exception non gérée.
    Linking.openURL(url).catch(() => {});
  }catch{}
}

export default function DetailsSheet({ visible, order, onClose }) {
  const { t } = useLanguage();
  const { fmtPrice } = useCurrency();
  const { colors, dark } = useTheme();
  // Couleurs du thème : en mode clair, valeurs identiques à la feuille d'origine.
  const styles = useMemo(() => makeStyles(colors, dark), [colors, dark]);
  const insets = useSafeAreaInsets();
  // ~55% de l'écran, suivi si la fenêtre change de hauteur (Mac, Stage Manager).
  const hauteur = Math.round(useWindowDimensions().height * 0.55);
  const y = useRef(new Animated.Value(hauteur)).current;

  useEffect(() => {
    if (visible) {
      Animated.timing(y, { toValue: 0, duration: 220, useNativeDriver: true }).start();
    } else {
      // remet en bas pour la prochaine ouverture
      y.setValue(hauteur);
    }
  }, [visible, y, hauteur]);

  if (!visible) return null;

  // Numéro OFFICIEL de commande (code marchand) — pas l'ID interne.
  const code = order?.orderNumber || pick(order, ['code','id','orderId'], /(code|order.?id)$/i);
  // Envoi de documents et colis : expéditeur à la place de la boutique.
  const coursier = estCoursier(order);
  const category = coursier ? t('courierLabel') : pick(order, ['category','type','service'], /(category|type|service)/i);
  // Contacts de l'envoi : seulement une fois la course acceptée (serveur).
  const contactRetrait = coursier && order?.pickupContact ? order.pickupContact : null;
  const destinataire = coursier && order?.recipient ? order.recipient : null;
  // Accès au logement du client (course attribuée seulement, serveur). La note
  // d'un envoi coursier est déjà affichée plus bas.
  const acces = lignesAccesLogement(order, t, { avecNotes: !coursier });
  const merchant = order?.shopName || pick(order, ['restaurant','merchantName','storeName','pickupName'], /(restaurant|merchant|store|pickup).*name/i);
  const shopImage = order?.shopImage || order?.shop_image || '';
  const pickupAddress = order?.pickupAddress || order?.pickup_address || '';
  const deliveryAddress = order?.dropoffAddress || order?.dropoff_address || pick(order, ['address'], /^address$/i);
  const items = Array.isArray(order?.items) ? order.items : [];
  const customer = order?.customer_name || order?.customerName || '';
  const distance = fmt.km(pick(order, ['distanceText','distanceKm','distance'], /(distance|km)/i));
  const eta = fmt.min(pick(order, ['etaText','etaMinutes','duration','time'], /(eta|duration|time|min)/i));
  // Gain en devise du livreur quand le montant numérique est connu (comme la carte).
  const price = order?.priceEur != null
    ? fmtPrice(order.priceEur)
    : fmt.price(pick(order, ['priceText','price','amount','payout','total'], /(price|amount|payout|total|fare|cost)/i));
  // Heure à laquelle la commande sera prête en boutique (serveur).
  const readyTime = order?.readyAt ? formatTime(order.readyAt) : '';

  const animateClose = () => {
    Animated.timing(y, { toValue: hauteur, duration: 180, useNativeDriver: true })
      .start(() => onClose?.());
  };

  return (
    <Modal transparent visible={visible} animationType="none" onRequestClose={animateClose}>
      {/* Backdrop */}
      <Pressable style={styles.backdrop} onPress={animateClose} />

      {/* Sheet */}
      <Animated.View style={[styles.sheet, { height: hauteur }, feuilleDeplie(), { transform: [{ translateY: y }] }]}>
        <View style={styles.grabber} />

        <ScrollView contentContainerStyle={styles.content}>
          <View style={styles.header}>
            <Text style={styles.code} numberOfLines={1}>{String(code || t('orderLabel'))}</Text>
            {!!category && <Text style={styles.category} numberOfLines={1}>{String(category)}</Text>}
          </View>

          {/* Boutique : vraie image + nom réel */}
          {!!merchant && (
            <View style={styles.shopRow}>
              {shopImage ? (
                <Image source={{ uri: shopImage }} style={styles.shopImg} />
              ) : (
                <View style={styles.shopIconWrap}>
                  <MaterialCommunityIcons name={coursier ? 'package-variant-closed' : 'storefront-outline'} size={20} color={BRAND} />
                </View>
              )}
              <Text style={styles.shopName} numberOfLines={2}>{String(merchant)}</Text>
            </View>
          )}

          {/* Envoi coursier : colis (taille, poids, pli scellé, fragile, description). */}
          {coursier && <PastillesColis order={order} style={styles.colisBox} />}

          {/* Adresse de récupération (boutique, ou expéditeur pour un envoi) */}
          {!!pickupAddress && (
            <View style={styles.row}>
              <MaterialCommunityIcons name={coursier ? 'package-variant-closed' : 'storefront-outline'} size={18} color={dark ? colors.textSoft : '#333'} style={styles.icon} />
              <Text style={styles.text}>{String(pickupAddress)}</Text>
            </View>
          )}
          {!!contactRetrait?.name && (
            <View style={styles.row}>
              <Ionicons name="person-outline" size={18} color={dark ? colors.textSoft : '#333'} style={styles.icon} />
              <Text style={styles.text}>{t('courierSender')} : {String(contactRetrait.name)}{contactRetrait.phone ? ` · ${contactRetrait.phone}` : ''}</Text>
            </View>
          )}
          {coursier && !!order?.pickupDetails && (
            <View style={styles.row}>
              <Ionicons name="key-outline" size={18} color={dark ? colors.textSoft : '#333'} style={styles.icon} />
              <Text style={styles.text}>{String(order.pickupDetails)}</Text>
            </View>
          )}
          {/* Adresse de livraison (client) */}
          {!!deliveryAddress && (
            <View style={styles.row}>
              <Ionicons name="location-outline" size={18} color={colors.danger} style={styles.icon} />
              <Text style={styles.text}>{String(deliveryAddress)}</Text>
            </View>
          )}
          {coursier && !!order?.deliveryNotes && (
            <View style={styles.row}>
              <Ionicons name="key-outline" size={18} color={dark ? colors.textSoft : '#333'} style={styles.icon} />
              <Text style={styles.text}>{String(order.deliveryNotes)}</Text>
            </View>
          )}
          {/* Accès au logement (étage, ascenseur, code d'entrée…), valeurs renseignées seulement */}
          {acces.length > 0 && (
            <View style={styles.accesBox}>
              <Text style={styles.accesTitre}>{t('accesTitre')}</Text>
              {acces.map((l) => (
                <View key={l.cle} style={styles.row}>
                  <Ionicons name={l.icone} size={18} color={l.important ? BRAND : (dark ? colors.textSoft : '#333')} style={styles.icon} />
                  <Text style={styles.text}>
                    {l.libelle} : <Text style={l.important ? styles.accesCode : styles.accesValeur}>{String(l.valeur)}</Text>
                  </Text>
                </View>
              ))}
            </View>
          )}
          {/* Destinataire de l'envoi (coursier) */}
          {!!destinataire?.name && (
            <View style={styles.row}>
              <Ionicons name="person-outline" size={18} color={dark ? colors.textSoft : '#333'} style={styles.icon} />
              <Text style={styles.text}>{t('courierRecipient')} : {String(destinataire.name)}{destinataire.phone ? ` · ${destinataire.phone}` : ''}</Text>
            </View>
          )}
          {/* Client */}
          {!destinataire?.name && !!customer && (
            <View style={styles.row}>
              <Ionicons name="person-outline" size={18} color={dark ? colors.textSoft : '#333'} style={styles.icon} />
              <Text style={styles.text}>{String(customer)}</Text>
            </View>
          )}

          {/* Articles */}
          {items.length > 0 && (
            <View style={styles.itemsBox}>
              {items.map((it, i) => (
                <View key={i} style={styles.itemRow}>
                  <Text style={styles.itemQty}>{it?.qty || 1}x</Text>
                  <Text style={styles.itemName} numberOfLines={1}>{String(it?.name || '')}</Text>
                </View>
              ))}
            </View>
          )}

          <View style={styles.chips}>
            {!!readyTime && <View style={styles.pill}><Text style={styles.pillTxt}>{t('readyAtTime', { time: readyTime })}</Text></View>}
            {!!distance && <View style={styles.pill}><Text style={styles.pillTxt}>{distance}</Text></View>}
            {!!eta && <View style={styles.pill}><Text style={styles.pillTxt}>{eta}</Text></View>}
            {!!price && <View style={[styles.pill, { backgroundColor: BRAND }]}><Text style={[styles.pillTxt, { color:'#fff' }]}>{price}</Text></View>}
          </View>

          <View style={styles.actions}>
            <Pressable onPress={() => openItinerary(order)} style={[styles.btn, styles.primary]}>
              <Text style={styles.btnTxtLight} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{t('itinerary')}</Text>
            </Pressable>
          </View>
        </ScrollView>

        {/* Fixed black close button at bottom */}
        <Pressable onPress={animateClose} style={[styles.closeBtn, { marginBottom: Math.max(20, insets.bottom + 8) }]}>
          <Text style={styles.closeBtnTxt}>{t('close')}</Text>
        </Pressable>
      </Animated.View>
    </Modal>
  );
}

const makeStyles = (c, dark) => StyleSheet.create({
  backdrop: { position:'absolute', left:0, right:0, top:0, bottom:0, backgroundColor: c.overlay },
  sheet: {
    position:'absolute',
    left:0, right:0, bottom:0,
    backgroundColor: c.card,
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    shadowColor:'#000', shadowOpacity:0.12, shadowRadius:12, elevation:8
  },
  grabber: { alignSelf:'center', width:48, height:5, borderRadius:999, backgroundColor: dark ? c.borderStrong : '#E6E8EB', marginTop:8, marginBottom:8 },
  content: { paddingHorizontal:16, paddingBottom:16 },
  header: { flexDirection:'row', justifyContent:'space-between', alignItems:'center', marginBottom:8 },
  code: { fontSize:18, fontWeight:'800', color: c.text, flexShrink:1 },
  category: { color: BRAND, fontWeight:'700', marginLeft:10, flexShrink:1 },
  row: { flexDirection:'row', alignItems:'center', marginBottom:6 },
  icon: { width:22, marginRight:4 },
  text: { color: dark ? c.textSoft : '#333', flexShrink:1 },
  accesBox: { marginTop:2, marginBottom:4 },
  accesTitre: { fontWeight:'700', color: dark ? c.text : '#111', marginBottom:4 },
  accesValeur: { fontWeight:'600' },
  accesCode: { fontWeight:'800', fontSize:17, color: BRAND, letterSpacing:1 },
  shopRow: { flexDirection:'row', alignItems:'center', marginBottom:10 },
  shopImg: { width:40, height:40, borderRadius:10, marginRight:10, backgroundColor: dark ? c.border : '#f0f0f0' },
  shopIconWrap: { width:40, height:40, borderRadius:10, marginRight:10, backgroundColor: BRAND+'1A', alignItems:'center', justifyContent:'center' },
  shopName: { fontSize:16, fontWeight:'800', color: c.text, flexShrink:1 },
  colisBox: { marginBottom: 10 },
  itemsBox: { backgroundColor: dark ? c.bg : '#F7F8FA', borderRadius:12, padding:10, marginTop:8 },
  itemRow: { flexDirection:'row', alignItems:'center', paddingVertical:3 },
  itemQty: { fontWeight:'800', color:BRAND, width:32 },
  itemName: { color: dark ? c.textSoft : '#333', flexShrink:1 },
  chips: { flexDirection:'row', gap:8, marginTop:10, marginBottom:8, flexWrap:'wrap' },
  pill: { backgroundColor: dark ? c.border : '#F2F3F5', borderRadius:999, paddingVertical:6, paddingHorizontal:12 },
  pillTxt: { fontWeight:'700', color: c.text },
  actions: { flexDirection:'row', justifyContent:'space-between', marginTop:12, columnGap:10 },
  btn: { flex:1, height:BTN_H, borderRadius:BTN_R, alignItems:'center', justifyContent:'center', paddingHorizontal:10 },
  primary: { backgroundColor: BRAND },
  ghost: { backgroundColor: c.card, borderWidth:1, borderColor: dark ? c.borderStrong : '#E6E8EB' },
  btnTxtLight: { color:'#fff', fontSize:16, fontWeight:'700' },
  closeBtn: { backgroundColor: dark ? c.borderStrong : '#111', borderRadius:14, paddingVertical:16, marginHorizontal:16, marginBottom:20, alignItems:'center' },
  closeBtnTxt: { color:'#fff', fontSize:16, fontWeight:'800' },
});
