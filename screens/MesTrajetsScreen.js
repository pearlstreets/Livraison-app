import React, { useMemo, useState } from 'react';
import { ScrollView, View, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import StatusBarShield from '../components/StatusBarShield';
import { dirIcon } from '../lib/rtl';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import TrajetsEditeur, { ChampAdresse } from '../components/TrajetsEditeur';
import { enregistrerTrajets, trajetComplet, trajetsDe } from '../services/cotransport';

const BRAND = '#FF6A13';

// Profil > Mes trajets (livreurs particuliers) : trajets habituels et domicile.
export default function MesTrajetsScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const s = useMemo(() => styles(colors), [colors]);
  const { t } = useLanguage();
  const { user, applyProfile, refreshProfile } = useAuth() || {};
  const [trajets, setTrajets] = useState(() => {
    const l = trajetsDe(user);
    return l.length ? l : [{}];
  });
  // Domicile connu : position seule (le serveur ne rend pas l'adresse).
  const domicileConnu = user?.domicile_lat != null && user?.domicile_lng != null;
  const [domicile, setDomicile] = useState(null);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [enregistre, setEnregistre] = useState(false);

  const trajetsOk = trajets.length > 0 && trajets.every(trajetComplet);
  // Domicile tapé sans choisir de suggestion : non valable.
  const domicileOk = !domicile || trajetComplet({ depart: domicile, arrivee: domicile });
  const pret = trajetsOk && domicileOk && !envoi;
  const motif = !trajetsOk ? t('cotransportRoutesRequired') : !domicileOk ? t('cotransportPickSuggestion') : '';

  const enregistrer = async () => {
    if (!pret) return;
    setEnvoi(true);
    setErreur('');
    setEnregistre(false);
    try {
      const pointDomicile = domicile || { lat: user?.domicile_lat, lng: user?.domicile_lng };
      const profil = await enregistrerTrajets(trajets, pointDomicile);
      if (profil && typeof profil === 'object' && applyProfile) applyProfile(profil);
      else await refreshProfile?.();
      setEnregistre(true);
    } catch (e) {
      setErreur(e?.isNetworkError ? t('errorNetwork') : (e?.serverMessage || t('genericError')));
    } finally {
      setEnvoi(false);
    }
  };

  const changer = (setter) => (v) => { setter(v); setEnregistre(false); };

  return (
    <>
      <ScrollView style={s.ecran} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        <View style={[s.entete, { paddingTop: insets.top + 16 }]}>
          <Pressable onPress={() => navigation?.goBack?.()} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('back')}>
            <Ionicons name={dirIcon('arrow-back')} size={24} color={colors.text} />
          </Pressable>
          <Text style={s.titre} numberOfLines={1}>{t('cotransportMyRoutes')}</Text>
          <View style={{ width: 24 }} />
        </View>
        <View style={s.corps}>
          <Text style={s.aide}>{t('cotransportRoutesHint')}</Text>
          <TrajetsEditeur trajets={trajets} onChange={changer(setTrajets)} />

          <Text style={s.section}>{t('cotransportHome')}</Text>
          <Text style={s.aide}>{t('cotransportHomeHint')}</Text>
          {domicileConnu && !domicile && <Text style={s.info}>{t('cotransportHomeSaved')}</Text>}
          <ChampAdresse valeur={domicile} onChange={changer(setDomicile)} />

          {!!motif && !erreur && <Text style={s.motif}>{motif}</Text>}
          {!!erreur && <Text style={s.erreur}>{erreur}</Text>}
          {enregistre && <Text style={s.ok}>{t('cotransportSaved')}</Text>}
          <Pressable style={[s.bouton, !pret && s.boutonInactif]} onPress={enregistrer} disabled={!pret} accessibilityRole="button" accessibilityState={{ disabled: !pret }}>
            {envoi ? <ActivityIndicator color="#fff" /> : <Text style={s.boutonTxt}>{erreur ? t('retry') : t('save')}</Text>}
          </Pressable>
        </View>
      </ScrollView>
      <StatusBarShield />
    </>
  );
}

const styles = (c) => StyleSheet.create({
  ecran: { flex: 1, backgroundColor: c.bg },
  entete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 },
  titre: { flex: 1, textAlign: 'center', marginHorizontal: 8, fontSize: 18, fontWeight: '800', color: c.text },
  corps: { paddingHorizontal: 16 },
  section: { fontSize: 16, fontWeight: '700', color: c.text, marginTop: 24 },
  aide: { fontSize: 12, color: c.textMuted, lineHeight: 17, marginTop: 6 },
  info: { fontSize: 12, color: c.textSoft, marginTop: 6 },
  motif: { fontSize: 13, color: c.textMuted, marginTop: 16, textAlign: 'center' },
  erreur: { fontSize: 13, color: c.danger, marginTop: 16, textAlign: 'center' },
  ok: { fontSize: 13, color: '#16a34a', marginTop: 16, textAlign: 'center', fontWeight: '600' },
  bouton: { height: 48, backgroundColor: BRAND, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 16 },
  boutonInactif: { opacity: 0.5 },
  boutonTxt: { color: '#fff', fontWeight: '700', fontSize: 16 },
});
