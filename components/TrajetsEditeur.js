import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, Pressable, ActivityIndicator, StyleSheet, Linking } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useTheme } from '../contexts/ThemeContext';
import { useLanguage } from '../contexts/LanguageContext';
import { chercherAdresses, MAX_TRAJETS, trajetComplet } from '../services/cotransport';

const BRAND = '#FF6A13';

// Saisie d'une adresse avec suggestions Photon (anti-rebond 350 ms, requête
// précédente annulée). Valeur : {adresse, lat, lng} ; texte tapé sans choisir
// de suggestion = adresse sans coordonnées (non valable pour le serveur).
export function ChampAdresse({ label, valeur, onChange, placeholder }) {
  const { colors } = useTheme();
  const { t, lang } = useLanguage();
  const s = useMemo(() => styles(colors), [colors]);
  const [texte, setTexte] = useState(valeur?.adresse || '');
  const [suggestions, setSuggestions] = useState([]);
  const [recherche, setRecherche] = useState(false);
  const minuteurRef = useRef(null);
  const controleurRef = useRef(null);

  // Valeur changée de l'extérieur (profil relu) : le texte suit.
  const adresseExterne = valeur?.adresse || '';
  useEffect(() => { setTexte(adresseExterne); }, [adresseExterne]);

  const arreter = useCallback(() => {
    if (minuteurRef.current) { clearTimeout(minuteurRef.current); minuteurRef.current = null; }
    if (controleurRef.current) { try { controleurRef.current.abort(); } catch { /* déjà fini */ } controleurRef.current = null; }
  }, []);
  useEffect(() => arreter, [arreter]);

  const taper = (txt) => {
    setTexte(txt);
    onChange?.(txt ? { adresse: txt } : null);
    arreter();
    if (String(txt).trim().length < 3) { setSuggestions([]); setRecherche(false); return; }
    minuteurRef.current = setTimeout(async () => {
      const controleur = typeof AbortController !== 'undefined' ? new AbortController() : null;
      controleurRef.current = controleur;
      setRecherche(true);
      try {
        const liste = await chercherAdresses(txt, { signal: controleur?.signal, lang });
        if (controleurRef.current === controleur) setSuggestions(liste);
      } catch {
        // Réseau ou géocodeur indisponible (ou requête annulée) : pas de suggestion.
        if (controleurRef.current === controleur) setSuggestions([]);
      } finally {
        if (controleurRef.current === controleur) { setRecherche(false); controleurRef.current = null; }
      }
    }, 350);
  };

  const choisir = (sg) => {
    arreter();
    setTexte(sg.adresse);
    setSuggestions([]);
    setRecherche(false);
    onChange?.({ adresse: sg.adresse, lat: sg.lat, lng: sg.lng });
  };

  const sansCoordonnees = !!texte && !trajetComplet({ depart: valeur, arrivee: valeur });
  return (
    <View>
      {!!label && <Text style={s.label}>{label}</Text>}
      <TextInput
        style={s.input}
        value={texte}
        onChangeText={taper}
        placeholder={placeholder || t('cotransportAddressPlaceholder')}
        placeholderTextColor={colors.textFaint}
        autoCorrect={false}
      />
      {recherche && <ActivityIndicator size="small" color={BRAND} style={{ marginTop: 6 }} />}
      {suggestions.length > 0 && (
        <View style={s.suggestions}>
          {suggestions.map((sg) => (
            <TouchableOpacity key={sg.adresse} onPress={() => choisir(sg)} style={s.suggestion}>
              <Text style={s.suggestionTxt}>{sg.adresse}</Text>
            </TouchableOpacity>
          ))}
        </View>
      )}
      {sansCoordonnees && !recherche && suggestions.length === 0 && (
        <Text style={s.aide}>{t('cotransportPickSuggestion')}</Text>
      )}
    </View>
  );
}

