// Page de langue, design « liste claire » commun aux 4 apps (27/12/2026) :
// drapeau rond, nom d'origine, nom traduit en gris, rond à cocher, puis Continuer.
// Ouverte depuis le menu et depuis la connexion.
import React, { useState } from 'react';
import { FlatList, Image, Modal, Platform, Pressable, StyleSheet, Text, View } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import translations from '../contexts/translations';
import NOMS from '../contexts/nomsLangues';

const BRAND = '#FF6A13';
const LOGO = require('../assets/icon.png');
const DRAPEAUX = {
  fr: require('../assets/drapeaux/fr.webp'),
  en: require('../assets/drapeaux/gb.webp'),
  es: require('../assets/drapeaux/es.webp'),
  zh: require('../assets/drapeaux/cn.webp'),
  ar: require('../assets/drapeaux/sa.webp'),
  de: require('../assets/drapeaux/de.webp'),
  nl: require('../assets/drapeaux/nl.webp'),
  it: require('../assets/drapeaux/it.webp'),
  pt: require('../assets/drapeaux/pt.webp'),
  ja: require('../assets/drapeaux/jp.webp'),
  th: require('../assets/drapeaux/th.webp'),
  sv: require('../assets/drapeaux/se.webp'),
  ru: require('../assets/drapeaux/ru.webp'),
};

export default function PageLangue({ visible, onClose }) {
  return (
    <Modal visible={visible} animationType="slide" presentationStyle="pageSheet" onRequestClose={onClose}>
      {visible ? <Contenu onClose={onClose} /> : null}
    </Modal>
  );
}

function Contenu({ onClose }) {
  const { lang, setLang, t, LANGUAGES } = useLanguage();
  const { dark, colors } = useTheme();
  const insets = useSafeAreaInsets();
  const [choisie, setChoisie] = useState(lang);
  // Langue active en tête. Figée : l'ordre ne bouge pas quand on en choisit une autre.
  const [langues] = useState(() => [
    ...LANGUAGES.filter((l) => l.code === lang),
    ...LANGUAGES.filter((l) => l.code !== lang),
  ]);
  // Titre, noms et bouton passent dans la langue touchée.
  const noms = NOMS[choisie] || NOMS.fr;
  const texte = dark ? colors.text : '#111';
  const trait = dark ? colors.border : '#EFF1F3';

  const continuer = () => {
    setLang(choisie);
    onClose();
  };

  return (
    <View style={[s.page, { backgroundColor: dark ? colors.card : '#fff', paddingTop: Platform.OS === 'android' ? insets.top : 0 }]}>
      <Pressable onPress={onClose} hitSlop={10} accessibilityRole="button" accessibilityLabel={t('close')}
        style={[s.fermer, Platform.OS === 'android' && { top: insets.top + 14 }]}>
        <Ionicons name="close" size={28} color={texte} />
      </Pressable>
      <View style={s.colonne}>
        <Image source={LOGO} style={s.logo} accessibilityLabel="Pearl Delivery" />
        <Text accessibilityRole="header" style={[s.titre, { color: texte }]}>{noms.titre}</Text>
        <FlatList
          style={s.liste}
          data={langues}
          extraData={choisie}
          initialNumToRender={langues.length}
          keyExtractor={(l) => l.code}
          showsVerticalScrollIndicator={false}
          renderItem={({ item: l, index }) => {
            const active = l.code === choisie;
            return (
              <Pressable
                onPress={() => setChoisie(l.code)}
                accessibilityRole="radio"
                accessibilityState={{ checked: active }}
                accessibilityLabel={l.native}
                style={[s.ligne, { borderBottomColor: trait }, index === langues.length - 1 && s.derniereLigne]}
              >
                <Image source={DRAPEAUX[l.code]} style={s.drapeau} />
                <Text style={[s.nom, { color: texte }]} numberOfLines={1}>{l.native}</Text>
                {/* Masqué quand il répète le nom d'origine. */}
                <Text style={[s.nomTraduit, dark && { color: colors.textMuted }]} numberOfLines={1}>
                  {noms[l.code] !== l.native ? noms[l.code] : ''}
                </Text>
                {active
                  ? <Ionicons name="checkmark-circle" size={24} color={BRAND} />
                  : <View style={[s.rond, dark && { borderColor: colors.borderStrong }]} />}
              </Pressable>
            );
          }}
        />
        <Pressable style={[s.bouton, { marginBottom: Math.max(insets.bottom, 16) }]} onPress={continuer} accessibilityRole="button">
          <Text style={s.boutonTxt} numberOfLines={1}>{translations[choisie]?.continueAction || t('continueAction')}</Text>
        </Pressable>
      </View>
    </View>
  );
}

const s = StyleSheet.create({
  page: { flex: 1 },
  fermer: { position: 'absolute', top: 14, start: 14, zIndex: 1 },
  // La colonne suit la fenêtre et s'arrête à une largeur de lecture confortable (iPad).
  colonne: { flex: 1, width: '100%', maxWidth: 480, alignSelf: 'center', paddingHorizontal: 20 },
  logo: { alignSelf: 'center', width: 64, height: 64, borderRadius: 18, marginTop: 24 },
  titre: { fontSize: 24, lineHeight: 30, fontWeight: '800', textAlign: 'center', marginTop: 14, marginBottom: 12 },
  liste: { flex: 1 },
  // Reste de gauche à droite même en arabe (drapeau à gauche, noms surtout latins).
  ligne: { direction: 'ltr', flexDirection: 'row', alignItems: 'center', minHeight: 48, paddingHorizontal: 4, borderBottomWidth: 1 },
  derniereLigne: { borderBottomWidth: 0 },
  drapeau: { width: 28, height: 28, borderRadius: 14, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(0,0,0,0.12)', marginEnd: 14 },
  nom: { fontSize: 16.5, fontWeight: '600' },
  nomTraduit: { flex: 1, textAlign: 'right', fontSize: 14, color: '#7B828A', marginHorizontal: 12 },
  rond: { width: 22, height: 22, borderRadius: 11, borderWidth: 1.5, borderColor: '#D5D9DE', margin: 1 },
  bouton: { backgroundColor: BRAND, borderRadius: 14, height: 54, alignItems: 'center', justifyContent: 'center', marginTop: 10 },
  boutonTxt: { color: '#fff', fontWeight: '800', fontSize: 17 },
});
