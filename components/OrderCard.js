import React, { useState, useEffect, useRef, useMemo } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Linking, Animated, Image, ActivityIndicator } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { dirIcon, isRTL } from '../lib/rtl';
import { useLanguage } from '../contexts/LanguageContext';
import { useAuth } from '../contexts/AuthContext';
import { estCotransport } from '../services/cotransport';
import { useTheme } from '../contexts/ThemeContext';
import { estCoursier, PastillesColis } from './ColisCoursier';

// Bonus du livreur envoyés par le serveur (`bonus.details[].cle`).
const BONUS_ICONES = { zone_calme: 'map-marker-radius' };
const BONUS_LIBELLES = { zone_calme: 'bonusQuietZone' };
import { formatKm, formatMinutes, formatTime } from '../lib/i18nFormat';
// Alias : le module a déjà un helper local `fmtPrice` (parse des chaînes
// pré-formatées) — on importe donc le formateur devise sous un autre nom.
import { useCurrency as useDriverCurrency } from '../contexts/CurrencyContext';

const BRAND = '#FF6A13';
const BTN_HEIGHT = 40;
const BTN_RADIUS = 12;
const GAP = 10;
const BTN_FONTSIZE = 16;

/* ---------- Utils ---------- */
const isObj = (v) => v !== null && typeof v === 'object';
function pickTop(obj, keys) {
  for (const key of keys) {
    const path = key.split('.');
    let val = obj;
    for (const p of path) { if (!isObj(val) && typeof val !== 'object') { val = undefined; break; } val = val?.[p]; }
    if (val !== undefined && val !== null) return typeof val === 'string' ? (val.trim() ? val : undefined) : val;
  }
  return undefined;
}
function findByKeyRegex(root, regex) {
  if (!isObj(root)) return undefined;
  const q = [root], seen = new Set();
  while (q.length) { const cur = q.shift(); if (seen.has(cur)) continue; seen.add(cur);
    for (const k of Object.keys(cur)) { const v = cur[k]; if (regex.test(k)) return v; if (isObj(v)) q.push(v); }
  }
  return undefined;
}
const pickHybrid = (obj, tops, rx) => { const t = pickTop(obj, tops); return t !== undefined ? t : findByKeyRegex(obj, rx); };

const fmtKm = (v)=> v==null?undefined : (typeof v==='number' ? formatKm((v>1000? v/1000:v).toFixed(1))
  : ((s=>{const n=parseFloat(s.replace(',','.')); return isNaN(n)?s:(/km/i.test(s)?s:formatKm(n.toFixed(1)));})(String(v))));
const fmtMin=(v)=> v==null?undefined : (typeof v==='number' ? formatMinutes(Math.round(v>180? v/60:v))
  : ((s=>{const n=parseFloat(s.replace(',','.')); return isNaN(n)?s:(/(min|mn)/i.test(s)?s:formatMinutes(Math.round(n)));})(String(v))));
const fmtPrice=(v)=> v==null?undefined : (typeof v==='number' ? `${(Number.isInteger(v)&&v>1000? v/100:v).toFixed(2)} €`
  : ((s=>{const n=parseFloat(s.replace(',','.')); return isNaN(n)?(s.includes('€')?s:`${s} €`):`${n.toFixed(2)} €`;})(String(v))));

function openItinerary(order) {
  try {
    const addr = pickHybrid(order, ['dropoffAddress','destinationAddress','address','dropoff.address'], /(dropoff|destination).*address|^address$/i) || '';
    const lat  = pickHybrid(order, ['dropoffLat','destination.lat','lat'], /(dropoff|destination).*lat$|^lat$/i);
    const lng  = pickHybrid(order, ['dropoffLng','destination.lng','lng','lon','long','longitude'], /(dropoff|destination).*(lng|lon|long|longitude)$|^(lng|lon|long|longitude)$/i);
    let url;
    if (lat!=null && lng!=null) url=`https://www.google.com/maps/dir/?api=1&destination=${lat},${lng}`;
    else if (addr) url=`https://www.google.com/maps/dir/?api=1&destination=${encodeURIComponent(String(addr))}`;
    else url='https://www.google.com/maps';
    // Promesse : une erreur d'ouverture ne doit pas remonter en exception non gérée.
    Linking.openURL(url).catch(() => {});
  } catch {}
}

