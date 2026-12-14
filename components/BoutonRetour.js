import React from 'react';
import { Pressable, View, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { dirIcon } from '../lib/rtl';

// Bouton retour commun à tous les écrans : cercle de 36 pt à bord fin,
// chevron fin, zone tactile de 44 pt. Chevron inversé en RTL (dirIcon).
export default function BoutonRetour({ onPress, accessibilityLabel, style }) {
  const { dark } = useTheme();
  const { t } = useLanguage();
  return (
    <Pressable
      onPress={onPress}
      hitSlop={4}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel || t('back')}
      style={[s.zone, style]}
    >
      {({ pressed }) => (
        <View style={[s.cercle, dark && s.cercleSombre, pressed && s.presse]}>
          <Ionicons name={dirIcon('chevron-back')} size={20} color={dark ? '#F2F2F2' : '#222222'} />
        </View>
      )}
    </Pressable>
  );
}

const s = StyleSheet.create({
  zone: { width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  cercle: {
    width: 36, height: 36, borderRadius: 18, backgroundColor: '#FFFFFF',
    borderWidth: StyleSheet.hairlineWidth, borderColor: '#DDDDDD',
    alignItems: 'center', justifyContent: 'center',
    shadowColor: '#000', shadowOpacity: 0.06, shadowRadius: 3, shadowOffset: { width: 0, height: 1 }, elevation: 1,
  },
  cercleSombre: { backgroundColor: '#2A2A2A', borderColor: '#3A3A3A' },
  presse: { opacity: 0.7 },
});
