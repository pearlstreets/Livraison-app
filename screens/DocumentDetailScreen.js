import React, { useMemo, useState } from 'react';
import { View, Text, TextInput, StyleSheet, ScrollView, Pressable, Alert, ActivityIndicator } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import StatusBarShield from '../components/StatusBarShield';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { uploadService } from '../services/uploadService';
import useSecureScreen from '../hooks/useSecureScreen';
import BoutonRetour from '../components/BoutonRetour';
import { sansRechargement } from '../utils/repliEcran';
import { lireDateFinValidite } from '../utils/validation';
import { formaterDate } from '../utils/stripeCompte';

const BRAND = '#FF6A13';

// Pièces avec une date de fin de validité envoyée au dépôt.
const FINS_VALIDITE = {
  rc_pro_url: { champ: 'rc_pro_expiry_date', passee: 'docFinRcProPassee' },
  driver_license_url: { champ: 'driver_license_expiry_date', passee: 'docFinPermisPassee' },
};

// AAAA-MM-JJ -> JJ/MM/AAAA (vide si absente ou illisible).
function dateDepuisIso(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ''));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : '';
}

export default function DocumentDetailScreen({ navigation, route }) {
  const { t } = useLanguage();
  const { updateDocument, user } = useAuth();
  const insets = useSafeAreaInsets();
  const { dark, colors } = useTheme();
  const s = useMemo(() => makeStyles(dark, colors), [dark, colors]);
  // Pièce du livreur affichée et envoyée depuis cet écran.
  useSecureScreen('DocumentDetail');
  // Ouvert sans paramètre (lien, retour d'état) : écran vide plutôt qu'un plantage.
  const doc = route?.params?.doc || {};
  const [uploading, setUploading] = useState(false);
  const [provided, setProvided] = useState(!!doc.provided);
  const isWarning = doc.statusKey === 'toRenew';
  const isAccepted = doc.statusKey === 'validated' || doc.statusKey === 'validatedM' || doc.statusKey === 'inOrder';
  // Fin de validité (assurance, permis) : date déjà enregistrée proposée.
  const finValidite = FINS_VALIDITE[doc.field] || null;
  const finEnregistree = finValidite ? dateDepuisIso(user?.[finValidite.champ]) : '';
  const [fin, setFin] = useState(finEnregistree);

  const statusColor = provided ? BRAND : doc.color;
  const statusText = provided ? t('provided') : doc.status;
  const statusIcon = provided ? 'checkmark-circle' : doc.icon;

  // Même sélection qu'à l'inscription : photo (galerie) ou fichier (PDF ou image).
  async function pick(source) {
    if (source === 'file') {
      const result = await sansRechargement(() => DocumentPicker.getDocumentAsync({ type: ['image/*', 'application/pdf'], copyToCacheDirectory: true }));
      if (result.canceled || !result.assets?.length) return null;
      const asset = result.assets[0];
      return { uri: asset.uri, size: asset.size ?? null, type: asset.mimeType ?? 'application/octet-stream' };
    }
    const result = await sansRechargement(() => ImagePicker.launchImageLibraryAsync({ mediaTypes: ['images'], quality: 0.7 }));
    if (result.canceled || !result.assets?.length) return null;
    const asset = result.assets[0];
    return { uri: asset.uri, size: asset.fileSize ?? null, type: asset.mimeType ?? 'image/jpeg' };
  }

  async function replaceWith(source) {
    // Sélecteur en échec (permission, module natif) : message au lieu d'une erreur avalée.
    let file = null;
    try {
      file = await pick(source);
    } catch (e) {
      Alert.alert(t('error'), t('docUploadError'));
      return;
    }
    if (!file || !doc.field) return;
    setUploading(true);
    try {
      const url = await uploadService.uploadDriverDoc({
        fileUri: file.uri,
        slot: doc.field.replace(/_url$/, ''),
        size: file.size,
        contentType: file.type,
      });
      // Date inchangée : non renvoyée (la date déjà enregistrée reste).
      const extra = finValidite && fin.trim() !== finEnregistree
        ? { [finValidite.champ]: lireDateFinValidite(fin).iso }
        : undefined;
      const res = await updateDocument(doc.field, url, extra);
      setProvided(true);
      // Pièce à revérifier : message du serveur (compte remis en vérification).
      const texte = res?.revalidation_requise && res.message ? res.message : t('docUpdated');
      Alert.alert(doc.label, texte, [{ text: t('ok'), onPress: () => navigation.goBack() }]);
    } catch (e) {
      // Fin de validité refusée (date passée) : message traduit.
      if (finValidite && e?.serverData?.errors?.[finValidite.champ]) {
        Alert.alert(t('error'), t(finValidite.passee));
        return;
      }
      // Refus du serveur (compte en attente de validation...) : son message.
      Alert.alert(t('error'), e?.serverMessage || t('docUploadError'));
    } finally {
      setUploading(false);
    }
  }

  function onUpdatePress() {
    if (finValidite && fin.trim() !== finEnregistree) {
      const lue = lireDateFinValidite(fin);
      if (lue.erreur) { Alert.alert(t('error'), t(lue.erreur === 'passee' ? finValidite.passee : 'docFinInvalide')); return; }
    }
    Alert.alert(t('updateDocument'), doc.label, [
      { text: t('docPickPhoto'), onPress: () => replaceWith('photo') },
      { text: t('docPickFile'), onPress: () => replaceWith('file') },
      { text: t('cancel'), style: 'cancel' },
    ]);
  }

  return (
    <>
    <ScrollView style={s.container} contentContainerStyle={{ paddingBottom: 40 }}>
      <View style={[s.headerRow, { paddingTop: insets.top + 8 }]}>
        <BoutonRetour onPress={() => navigation.goBack()} />
        <Text style={s.headerTitle} numberOfLines={1}>{doc.label}</Text>
        <View style={{ width: 24 }} />
      </View>

      <View style={s.statusCard}>
        <Ionicons name={statusIcon} size={40} color={statusColor} />
        <Text style={[s.statusText, { color: statusColor }]}>{statusText}</Text>
      </View>

      {/* On n'affiche que ce qui est réel : le type (libellé traduit du document)
          et le statut. Les numéros/dates OCR ne sont pas fournis par le backend
          → pas de fausses métadonnées inventées. */}
      <View style={s.detailCard}>
        <View style={s.detailRow}>
          <Text style={s.detailLabel}>{t('type')}</Text>
          <Text style={s.detailValue}>{doc.label}</Text>
        </View>
        <View style={[s.detailRow, { borderBottomWidth: 0 }]}>
          <Text style={s.detailLabel}>{t('status')}</Text>
          <Text style={[s.detailValue, { color: statusColor }]}>{statusText}</Text>
        </View>
      </View>

      {!!finValidite && (
        <View style={s.detailCard}>
          <View style={[s.detailRow, { borderBottomWidth: 0, alignItems: 'center' }]}>
            <Text style={s.detailLabel}>{t('docFinValidite', { doc: doc.label })}</Text>
            <TextInput
              style={s.detailValue}
              value={fin}
              onChangeText={(v) => setFin(formaterDate(v))}
              placeholder={t('birthDatePlaceholder')}
              placeholderTextColor={dark ? colors.textFaint : '#aaa'}
              keyboardType="number-pad"
              maxLength={10}
              editable={!isAccepted && !uploading}
            />
          </View>
        </View>
      )}

      {isWarning && (
        <View style={s.warningCard}>
          <Ionicons name="warning" size={22} color="#f5a623" style={{ marginRight: 10 }} />
          <Text style={s.warningText}>{t('renewWarning')}</Text>
        </View>
      )}

      <Pressable
        style={[s.updateBtn, (isAccepted || uploading) && { opacity: 0.4 }]}
        disabled={isAccepted || uploading || !doc.field}
        onPress={onUpdatePress}
      >
        {uploading ? (
          <ActivityIndicator color="#fff" style={{ marginRight: 8 }} />
        ) : (
          <Ionicons name="cloud-upload-outline" size={18} color="#fff" style={{ marginRight: 8 }} />
        )}
        <Text style={s.updateTxt}>{uploading ? t('sending') : t('updateDocument')}</Text>
      </Pressable>
    </ScrollView>
    <StatusBarShield />
    </>
  );
}

