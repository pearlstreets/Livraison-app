import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View, Text, TextInput, Pressable, TouchableOpacity, ActivityIndicator, Alert, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as DocumentPicker from 'expo-document-picker';
import StatusBarShield from '../components/StatusBarShield';
import { dirIcon } from '../lib/rtl';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { authService } from '../services/authService';
import { uploadService } from '../services/uploadService';
import { champNumeroActivite, passerAutoEntrepreneur } from '../services/cotransport';

const BRAND = '#FF6A13';

// Profil > Mon statut (livreurs particuliers) : passage en auto-entrepreneur
// avec le numéro d'activité et l'attestation RC Pro. Le compte repasse en
// vérification après l'envoi.
export default function MonStatutScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const s = useMemo(() => styles(colors), [colors]);
  const { t } = useLanguage();
  const { user, applyProfile, refreshProfile } = useAuth() || {};
  const champ = useMemo(() => champNumeroActivite(user?.country), [user?.country]);

  const [numero, setNumero] = useState('');
  const [rcPro, setRcPro] = useState(null);
  const [confirme, setConfirme] = useState(false);
  const [envoi, setEnvoi] = useState(false);
  const [erreur, setErreur] = useState('');
  const [reseau, setReseau] = useState(false);
  const [fait, setFait] = useState(null);
  // Fiche du registre (France) : 'recherche', 'ok', 'introuvable', 'ferme' ou null.
  const [fiche, setFiche] = useState(null);
  const envoiRef = useRef(false);
  // Attestation déjà téléversée (même fichier) : pas de second envoi sur « Réessayer ».
  const televerseRef = useRef({ uri: '', url: '' });

  const numeroPropre = champ.nettoyer(numero);
  const numeroOk = champ.valide(numeroPropre) && fiche !== 'introuvable' && fiche !== 'ferme';
  const pret = numeroOk && !!rcPro?.uri && confirme && !envoi;

  // SIRET complet (France) : une lecture du registre public par numéro.
  useEffect(() => {
    if (!champ.ficheRegistre || !/^\d{14}$/.test(numeroPropre)) { setFiche(null); return undefined; }
    let actif = true;
    setFiche('recherche');
    authService.verifierSiret(numeroPropre)
      .then((r) => {
        if (!actif) return;
        const d = r?.data || {};
        if (r?.valid === false) setFiche('introuvable');
        else if (r?.valid !== true) setFiche(null);
        else if (r?.active === false || d?.active === false) setFiche('ferme');
        else setFiche('ok');
      })
      .catch(() => { if (actif) setFiche(null); });
    return () => { actif = false; };
  }, [champ.ficheRegistre, numeroPropre]);

  const choisirAttestation = async () => {
    try {
      const res = await DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true });
      const asset = !res?.canceled && Array.isArray(res?.assets) ? res.assets[0] : null;
      if (asset?.uri) {
        setRcPro({ uri: asset.uri, size: asset.size ?? null, type: asset.mimeType ?? 'application/octet-stream' });
        setErreur('');
      }
    } catch {
      Alert.alert(t('docUploadError'));
    }
  };

  const envoyer = async () => {
    if (!pret || envoiRef.current) return;
    envoiRef.current = true;
    setEnvoi(true);
    setErreur('');
    setReseau(false);
    try {
      let url = televerseRef.current.uri === rcPro.uri ? televerseRef.current.url : '';
      if (!url) {
        try {
          url = await uploadService.uploadDriverDoc({ fileUri: rcPro.uri, slot: 'rc_pro', size: rcPro.size, contentType: rcPro.type });
        } catch {
          setErreur(t('errorUploadFailed'));
          setReseau(true);
          return;
        }
        if (!url) { setErreur(t('errorUploadFailed')); setReseau(true); return; }
        televerseRef.current = { uri: rcPro.uri, url };
      }
      const { profil, message } = await passerAutoEntrepreneur({ numero: numeroPropre, rcProUrl: url });
      if (profil && applyProfile) applyProfile(profil);
      else await refreshProfile?.();
      setFait({ message: message || t('monStatutDoneText') });
    } catch (e) {
      if (e?.isNetworkError || !e?.status || e.status >= 500) {
        setErreur(t('errorNetwork'));
        setReseau(true);
      } else {
        setErreur(e?.serverMessage || t('genericError'));
      }
    } finally {
      envoiRef.current = false;
      setEnvoi(false);
    }
  };

  const retour = () => { try { navigation?.goBack?.(); } catch { /* navigation indisponible */ } };

  const entete = (
    <View style={[s.entete, { paddingTop: insets.top + 16 }]}>
      <Pressable onPress={retour} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('close')}>
        <Ionicons name={dirIcon('arrow-back')} size={24} color={colors?.text} />
      </Pressable>
      <Text style={s.titre} numberOfLines={1}>{t('monStatutTitle')}</Text>
      <View style={{ width: 24 }} />
    </View>
  );

  if (fait) {
    return (
      <>
        <ScrollView style={s.ecran} contentContainerStyle={{ paddingBottom: 40 }}>
          {entete}
          <View style={s.corps}>
            <View style={s.icone}><Ionicons name="checkmark-circle-outline" size={32} color={BRAND} /></View>
            <Text style={s.titreFait}>{t('monStatutDoneTitle')}</Text>
            <Text style={s.texteFait}>{fait.message}</Text>
            <Pressable style={s.bouton} onPress={retour} accessibilityRole="button">
              <Text style={s.boutonTxt}>{t('monStatutDoneButton')}</Text>
            </Pressable>
          </View>
        </ScrollView>
        <StatusBarShield />
      </>
    );
  }

  const numeroFauxVisible = numeroPropre.length > 0 && !champ.valide(numeroPropre) && (!champ.siret || numeroPropre.length >= 14);

  return (
    <>
      <ScrollView style={s.ecran} contentContainerStyle={{ paddingBottom: 40 }} keyboardShouldPersistTaps="handled">
        {entete}
        <View style={s.corps}>
          <View style={s.carte}>
            <Text style={s.etiquette}>{t('monStatutCurrent')}</Text>
            <Text style={s.statut}>{t('monStatutParticulier')}</Text>
          </View>
          <Text style={s.explication}>{t('monStatutExplain')}</Text>

          <Text style={s.section}>{t(champ.label)}</Text>
          <TextInput
            style={s.input}
            value={numero}
            onChangeText={(v) => { setNumero(v); setErreur(''); }}
            keyboardType={champ.clavier}
            autoCapitalize="characters"
            autoCorrect={false}
            maxLength={40}
            placeholderTextColor={colors?.textFaint || '#aaa'}
          />
          <Text style={s.aide}>{t(champ.aide)}</Text>
          {fiche === 'recherche' && (
            <View style={s.ligne}><ActivityIndicator size="small" color={BRAND} /><Text style={[s.aide, s.ligneTxt]}>{t('siretSearching')}</Text></View>
          )}
          {fiche === 'ok' && (
            <View style={s.ligne}><Ionicons name="checkmark-circle" size={16} color={BRAND} /><Text style={[s.aide, s.ligneTxt, { color: BRAND }]}>{t('siretFound')}</Text></View>
          )}
          {(fiche === 'introuvable' || fiche === 'ferme') && (
            <View style={s.ligne}><Ionicons name="alert-circle" size={16} color="#EF4444" /><Text style={[s.aide, s.ligneTxt, { color: '#EF4444' }]}>{t(fiche === 'ferme' ? 'siretClosed' : 'siretNotFound')}</Text></View>
          )}
          {numeroFauxVisible && <Text style={[s.aide, { color: '#EF4444' }]}>{t(champ.siret ? 'errorSiret' : 'monStatutNumInvalid')}</Text>}

          <TouchableOpacity onPress={choisirAttestation} style={[s.doc, rcPro?.uri && s.docActif]} accessibilityRole="button">
            <Ionicons name={rcPro?.uri ? 'checkmark-circle' : 'shield-checkmark-outline'} size={22} color={rcPro?.uri ? BRAND : '#9CA3AF'} style={{ marginRight: 12 }} />
            <View style={{ flex: 1 }}>
              <Text style={s.docTitre}>{t('docRcPro')} *</Text>
              <Text style={s.docAide}>{t('docHelpRcPro')}</Text>
              <Text style={[s.docAide, { color: rcPro?.uri ? BRAND : '#9CA3AF' }]}>{rcPro?.uri ? t('docUploaded') : t('docTapUpload')}</Text>
            </View>
            {rcPro?.uri && (
              <TouchableOpacity onPress={() => setRcPro(null)} style={{ padding: 4 }} accessibilityRole="button" accessibilityLabel={t('close')}>
                <Ionicons name="close-circle" size={20} color="#EF4444" />
              </TouchableOpacity>
            )}
          </TouchableOpacity>

          <Pressable style={s.caseLigne} onPress={() => setConfirme((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: confirme }}>
            <Ionicons name={confirme ? 'checkbox' : 'square-outline'} size={22} color={confirme ? BRAND : '#9CA3AF'} style={{ marginRight: 10 }} />
            <Text style={s.caseTxt}>{t('monStatutConfirm')}</Text>
          </Pressable>

          {!!erreur && <Text style={s.erreur}>{erreur}</Text>}
          <Pressable style={[s.bouton, !pret && s.boutonInactif]} onPress={envoyer} disabled={!pret} accessibilityRole="button" accessibilityState={{ disabled: !pret }}>
            {envoi ? <ActivityIndicator color="#fff" /> : <Text style={s.boutonTxt}>{reseau ? t('retry') : t('monStatutSubmit')}</Text>}
          </Pressable>
        </View>
      </ScrollView>
      <StatusBarShield />
    </>
  );
}

