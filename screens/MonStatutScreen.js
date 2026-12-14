import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ScrollView, View, Text, TextInput, Pressable, TouchableOpacity, ActivityIndicator, Alert, StyleSheet, KeyboardAvoidingView, Platform } from 'react-native';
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
    <View style={[s.entete, { paddingTop: insets.top + 8 }]}>
      <Pressable onPress={retour} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('close')}>
        <Ionicons name={dirIcon('arrow-back')} size={24} color={colors?.text} />
      </Pressable>
    </View>
  );

  if (fait) {
    return (
      <View style={s.ecran}>
        {entete}
        <ScrollView contentContainerStyle={s.centre}>
          <View style={s.icone}><Ionicons name="checkmark-circle-outline" size={36} color={BRAND} /></View>
          <Text style={s.titreFait}>{t('monStatutDoneTitle')}</Text>
          <Text style={s.texteFait}>{fait.message}</Text>
        </ScrollView>
        <View style={s.pied}>
          <Pressable style={s.bouton} onPress={retour} accessibilityRole="button">
            <Text style={s.boutonTxt}>{t('monStatutDoneButton')}</Text>
          </Pressable>
        </View>
        <StatusBarShield />
      </View>
    );
  }

  const numeroFauxVisible = numeroPropre.length > 0 && !champ.valide(numeroPropre) && (!champ.siret || numeroPropre.length >= 14);
  const docAjoute = !!rcPro?.uri;

  // Un titre, une ligne, le numéro, l'attestation en grande carte, la case à
  // cocher et un seul bouton en bas (14/12/2026).
  return (
    <KeyboardAvoidingView style={s.ecran} behavior={Platform.OS === 'ios' ? 'padding' : undefined}>
      {entete}
      <ScrollView contentContainerStyle={s.contenu} keyboardShouldPersistTaps="handled">
        <Text style={s.titre}>{t('monStatutHeading')}</Text>
        <Text style={s.chapo}>{t('monStatutLead')}</Text>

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
        {fiche === 'recherche' ? (
          <View style={s.ligne}><ActivityIndicator size="small" color={BRAND} /><Text style={[s.aide, s.ligneTxt]}>{t('siretSearching')}</Text></View>
        ) : fiche === 'ok' ? (
          <View style={s.ligne}><Ionicons name="checkmark-circle" size={16} color={BRAND} /><Text style={[s.aide, s.ligneTxt, { color: BRAND }]}>{t('siretFound')}</Text></View>
        ) : (fiche === 'introuvable' || fiche === 'ferme') ? (
          <View style={s.ligne}><Ionicons name="alert-circle" size={16} color="#EF4444" /><Text style={[s.aide, s.ligneTxt, { color: '#EF4444' }]}>{t(fiche === 'ferme' ? 'siretClosed' : 'siretNotFound')}</Text></View>
        ) : numeroFauxVisible ? (
          <Text style={[s.aide, { color: '#EF4444' }]}>{t(champ.siret ? 'errorSiret' : 'monStatutNumInvalid')}</Text>
        ) : (
          <Text style={s.aide}>{t(champ.aide)}</Text>
        )}

        <TouchableOpacity onPress={choisirAttestation} style={[s.carte, docAjoute && s.carteActive]} accessibilityRole="button" accessibilityLabel={`${t('docRcPro')}. ${docAjoute ? t('docUploaded') : t('docTapUpload')}`}>
          <View style={s.carteIcone}>
            <Ionicons name={docAjoute ? 'checkmark' : 'shield-checkmark-outline'} size={28} color={BRAND} />
          </View>
          <View style={s.carteTextes}>
            <Text style={s.carteTitre}>{t('docRcPro')}</Text>
            <Text style={[s.carteLigne, docAjoute && { color: BRAND }]}>{docAjoute ? t('docUploaded') : t('docTapUpload')}</Text>
          </View>
          {docAjoute ? (
            <TouchableOpacity onPress={() => setRcPro(null)} hitSlop={8} accessibilityRole="button" accessibilityLabel={t('close')}>
              <Ionicons name="close-circle" size={24} color={colors?.chevron || '#9CA3AF'} />
            </TouchableOpacity>
          ) : (
            <Ionicons name="add-circle-outline" size={26} color={BRAND} />
          )}
        </TouchableOpacity>

        <Pressable style={s.caseLigne} onPress={() => setConfirme((v) => !v)} accessibilityRole="checkbox" accessibilityState={{ checked: confirme }}>
          <Ionicons name={confirme ? 'checkbox' : 'square-outline'} size={24} color={confirme ? BRAND : '#9CA3AF'} />
          <Text style={s.caseTxt}>{t('monStatutConfirm')}</Text>
        </Pressable>
      </ScrollView>
      <View style={s.pied}>
        {!!erreur && <Text style={s.erreur}>{erreur}</Text>}
        <Pressable style={[s.bouton, !pret && s.boutonInactif]} onPress={envoyer} disabled={!pret} accessibilityRole="button" accessibilityState={{ disabled: !pret }}>
          {envoi ? <ActivityIndicator color="#fff" /> : <Text style={s.boutonTxt}>{reseau ? t('retry') : t('send')}</Text>}
        </Pressable>
      </View>
      <StatusBarShield />
    </KeyboardAvoidingView>
  );
}