// Styles selon le mode : en clair, valeurs d'origine à l'identique.
const makeStyles = (dark, c) => {
  const k = (clair, sombre) => (dark ? sombre : clair);
  return StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, paddingTop: 16, paddingBottom: 12 },
  headerTitle: { fontSize: 18, fontWeight: '800', color: k('#111', c.text), flex: 1, textAlign: 'center', marginHorizontal: 8 },
  statusCard: { alignItems: 'center', backgroundColor: k('#fff', c.card), borderRadius: 20, marginHorizontal: 16, padding: 24, marginBottom: 12 },
  statusText: { fontSize: 18, fontWeight: '800', marginTop: 10 },
  detailCard: { backgroundColor: k('#fff', c.card), borderRadius: 16, marginHorizontal: 16, padding: 16, marginBottom: 12 },
  detailRow: { flexDirection: 'row', justifyContent: 'space-between', paddingVertical: 12, borderBottomWidth: 1, borderBottomColor: k('#f0f0f0', c.border) },
  detailLabel: { fontSize: 14, color: k('#888', c.textFaint), flexShrink: 1 },
  detailValue: { fontSize: 14, fontWeight: '700', color: k('#111', c.text), marginLeft: 12, flexShrink: 1, textAlign: 'right' },
  warningCard: { flexDirection: 'row', alignItems: 'center', backgroundColor: k('#fef9e7', '#3a2e14'), borderRadius: 14, marginHorizontal: 16, padding: 16, marginBottom: 12 },
  warningText: { flex: 1, fontSize: 14, color: k('#856404', '#f5c46b'), lineHeight: 20 },
  updateBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: BRAND, borderRadius: 14, paddingVertical: 16, marginHorizontal: 16, marginTop: 8 },
  updateTxt: { color: '#fff', fontWeight: '800', fontSize: 16, flexShrink: 1 },
  });
};
