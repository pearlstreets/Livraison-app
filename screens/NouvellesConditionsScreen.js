import React, { useEffect, useMemo, useState } from 'react';
import { ScrollView, View, Text, Pressable, ActivityIndicator, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import TrajetsEditeur, { CaseCgu } from '../components/TrajetsEditeur';
import { accepterCgu, cotransportAFaire, enregistrerTrajets, lireEtatCgu, trajetComplet, trajetsDe, urlCgu } from '../services/cotransport';

const BRAND = '#FF6A13';

// Livreur particulier déjà inscrit : nouvelles conditions (cotransportage) à
// accepter et trajets habituels à saisir. Affiché à la place de l'accueil ;
// la barre d'onglets reste là (Profil, déconnexion, suppression du compte).
// Tout autre livreur (auto-entrepreneur, société, particulier dont les
// trajets sont connus) dont les CGU ne sont pas à jour (15/12/2026) : la
// case des CGU et du mandat de facturation seule, sans les trajets.
// Délai de grâce (serveur : cgu_en_grace) ou serveur muet : `onPlusTard`
// donné par l'accueil, bouton « Plus tard » qui laisse livrer. `etatInitial` :
// état des CGU déjà lu par l'accueil (undefined = à lire ici).
export default function NouvellesConditionsScreen({ etatInitial, onPlusTard } = {}) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const s = useMemo(() => styles(colors), [colors]);
  const { t, lang } = useLanguage();
  const { user, applyProfile, refreshProfile } = useAuth() || {};
  const cguAFaire = user?.cgu_a_jour !== true;
  // Trajets demandés seulement au particulier à qui ils manquent (ou dont les
  // nouvelles conditions de cotransportage sont à accepter).
  const avecTrajets = cotransportAFaire(user);
  // Versions, adresse des CGU et fin du délai de grâce données par le serveur.
  const [etatCgu, setEtatCgu] = useState(etatInitial ?? null);
  useEffect(() => {
    let actif = true;
    if (cguAFaire && etatInitial === undefined) lireEtatCgu().then((e) => { if (actif) setEtatCgu(e); });
    return () => { actif = false; };
  }, [cguAFaire, etatInitial]);
  const [cochee, setCochee] = useState(false);
  const [trajets, setTrajets] = useState(() => {
    const l = trajetsDe(user);
    return l.length ? l : [{}];
  });
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');

  const trajetsOk = !avecTrajets || (trajets.length > 0 && trajets.every(trajetComplet));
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
        const apresCgu = await accepterCgu(etatCgu);
        if (apresCgu && typeof apresCgu === 'object' && applyProfile) applyProfile(apresCgu);
        if (!avecTrajets) {
          if (!apresCgu || typeof apresCgu !== 'object') await refreshProfile?.();
          return;
        }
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

  // Dernier jour pour accepter (délai de grâce), dans la langue de l'app.
  const finGrace = useMemo(() => {
    if (!etatCgu?.cgu_en_grace || !etatCgu?.cgu_fin_grace) return '';
    const d = new Date(etatCgu.cgu_fin_grace);
    if (Number.isNaN(d.getTime())) return '';
    try { return d.toLocaleDateString(lang || 'fr', { day: 'numeric', month: 'long', year: 'numeric' }); } catch { return d.toISOString().slice(0, 10); }
  }, [etatCgu, lang]);

  // Un titre, une ligne grise, les trajets, la case des CGU et un seul
  // bouton en bas (14/12/2026).
  return (
    <KeyboardAvoidingView style={s.ecran} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      <ScrollView contentContainerStyle={[s.contenu, { paddingTop: insets.top + 24 }]} keyboardShouldPersistTaps="handled">
        <Text style={s.titre}>{t('cotransportNewTermsTitle')}</Text>
        <Text style={s.chapo}>{avecTrajets ? t('cotransportNewTermsLigne') : t('cguLivreurLigne')}</Text>
        {!!finGrace && <Text style={s.aide}>{t('cguLivreurAvant', { date: finGrace })}</Text>}

        {avecTrajets && (
          <>
            <Text style={s.section}>{t('cotransportRoutesTitle')}</Text>
            <Text style={s.aide}>{t('cotransportRoutesLigne')}</Text>
            <TrajetsEditeur trajets={trajets} onChange={setTrajets} />
          </>
        )}

        {cguAFaire && <CaseCgu cochee={cochee} onToggle={() => setCochee((v) => !v)} url={urlCgu(etatCgu?.cgu_url ? etatCgu : user, lang)} />}
      </ScrollView>
      <View style={s.pied}>
        {!!motif && !erreur && <Text style={s.motif}>{motif}</Text>}
        {!!erreur && <Text style={s.erreur}>{erreur}</Text>}
        <Pressable style={[s.bouton, !pret && s.boutonInactif]} onPress={valider} disabled={!pret} accessibilityRole="button" accessibilityState={{ disabled: !pret }}>
          {envoi ? <ActivityIndicator color="#fff" /> : <Text style={s.boutonTxt}>{erreur ? t('retry') : t('cotransportValidate')}</Text>}
        </Pressable>
        {!!onPlusTard && (
          <Pressable style={s.plusTard} onPress={onPlusTard} disabled={envoi} accessibilityRole="button">
            <Text style={s.plusTardTxt}>{t('cguPlusTard')}</Text>
          </Pressable>
        )}
      </View>
    </KeyboardAvoidingView>
  );
}

const styles = (c) => StyleSheet.create({
  ecran: { flex: 1, backgroundColor: c.bg },
  contenu: { paddingHorizontal: 24, paddingBottom: 24 },
  titre: { fontSize: 28, fontWeight: '800', color: c.text },
  chapo: { fontSize: 15, color: c.textMuted, lineHeight: 21, marginTop: 8 },
  section: { fontSize: 16, fontWeight: '700', color: c.text, marginTop: 28 },
  aide: { fontSize: 13, color: c.textMuted, lineHeight: 18, marginTop: 6 },
  pied: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 16 },
  motif: { fontSize: 13, color: c.textMuted, marginBottom: 10, textAlign: 'center' },
  erreur: { fontSize: 13, color: c.danger, marginBottom: 10, textAlign: 'center' },
  bouton: { height: 54, backgroundColor: BRAND, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  boutonInactif: { opacity: 0.4 },
  boutonTxt: { color: '#fff', fontWeight: '800', fontSize: 17 },
  plusTard: { paddingTop: 14, alignItems: 'center' },
  plusTardTxt: { fontSize: 15, color: c.textMuted, fontWeight: '600' },
});