const styles = (c) => StyleSheet.create({
  ecran: { flex: 1, backgroundColor: c?.bg },
  entete: { flexDirection: 'row', alignItems: 'center', paddingHorizontal: 16, paddingBottom: 4 },
  contenu: { paddingHorizontal: 24, paddingTop: 12, paddingBottom: 24 },
  titre: { fontSize: 28, fontWeight: '800', color: c?.text },
  chapo: { fontSize: 15, color: c?.textMuted, lineHeight: 21, marginTop: 8 },
  section: { fontSize: 16, fontWeight: '700', color: c?.text, marginTop: 28 },
  input: { height: 54, borderWidth: 1, borderColor: c?.borderStrong, borderRadius: 14, paddingHorizontal: 16, marginTop: 8, fontSize: 18, color: c?.text, backgroundColor: c?.card },
  aide: { fontSize: 13, color: c?.textMuted, lineHeight: 18, marginTop: 8 },
  ligne: { flexDirection: 'row', alignItems: 'center', marginTop: 8 },
  ligneTxt: { marginTop: 0, marginLeft: 6, flex: 1 },
  carte: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: c?.card, borderRadius: 18,
    borderWidth: 1, borderColor: c?.borderStrong, paddingVertical: 18, paddingHorizontal: 16, marginTop: 24,
  },
  carteActive: { borderColor: BRAND },
  carteIcone: { width: 56, height: 56, borderRadius: 28, backgroundColor: c?.cardAlt, alignItems: 'center', justifyContent: 'center' },
  carteTextes: { flex: 1, marginHorizontal: 14 },
  carteTitre: { fontSize: 18, fontWeight: '700', color: c?.text },
  carteLigne: { fontSize: 14, lineHeight: 20, color: c?.textMuted, marginTop: 4 },
  caseLigne: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 22 },
  caseTxt: { flex: 1, fontSize: 14, color: c?.textSoft, lineHeight: 20, marginLeft: 12 },
  pied: { paddingHorizontal: 24, paddingTop: 8, paddingBottom: 20 },
  erreur: { fontSize: 13, color: c?.danger || '#EF4444', marginBottom: 10, textAlign: 'center' },
  bouton: { height: 54, backgroundColor: BRAND, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  boutonInactif: { opacity: 0.4 },
  boutonTxt: { color: '#fff', fontWeight: '800', fontSize: 17 },
  centre: { flexGrow: 1, justifyContent: 'center', alignItems: 'center', paddingHorizontal: 32, paddingBottom: 40 },
  icone: { width: 72, height: 72, borderRadius: 36, backgroundColor: c?.cardAlt, alignItems: 'center', justifyContent: 'center' },
  titreFait: { fontSize: 26, fontWeight: '800', color: c?.text, textAlign: 'center', marginTop: 18 },
  texteFait: { fontSize: 15, color: c?.textMuted, lineHeight: 22, marginTop: 10, textAlign: 'center' },
});