const styles = (c) => StyleSheet.create({
  ecran: { flex: 1, backgroundColor: c?.bg },
  entete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingBottom: 12 },
  titre: { flex: 1, textAlign: 'center', marginHorizontal: 8, fontSize: 18, fontWeight: '800', color: c?.text },
  corps: { paddingHorizontal: 16 },
  carte: { backgroundColor: c?.card, borderRadius: 12, padding: 14, borderWidth: 1, borderColor: c?.border },
  etiquette: { fontSize: 12, color: c?.textMuted },
  statut: { fontSize: 17, fontWeight: '800', color: c?.text, marginTop: 4 },
  explication: { fontSize: 14, color: c?.textSoft, lineHeight: 20, marginTop: 14 },
  section: { fontSize: 15, fontWeight: '700', color: c?.text, marginTop: 22 },
  input: { height: 48, borderWidth: 1, borderColor: c?.border, borderRadius: 10, paddingHorizontal: 12, marginTop: 8, fontSize: 16, color: c?.text, backgroundColor: c?.card },
  aide: { fontSize: 12, color: c?.textMuted, lineHeight: 17, marginTop: 6 },
  ligne: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  ligneTxt: { marginTop: 0, marginLeft: 6, flex: 1 },
  doc: { flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: c?.border, borderRadius: 10, padding: 12, marginTop: 22, backgroundColor: c?.card },
  docActif: { borderColor: BRAND },
  docTitre: { fontSize: 13, fontWeight: '600', color: c?.text },
  docAide: { fontSize: 11, color: c?.textMuted, marginTop: 2 },
  caseLigne: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 18 },
  caseTxt: { flex: 1, fontSize: 14, color: c?.text, lineHeight: 20 },
  erreur: { fontSize: 13, color: c?.danger || '#EF4444', marginTop: 16, textAlign: 'center' },
  bouton: { height: 48, backgroundColor: BRAND, borderRadius: 10, alignItems: 'center', justifyContent: 'center', marginTop: 20 },
  boutonInactif: { opacity: 0.5 },
  boutonTxt: { color: '#fff', fontWeight: '700', fontSize: 16 },
  icone: { width: 56, height: 56, borderRadius: 28, backgroundColor: c?.cardAlt, alignItems: 'center', justifyContent: 'center', alignSelf: 'center', marginTop: 24 },
  titreFait: { fontSize: 22, fontWeight: '800', color: c?.text, textAlign: 'center', marginTop: 12 },
  texteFait: { fontSize: 15, color: c?.textSoft, lineHeight: 22, marginTop: 12, textAlign: 'center' },
});