/* ---------- Countdown bar ---------- */
function CountdownBar({ seconds, onExpire, styles }) {
  const [remaining, setRemaining] = useState(seconds);
  const progress = useRef(new Animated.Value(1)).current;
  // Ref keeps the latest onExpire without re-running the expiration effect.
  const onExpireRef = useRef(onExpire);
  useEffect(() => { onExpireRef.current = onExpire; }, [onExpire]);

  useEffect(() => {
    const anim = Animated.timing(progress, {
      toValue: 0,
      duration: seconds * 1000,
      useNativeDriver: true,
    });
    anim.start();

    const interval = setInterval(() => {
      setRemaining(prev => {
        if (prev <= 1) {
          clearInterval(interval);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);

    // Arrêt de l'animation au démontage (carte retirée avant la fin).
    return () => { clearInterval(interval); anim.stop(); };
  }, []);

  // Fire onExpire AFTER the commit (not inside the setRemaining updater),
  // otherwise React warns: "Cannot update a component (OrdersScreen) while
  // rendering a different component (CountdownBar)".
  useEffect(() => {
    if (remaining === 0) {
      onExpireRef.current?.();
    }
  }, [remaining]);

  // Barre pleine qui glisse hors de son cadre (overflow hidden) : même rendu
  // qu'une largeur qui diminue, sans calcul de mise en page à chaque image.
  const [largeur, setLargeur] = useState(0);
  const glisse = useMemo(
    () => progress.interpolate({ inputRange: [0, 1], outputRange: [isRTL ? largeur : -largeur, 0] }),
    [progress, largeur],
  );

  const barColor = remaining > 10 ? BRAND : remaining > 5 ? '#f5a623' : '#e74c3c';

  return (
    <View style={styles.countdownWrap}>
      <View style={styles.countdownBarBg} onLayout={(e) => setLargeur(e.nativeEvent.layout.width)}>
        <Animated.View style={[styles.countdownBarFill, {
          backgroundColor: barColor,
          transform: [{ translateX: glisse }],
        }]} />
      </View>
      <Text style={[styles.countdownText, { color: barColor }]}>{remaining}s</Text>
    </View>
  );
}

/* ---------- Inline metrics ---------- */
function InlineMetrics({ distance, eta, items, readyTime, styles, colors, dark }) {
  const { t } = useLanguage();
  const segments = [];
  if (readyTime) segments.push({ icon: 'alarm-outline', label: t('readyAtTime', { time: readyTime }) });
  if (distance) segments.push({ icon: 'navigate-outline', label: distance });
  if (eta) segments.push({ icon: 'time-outline', label: eta });
  if (items) segments.push({ icon: 'cube-outline', label: `${items} ${items > 1 ? t('articles') : t('article')}` });
  if (segments.length === 0) return null;
  return (
    <View style={styles.metricsRow}>
      {segments.map((s, i) => (
        <View key={s.icon} style={styles.metricItem}>
          {i > 0 && <View style={styles.metricDot} />}
          <Ionicons name={s.icon} size={14} color={dark ? colors.textMuted : '#8E8E93'} />
          <Text style={styles.metricText}>{s.label}</Text>
        </View>
      ))}
    </View>
  );
}

/* ---------- Card ---------- */
// `enAcceptation` : acceptation de cette course déjà en cours (lancée depuis la
// fenêtre « Nouvelle course » par exemple) ; bouton désactivé avec l'indicateur.
function OrderCard({ order, onAccept, onDecline, onOpen, initialAccepted=false, enAcceptation=false }) {
  const { fmtPrice: fmtDriverPrice } = useDriverCurrency();
  const { t } = useLanguage();
  // Particulier (cotransportage) : montant du serveur tel quel, sans bonus.
  const particulier = estCotransport((useAuth() || {}).user);
  const { colors, dark } = useTheme();
  // Couleurs du thème : en mode clair, valeurs identiques à la carte d'origine.
  const styles = useMemo(() => makeStyles(colors, dark), [colors, dark]);
  const gris = dark ? colors.textMuted : '#8E8E93';
  const inferAccepted = ['accepted','acceptée','active','en_cours'].includes(String(order?.status||'').toLowerCase());
  const [accepted, setAccepted] = useState(inferAccepted || initialAccepted);

  const code = order?.orderNumber || pickHybrid(order, ['code','id','orderId'], /(code|order.?id)$/i) || t('order');
  // Envoi de documents et colis : pas de boutique, l'expéditeur à la place.
  const coursier = estCoursier(order);
  const category = coursier ? t('courierLabel') : pickHybrid(order, ['category','type','service'], /(category|type|service)/i);
  const merchant = pickHybrid(order, ['restaurant','merchantName','storeName','pickupName'], /(restaurant|merchant|store|pickup).*name/i);
  const address = pickHybrid(order, ['address','dropoffAddress','destinationAddress','dropoff.address'], /(address$|dropoff.*address|destination.*address)/i);

  const distance = fmtKm(pickHybrid(order, ['distanceText','distanceKm','distance'], /(distance|km)/i));
  const eta = fmtMin(pickHybrid(order, ['etaText','etaMinutes','duration','time'], /(eta|duration|time|min)/i));
  // Montant numérique EUR fourni par la source → devise du livreur ;
  // sinon on garde le parsing historique de la chaîne pré-formatée.
  const price = order?.priceEur != null
    ? fmtDriverPrice(order.priceEur)
    : fmtPrice(pickHybrid(order, ['priceText','price','amount','payout','total'], /(price|amount|payout|total|fare|cost)/i));
  // `items` peut être la liste des articles : on affiche alors leur nombre.
  const itemsBrut = pickHybrid(order, ['itemsCount','items','nbItems'], /(items|nb.*items)/i);
  const items = Array.isArray(itemsBrut) ? itemsBrut.length : (Number(itemsBrut) || 0);
  const shopImage = order?.shopImage || order?.shop_image || '';
  // Heure à laquelle la commande sera prête en boutique (serveur).
  const readyTime = order?.readyAt ? formatTime(order.readyAt) : '';

  // Un seul envoi d'acceptation, même sur un double appui rapide. Bouton
  // désactivé avec un indicateur pendant la requête ; si elle échoue
  // (onAccept renvoie false ou rejette), le bouton redevient utilisable.
  const acceptEnvoye = useRef(false);
  const [envoiAccept, setEnvoiAccept] = useState(false);
  const acceptOccupe = envoiAccept || enAcceptation;
  const handleAcceptOrItinerary = () => {
    if (!accepted) {
      if (acceptEnvoye.current || enAcceptation) return;
      acceptEnvoye.current = true;
      setEnvoiAccept(true);
      let resultat;
      try { resultat = typeof onAccept === 'function' ? onAccept(order) : undefined; } catch { resultat = false; }
      Promise.resolve(resultat)
        .catch(() => false)
        .then((ok) => {
          setEnvoiAccept(false);
          if (ok === false) acceptEnvoye.current = false;
          else setAccepted(true);
        });
    }
    else { openItinerary(order); }
  };

  // Compte à rebours et refus automatique : seulement pour une offre réservée
  // à ce livreur avec une fin donnée par le serveur. Les autres courses
  // restent dans la liste tant que le serveur les propose.
  const finOffre = order?.offerExpiresAt ? Date.parse(order.offerExpiresAt) : NaN;
  const [secondesOffre] = useState(() => (
    Number.isFinite(finOffre) ? Math.max(0, Math.ceil((finOffre - Date.now()) / 1000)) : null
  ));

  const handleExpire = () => {
    if (!accepted) {
      try { if (typeof onDecline === 'function') onDecline(order); } catch {}
    }
  };

  const openDetails = () => { try { if (typeof onOpen === 'function') onOpen(order); } catch {} };

  return (
    <View style={[styles.card, !accepted && styles.cardPending]}>
      {/* Countdown for pending orders */}
      {!accepted && secondesOffre != null && (
        <CountdownBar seconds={secondesOffre} onExpire={handleExpire} styles={styles} />
      )}

      {/* Header — ID pill (gauche) + prix dominant (droite) */}
      <View style={styles.header}>
        <View style={styles.idPill}>
          <Text style={styles.idPillText} numberOfLines={1}>{String(code)}</Text>
          {!!category && <Text style={styles.category} numberOfLines={1}>· {String(category)}</Text>}
        </View>
        {!!price && (
          <View style={styles.priceCol}>
            <View style={styles.priceWrap}>
              <Text style={styles.priceLead}>+</Text>
              <Text style={styles.priceText} numberOfLines={1}>{price}</Text>
            </View>
            {particulier && <Text style={styles.participationKm} numberOfLines={2}>{t('cotransportAmountByKm')}</Text>}
            {!particulier && order?.bonusEur > 0 && (
              <View style={styles.bonusPill}>
                <Text style={styles.bonusPillText}>{t('bonusIncluded', { montant: fmtDriverPrice(order.bonusEur) })}</Text>
              </View>
            )}
          </View>
        )}
      </View>

      {/* Bonus compris dans le prix (zone calme). */}
      {!particulier && Array.isArray(order?.bonus) && order.bonus.length > 0 && (
        <View style={styles.bonusRow}>
          {order.bonus.filter(Boolean).map((b, i) => (
            <View key={`${b.cle || 'bonus'}-${i}`} style={styles.bonusChip}>
              <MaterialCommunityIcons name={BONUS_ICONES[b.cle] || 'star-circle'} size={13} color={BRAND} />
              <Text style={styles.bonusTxt}>
                +{fmtDriverPrice(Number(b.montant) || 0)} {t(BONUS_LIBELLES[b.cle] || 'bonusLabel')}
              </Text>
            </View>
          ))}
        </View>
      )}

      {/* Restaurant — titre principal */}
      {!!merchant && (
        <TouchableOpacity activeOpacity={0.7} onPress={openDetails} style={styles.merchantRow}>
          {shopImage ? (
            <Image source={{ uri: shopImage }} style={styles.merchantImg} />
          ) : (
            <View style={styles.merchantIcon}>
              <MaterialCommunityIcons name={coursier ? 'package-variant-closed' : 'storefront'} size={14} color={BRAND} />
            </View>
          )}
          <Text style={styles.merchantText} numberOfLines={1}>{String(merchant)}</Text>
        </TouchableOpacity>
      )}

      {/* Envoi coursier : taille, type, pli scellé, fragile. */}
      {coursier && <PastillesColis order={order} compact style={styles.colisRow} />}

      {/* Adresse */}
      {!!address && (
        <View style={styles.addressRow}>
          <Ionicons name="location-sharp" size={14} color={colors.danger} style={{ marginTop: 1 }} />
          <Text style={styles.addressText} numberOfLines={2}>{String(address)}</Text>
        </View>
      )}

      {/* Métriques inline (prête à · km · min · articles) */}
      <InlineMetrics distance={distance} eta={eta} items={items} readyTime={readyTime} styles={styles} colors={colors} dark={dark} />

      <View style={styles.divider} />

      {!accepted ? (
        <>
          <View style={styles.actionsRow}>
            <TouchableOpacity
              style={styles.declineBtn}
              onPress={() => { try { if (typeof onDecline === 'function') onDecline(order); } catch {} }}
              accessibilityLabel={t('refuse')}
            >
              <Ionicons name="close" size={22} color={gris} />
            </TouchableOpacity>
            <TouchableOpacity
              style={styles.acceptBtn}
              onPress={handleAcceptOrItinerary}
              activeOpacity={0.85}
              disabled={acceptOccupe}
            >
              {acceptOccupe
                ? <ActivityIndicator size="small" color="#fff" style={{ marginRight: 6 }} />
                : <Ionicons name="checkmark-circle" size={20} color="#fff" style={{ marginRight: 6 }} />}
              <Text style={styles.acceptBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{t('accept')}</Text>
            </TouchableOpacity>
          </View>

          <TouchableOpacity style={styles.detailsLink} onPress={openDetails} activeOpacity={0.6}>
            <Text style={styles.detailsLinkText} numberOfLines={1}>{t('viewDetails')}</Text>
            <Ionicons name={dirIcon('chevron-forward')} size={14} color={gris} />
          </TouchableOpacity>
        </>
      ) : (
        <View style={styles.actionsRow}>
          <TouchableOpacity
            style={styles.acceptBtn}
            onPress={handleAcceptOrItinerary}
            activeOpacity={0.85}
          >
            <Ionicons name="navigate" size={18} color="#fff" style={{ marginRight: 6 }} />
            <Text style={styles.acceptBtnText} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{t('itinerary')}</Text>
          </TouchableOpacity>
          <TouchableOpacity style={styles.declineBtn} onPress={openDetails} accessibilityLabel={t('details')}>
            <Ionicons name="information" size={20} color={gris} />
          </TouchableOpacity>
        </View>
      )}
    </View>
  );
}

// Mémoïsée : la carte ne se redessine que si sa course ou ses rappels changent.
export default React.memo(OrderCard);

/* ---------- Styles ---------- */
const makeStyles = (c, dark) => StyleSheet.create({
  card: {
    backgroundColor: c.card,
    borderRadius: 22,
    paddingHorizontal: 18,
    paddingTop: 16,
    paddingBottom: 12,
    shadowColor: '#000',
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 0.08,
    shadowRadius: 16,
    elevation: 3,
    marginVertical: 4,
  },
  cardPending: {
    borderWidth: 1,
    borderColor: BRAND + '33',
  },

  // Countdown
  countdownWrap: { flexDirection: 'row', alignItems: 'center', marginBottom: 14 },
  countdownBarBg: { flex: 1, height: 5, backgroundColor: dark ? c.borderStrong : '#EEF1F4', borderRadius: 3, overflow: 'hidden', marginRight: 10 },
  countdownBarFill: { height: 5, borderRadius: 3 },
  countdownText: { fontWeight: '900', fontSize: 14, width: 34, textAlign: 'right' },

  // Header
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 },
  idPill: { flexDirection: 'row', alignItems: 'center', backgroundColor: dark ? c.border : '#F4F6F8', borderRadius: 8, paddingHorizontal: 8, paddingVertical: 4, flexShrink: 1, marginRight: 10 },
  idPillText: { fontSize: 11, fontWeight: '800', color: c.textMuted, letterSpacing: 0.5, flexShrink: 0 },
  category: { color: BRAND, fontWeight: '700', fontSize: 11, marginLeft: 4, flexShrink: 1 },
  priceCol: { alignItems: 'flex-end', flexShrink: 0, maxWidth: '60%' },
  priceWrap: { flexDirection: 'row', alignItems: 'baseline' },
  participationKm: { marginTop: 2, fontSize: 11, color: c.textMuted, textAlign: 'right' },
  bonusPill: { marginTop: 3, backgroundColor: '#00A86B', borderRadius: 8, paddingHorizontal: 7, paddingVertical: 2 },
  bonusPillText: { color: '#fff', fontSize: 11, fontWeight: '800' },
  bonusRow: { flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 },
  bonusChip: { flexDirection: 'row', alignItems: 'center', gap: 4, backgroundColor: c.cardAlt, borderRadius: 12, paddingHorizontal: 8, paddingVertical: 3, maxWidth: '100%' },
  bonusTxt: { color: BRAND, fontSize: 12, fontWeight: '800', flexShrink: 1 },
  priceLead: { color: BRAND, fontSize: 14, fontWeight: '800', marginRight: 1 },
  priceText: { color: BRAND, fontSize: 22, fontWeight: '900', letterSpacing: -0.4 },

  // Restaurant
  merchantRow: { flexDirection: 'row', alignItems: 'center', marginBottom: 6 },
  merchantIcon: { width: 22, height: 22, borderRadius: 11, backgroundColor: BRAND + '1A', alignItems: 'center', justifyContent: 'center', marginRight: 8 },
  merchantImg: { width: 30, height: 30, borderRadius: 8, marginRight: 8, backgroundColor: dark ? c.border : '#f0f0f0' },
  merchantText: { fontSize: 17, fontWeight: '800', color: c.text, flexShrink: 1, letterSpacing: -0.2 },

  // Envoi coursier
  colisRow: { marginBottom: 8 },

  // Address
  addressRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 6, marginBottom: 10, paddingLeft: 2 },
  addressText: { fontSize: 13, color: dark ? c.textSoft : '#4B5563', flexShrink: 1, lineHeight: 18 },

  // Inline metrics
  metricsRow: { flexDirection: 'row', alignItems: 'center', flexWrap: 'wrap', marginBottom: 14, paddingLeft: 2 },
  metricItem: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  metricDot: { width: 3, height: 3, borderRadius: 1.5, backgroundColor: dark ? c.chevron : '#D1D5DB', marginHorizontal: 8 },
  metricText: { fontSize: 13, color: dark ? c.textSoft : '#374151', fontWeight: '600' },

  // Divider
  divider: { height: 1, backgroundColor: dark ? c.border : '#F1F2F4', marginBottom: 12 },

  // Actions
  actionsRow: { flexDirection: 'row', alignItems: 'center', gap: 10 },
  declineBtn: {
    width: 48, height: 48, borderRadius: 14,
    backgroundColor: dark ? c.border : '#F4F6F8',
    alignItems: 'center', justifyContent: 'center',
  },
  acceptBtn: {
    flex: 1, height: 48, borderRadius: 14, paddingHorizontal: 10,
    backgroundColor: BRAND,
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center',
    shadowColor: BRAND, shadowOpacity: 0.3, shadowRadius: 8, shadowOffset: { width: 0, height: 4 }, elevation: 4,
  },
  acceptBtnText: { color: '#fff', fontSize: 16, fontWeight: '800', letterSpacing: -0.2, flexShrink: 1 },

  // Details link
  detailsLink: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 2, paddingVertical: 10, marginTop: 2 },
  detailsLinkText: { color: dark ? c.textMuted : '#8E8E93', fontSize: 13, fontWeight: '600', flexShrink: 1 },
});