// 1 à 3 trajets départ / arrivée, ajout et suppression.
export default function TrajetsEditeur({ trajets, onChange }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const s = useMemo(() => styles(colors), [colors]);
  const liste = Array.isArray(trajets) && trajets.length ? trajets : [{}];

  const maj = (i, champ, v) => onChange?.(liste.map((tr, j) => (j === i ? { ...tr, [champ]: v } : tr)));
  const retirer = (i) => onChange?.(liste.filter((_, j) => j !== i));
  const ajouter = () => onChange?.([...liste, {}]);

  return (
    <View>
      {liste.map((tr, i) => (
        <View key={i} style={s.carte}>
          <View style={s.entete}>
            <Text style={s.titre}>{t('cotransportRouteN', { n: i + 1 })}</Text>
            {liste.length > 1 && (
              <TouchableOpacity onPress={() => retirer(i)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('cotransportRemoveRoute')}>
                <Ionicons name="close-circle" size={20} color={colors.danger || '#EF4444'} />
              </TouchableOpacity>
            )}
          </View>
          <ChampAdresse label={t('cotransportFrom')} valeur={tr?.depart || null} onChange={(v) => maj(i, 'depart', v)} />
          <ChampAdresse label={t('cotransportTo')} valeur={tr?.arrivee || null} onChange={(v) => maj(i, 'arrivee', v)} />
        </View>
      ))}
      {liste.length < MAX_TRAJETS && (
        <TouchableOpacity onPress={ajouter} style={s.ajouter} accessibilityRole="button">
          <Ionicons name="add-circle-outline" size={20} color={BRAND} style={{ marginRight: 8 }} />
          <Text style={s.ajouterTxt}>{t('cotransportAddRoute')}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

// Case obligatoire des CGU livreur, le nom des conditions dans la phrase est le lien vers la page.
export function CaseCgu({ cochee, onToggle, url }) {
  const { colors } = useTheme();
  const { t } = useLanguage();
  const s = useMemo(() => styles(colors), [colors]);
  return (
    <Pressable style={s.caseLigne} onPress={onToggle} accessibilityRole="checkbox" accessibilityState={{ checked: !!cochee }}>
      <Ionicons name={cochee ? 'checkbox' : 'square-outline'} size={22} color={cochee ? BRAND : '#9CA3AF'} style={{ marginRight: 10 }} />
      <View style={{ flex: 1 }}>
        <Text style={s.caseTxt}>
          {t('acceptCguAvant')}
          <Text style={s.lien} onPress={() => { if (url) Linking.openURL(url).catch(() => {}); }} accessibilityRole="link">{t('acceptCguLien')}</Text>
          {t('acceptCguApres')}
        </Text>
      </View>
    </Pressable>
  );
}

const styles = (c) => StyleSheet.create({
  label: { fontSize: 12, fontWeight: '600', color: c.text, marginBottom: 5, marginTop: 12 },
  input: { height: 45, backgroundColor: c.input, borderRadius: 10, borderWidth: 1, borderColor: c.inputBorder, paddingHorizontal: 10, fontSize: 13, color: c.text },
  suggestions: { borderWidth: 1, borderColor: c.inputBorder, borderRadius: 10, marginTop: 6, overflow: 'hidden', backgroundColor: c.card },
  suggestion: { paddingVertical: 10, paddingHorizontal: 12, borderBottomWidth: 1, borderBottomColor: c.border },
  suggestionTxt: { fontSize: 13, color: c.text },
  aide: { fontSize: 12, lineHeight: 17, color: c.textMuted, marginTop: 6 },
  carte: { borderWidth: 1, borderColor: c.inputBorder, borderRadius: 12, padding: 12, marginTop: 12, backgroundColor: c.card },
  entete: { flexDirection: 'row', alignItems: 'center' },
  titre: { flex: 1, fontSize: 14, fontWeight: '700', color: c.text },
  ajouter: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', minHeight: 48, borderRadius: 10, borderWidth: 1, borderColor: c.inputBorder, marginTop: 10, backgroundColor: c.card },
  ajouterTxt: { fontSize: 13, fontWeight: '600', color: BRAND },
  caseLigne: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 22 },
  caseTxt: { flex: 1, fontSize: 13, color: c.textSoft, lineHeight: 19 },
  lien: { color: BRAND, fontWeight: '600', textDecorationLine: 'underline' },
});
