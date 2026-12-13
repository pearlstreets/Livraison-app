import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Ionicons, MaterialCommunityIcons } from '@expo/vector-icons';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';

// Envoi de documents et colis (coursier, 13/12/2026) : course sans boutique,
// d'un expéditeur à un destinataire. Le serveur marque la course
// `service_type: "courier"` et envoie le colis dans `parcel`
// (Backend/COURSIER_API.md § App livreur).

const BRAND = '#FF6A13';

// Vrai pour une course coursier (forme adaptée par adaptAssignment ou brute).
export function estCoursier(order) {
  return (order?.serviceType || order?.service_type) === 'courier';
}

// Colis de la course : `parcel` du serveur, `null` hors coursier.
export function colisDe(order) {
  const p = order?.parcel;
  return p && typeof p === 'object' ? p : null;
}

// Preuve de remise : photo seulement si l'expéditeur a choisi « laisser à la porte ».
export function preuveParPhoto(order) {
  if (!estCoursier(order)) return false;
  if (order?.proof) return order.proof === 'photo';
  return !!(order?.leaveAtDoor || order?.leave_at_door);
}

// Poids affiché sans zéros inutiles : "1.50" → "1.5".
function poids(v) {
  const n = Number(v);
  if (!Number.isFinite(n) || n <= 0) return '';
  return String(Math.round(n * 100) / 100);
}

// Pastilles du colis : type, taille, poids, pli scellé, fragile, à la porte.
// `compact` : carte de la liste (moins de pastilles, sans description).
export function PastillesColis({ order, compact = false, style }) {
  const { t } = useLanguage();
  const { colors, dark } = useTheme();
  const s = useMemo(() => makeStyles(colors, dark), [colors, dark]);
  const colis = colisDe(order);
  if (!estCoursier(order) || !colis) return null;
  const kg = poids(colis.weight_kg);
  const dims = Array.isArray(colis.max_dims_cm) && colis.max_dims_cm.length === 3
    ? colis.max_dims_cm.join('×') : '';
  const fragile = !!(colis.fragile || order?.is_fragile);
  const porte = !!(order?.leaveAtDoor || order?.leave_at_door);
  const taille = String(colis.size || '').toUpperCase();
  return (
    <View style={style}>
      <View style={s.ligne}>
        {!!colis.kind && (
          <View style={s.pastille}>
            <Ionicons name={colis.kind === 'document' ? 'document-text-outline' : 'cube-outline'} size={13} color={BRAND} />
            <Text style={s.txt}>{t(colis.kind === 'document' ? 'courierKindDocument' : 'courierKindParcel')}</Text>
          </View>
        )}
        {!!taille && (
          <View style={[s.pastille, s.pastilleTaille]}>
            <Text style={s.txtTaille}>{taille}</Text>
            {!compact && <Text style={s.txt}>{t(`courierSize${taille}`)}</Text>}
          </View>
        )}
        {!!kg && (
          <View style={s.pastille}>
            <MaterialCommunityIcons name="weight-kilogram" size={13} color={dark ? colors.textMuted : '#6B7280'} />
            <Text style={s.txt}>{t('courierWeight', { kg })}</Text>
          </View>
        )}
        {!compact && !!dims && (
          <View style={s.pastille}>
            <MaterialCommunityIcons name="ruler-square" size={13} color={dark ? colors.textMuted : '#6B7280'} />
            <Text style={s.txt}>{t('courierMaxDims', { dims })}</Text>
          </View>
        )}
        {!!colis.sealed && (
          <View style={[s.pastille, s.pastilleAlerte]}>
            <Ionicons name="lock-closed" size={13} color="#C0392B" />
            <Text style={[s.txt, { color: '#C0392B' }]}>{t('courierSealed')}</Text>
          </View>
        )}
        {fragile && (
          <View style={s.pastille}>
            <MaterialCommunityIcons name="package-variant" size={13} color="#e67e22" />
            <Text style={s.txt}>{t('fragileBadge')}</Text>
          </View>
        )}
        {porte && (
          <View style={s.pastille}>
            <Ionicons name="home-outline" size={13} color={BRAND} />
            <Text style={s.txt}>{t('courierLeaveAtDoor')}</Text>
          </View>
        )}
      </View>
      {!compact && !!colis.description && (
        <Text style={s.description}>
          <Text style={s.descriptionLabel}>{t('courierDescription')} : </Text>
          {String(colis.description)}
        </Text>
      )}
      {!compact && !!colis.sealed && <Text style={s.note}>{t('courierSealedNote')}</Text>}
    </View>
  );
}

const makeStyles = (c, dark) => StyleSheet.create({
  ligne: { flexDirection: 'row', flexWrap: 'wrap', gap: 6 },
  pastille: {
    flexDirection: 'row', alignItems: 'center', gap: 4, maxWidth: '100%',
    borderRadius: 12, paddingVertical: 4, paddingHorizontal: 8,
    backgroundColor: dark ? c.border : '#F4F6F8',
  },
  pastilleTaille: { backgroundColor: BRAND + '1A' },
  pastilleAlerte: { backgroundColor: dark ? c.border : '#FDECEA' },
  txt: { fontSize: 12, fontWeight: '700', color: dark ? c.textSoft : '#374151', flexShrink: 1 },
  txtTaille: { fontSize: 12, fontWeight: '900', color: BRAND },
  description: { marginTop: 8, fontSize: 13, color: dark ? c.textSoft : '#333', lineHeight: 18 },
  descriptionLabel: { fontWeight: '800', color: c.text },
  note: { marginTop: 6, fontSize: 12, color: dark ? c.textMuted : '#6B7280', lineHeight: 17 },
});
