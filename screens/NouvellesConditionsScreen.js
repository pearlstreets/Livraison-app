import React, { useMemo, useState } from 'react';
import { ScrollView, View, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import TrajetsEditeur, { CaseCgu } from '../components/TrajetsEditeur';
import { accepterCgu, enregistrerTrajets, trajetComplet, trajetsDe, urlCgu } from '../services/cotransport';

const BRAND = '#FF6A13';

// Livreur particulier déjà inscrit : nouvelles conditions (cotransportage) à
// accepter et trajets habituels à saisir. Affiché à la place de l'accueil ;
// la barre d'onglets reste là (Profil, déconnexion, suppression du compte).
export default function NouvellesConditionsScreen() {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const s = useMemo(() => styles(colors), [colors]);
  const { t, lang } = useLanguage();
  const { user, applyProfile, refreshProfile } = useAuth() || {};
  const cguAFaire = user?.cgu_a_jour !== true;
  const [cochee, setCochee] = useState(false);
  const [trajets, setTrajets] = useState(() => {
    const l = trajetsDe(user);
    return l.length ? l : [{}];
  });
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  const trajetsOk = trajets.length > 0 && trajets.every(trajetComplet);
  const caseOk = !cguAFaire || cochee;
  const pret = trajetsOk && caseOk && !envoi;
  const motif = !caseOk ? t('cotransportCguRequired') : !trajetsOk ? t('cotransportRoutesRequired') : '';

  const valider = async () => {
    if (!pret) return;
    setEnvoi(true);
    setErreur('');
    try {
      // CGU acceptées : profil appliqué tout de suite, un échec des trajets
      // ne les redemande pas.
      if (cguAFaire) {
        const apresCgu = await accepterCgu();
        if (apresCgu && typeof apresCgu === 'object' && applyProfile) applyProfile(apresCgu);
      }
      const domicile = { lat: user?.domicile_lat, lng: user?.domicile_lng };
      const profil = await enregistrerTrajets(trajets, domicile);
      if (profil && typeof profil === 'object' && applyProfile) applyProfile(profil);
      else await refreshProfile?.();
    } catch (e) {
      setErreur(e?.isNetworkError ? t('errorNetwork') : (e?.serverMessage || t('genericError')));
    } finally {
      setEnvoi(false);
    }
  };

  return (
    <ScrollView style={s.ecran} contentContainerStyle={[s.contenu, { paddingTop: insets.top + 16 }]} keyboardShouldPersistTaps="handled">
      <View style={s.icone}><Ionicons name="document-text-outline" size={32} color={BRAND} /></View>
      <Text style={s.titre}>{t('cotransportNewTermsTitle')}</Text>
      <Text style={s.texte}>{t('cotransportNewTermsIntro')}</Text>
      {['cotransportNewTermsPoint1', 'cotransportNewTermsPoint2', 'cotransportNewTermsPoint3'].map((cle) => (
        <View key={cle} style={s.point}>
          <Ionicons name="checkmark-circle" size={18} color={BRAND} style={{ marginRight: 8, marginTop: 1 }} />
          <Text style={[s.texte, { flex: 1, marginTop: 0 }]}>{t(cle)}</Text>
        </View>
      ))}

      <Text style={s.section}>{t('cotransportRoutesTitle')}</Text>
      <Text style={s.aide}>{t('cotransportRoutesHint')}</Text>
      <TrajetsEditeur trajets={trajets} onChange={setTrajets} />

      {cguAFaire && <CaseCgu cochee={cochee} onToggle={() => setCochee((v) => !v)} url={urlCgu(user, lang)} />}

      {!!motif && !erreur && <Text style={s.motif}>{motif}</Text>}
      {!!erreur && <Text style={s.erreur}>{erreur}</Text>}
      <Pressable style={[s.bouton, !pret && s.boutonInactif]} onPress={valider} disabled={!pret} accessibilityRole="button" accessibilityState={{ disabled: !pret }}>
        {envoi ? <ActivityIndicator color="#fff" /> : <Text style={s.boutonTxt}>{erreur ? t('retry') : t('cotransportValidate')}</Text>}
      </Pressable>
    </ScrollView>
  );
}

const styles = (c) => StyleSheet.create({
  ecran: { flex: 1, backgroundColor: c.bg },
  contenu: { paddingHorizontal: 20, paddingBottom: 40 },
  icone: { width: 56, height: 56, borderRadius: 28, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  titre: { fontSize: 22, fontWeight: '800', color: c.text, textAlign: 'center', marginTop: 12 },
  texte: { fontSize: 14, color: c.textSoft, lineHeight: 20, marginTop: 10 },
  point: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 10 },
  section: { fontSize: 16, fontWeight: '700', color: c.text, marginTop: 24 },
  aide: { fontSize: 12, color: c.textMuted, lineHeight: 17, marginTop: 6 },
  motif: { fontSize: 13, color: c.textMuted, marginTop: 16, textAlign: 'center' },
  erreur: { fontSize: 13, color: c.danger, marginTop: 16, textAlign: 'center' },
  bouton: { height: 48, backgroundColor: BRAND, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  boutonInactif: { opacity: 0.5 },
  boutonTxt: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
