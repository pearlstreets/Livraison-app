import React, { useMemo, useState } from 'react';
import { View, Text, StyleSheet, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { dirIcon } from '../lib/rtl';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import StatusBarShield from '../components/StatusBarShield';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';

const BRAND = '#FF6A13';

// Valeurs backend : bicycle / car / walk. Une ligne courte par véhicule : les
// tailles d'envoi reçues (même règle qu'à l'inscription).
const VEHICLES = [
  { id: 'car', icon: 'car-outline', labelKey: 'car', ligneKey: 'vehicleSizes_car' },
  { id: 'bicycle', icon: 'bicycle', labelKey: 'bike', ligneKey: 'vehicleSizes_bicycle' },
  { id: 'walk', icon: 'walk-outline', labelKey: 'walk', ligneKey: 'vehicleSizes_walk' },
];

// Une question, trois grandes cartes, un bouton (même esprit que l'écran
// « Comment livrez-vous ? », 14/12/2026).
export default function VehicleScreen({ navigation }) {
  const { t } = useLanguage();
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const s = useMemo(() => makeStyles(colors), [colors]);
  const { user, updateUser } = useAuth();
  // user.vehicle contient la valeur backend (bicycle/car/walk)
  const currentVehicle = user?.vehicle || 'bicycle';
  const [selected, setSelected] = useState(currentVehicle);
  // Empêche un double envoi pendant l'appel serveur.
  const [saving, setSaving] = useState(false);

  async function handleSave() {
    if (saving) return;
    setSaving(true);
    // Persiste via vehicle_type (champ backend autorisé par updateUser). Le
    // changement n'est confirmé qu'une fois accepté par le serveur.
    try {
      await updateUser({ vehicle_type: selected });
    } catch (e) {
      setSaving(false);
      Alert.alert(t('error'), e?.serverMessage || (e?.isNetworkError ? t('errorNetwork') : t('genericError')));
      return;
    }
    setSaving(false);
    Alert.alert(t('vehicleUpdated'), `${t('vehicleNow')} : ${t(VEHICLES.find((v) => v.id === selected)?.labelKey || 'bike')}`, [
      { text: t('ok') || 'OK', onPress: () => navigation.goBack() },
    ]);
  }

  const inchange = selected === currentVehicle;

  return (
    <View style={s.container}>
      <View style={[s.headerRow, { paddingTop: insets.top + 8 }]}>
        <Pressable onPress={() => navigation.goBack()} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('back')}>
          <Ionicons name={dirIcon('arrow-back')} size={24} color={colors.text} />
        </Pressable>
      </View>
      <ScrollView contentContainerStyle={s.contenu}>
        <Text style={s.question}>{t('cotransportHowDeliver')}</Text>
        {VEHICLES.map((v) => {
          const active = selected === v.id;
          return (
            <Pressable
              key={v.id}
              style={({ pressed }) => [s.carte, active && s.carteActive, pressed && s.cartePressee]}
              onPress={() => setSelected(v.id)}
              accessibilityRole="radio"
              accessibilityState={{ checked: active }}
              accessibilityLabel={`${t(v.labelKey)}. ${t(v.ligneKey)}`}
            >
              <View style={s.carteIcone}>
                <Ionicons name={v.icon} size={28} color={BRAND} />
              </View>
              <View style={s.carteTextes}>
                <Text style={s.carteTitre}>{t(v.labelKey) || v.id}</Text>
                <Text style={s.carteLigne}>{t(v.ligneKey)}</Text>
              </View>
              <Ionicons name={active ? 'checkmark-circle' : 'ellipse-outline'} size={26} color={active ? BRAND : colors.chevron} />
            </Pressable>
          );
        })}
      </ScrollView>
      <View style={s.pied}>
        <Pressable
          style={[s.saveBtn, inchange && s.saveBtnInactif]}
          onPress={handleSave}
          disabled={inchange || saving}
          accessibilityRole="button"
          accessibilityState={{ disabled: inchange || saving }}
        >
          {saving ? <ActivityIndicator color="#fff" /> : <Text style={s.saveTxt}>{t('save') || 'Enregistrer'}</Text>}
        </Pressable>
      </View>
      <StatusBarShield />
    </View>
  );
}

const makeStyles = (c) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg },
  headerRow: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 4 },
  contenu: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24 },
  question: { fontSize: 28, fontWeight: '800', color: c.text, marginBottom: 24 },
  carte: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderRadius: 18,
    borderWidth: 1, borderColor: c.borderStrong, paddingVertical: 18, paddingHorizontal: 16, marginBottom: 14,
  },
  carteActive: { borderColor: BRAND, borderWidth: 2, paddingVertical: 17, paddingHorizontal: 15 },
  cartePressee: { opacity: 0.7 },
  carteIcone: { width: 56, height: 56, borderRadius: 28, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' },
  carteTextes: { flex: 1, marginHorizontal: 14 },
  carteTitre: { fontSize: 18, fontWeight: '700', color: c.text },
  carteLigne: { fontSize: 14, lineHeight: 20, color: c.textMuted, marginTop: 4 },
  pied: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 20 },
  saveBtn: { height: 54, backgroundColor: BRAND, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  saveBtnInactif: { opacity: 0.4 },
  saveTxt: { color: '#fff', fontWeight: '800', fontSize: 17 },
});
