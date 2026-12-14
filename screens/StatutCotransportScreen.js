import React, { useMemo, useState } from 'react';
import { ScrollView, View, Text, Pressable, ActivityIndicator, StyleSheet } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { motifCotransport, statutModifiable } from '../services/cotransport';
import { dirIcon } from '../lib/rtl';

const BRAND = '#FF6A13';

// Livreur particulier qui ne peut plus livrer en l'état (cotransport_motif) :
// pays non ouvert, véhicule autre que la voiture, attestation d'assurance
// manquante (GB, IE), plafond annuel des participations atteint. Affiché à la place de l'accueil ; la barre d'onglets
// reste là (Profil, déconnexion, suppression du compte).
export default function StatutCotransportScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const { colors } = useTheme();
  const s = useMemo(() => styles(colors), [colors]);
  const { t } = useLanguage();
  const { user, refreshProfile } = useAuth() || {};
  const motif = motifCotransport(user);
  const [relecture, setRelecture] = useState(false);

  // Écran du Profil ouvert par-dessus le menu (retour possible vers le menu).
  const ouvrirProfil = (screen, params) => {
    try { navigation?.navigate?.('Profil', { screen, params, initial: false }); } catch { /* navigation indisponible */ }
  };
  const relire = async () => {
    setRelecture(true);
    try { await refreshProfile?.(); } finally { setRelecture(false); }
  };

  const assurance = motif === 'assurance';
  // Pays, véhicule ou plafond : passage en auto-entrepreneur proposé d'abord
  // (serveur récent seulement), le support devient secondaire.
  const passageAE = ['pays', 'vehicule', 'plafond'].includes(motif) && statutModifiable(user);
  const attestationEnvoyee = assurance && typeof user?.rc_pro_url === 'string' && user.rc_pro_url.trim().length > 0;
  // Motif inconnu (ajouté plus tard côté serveur) : texte générique, jamais
  // celui d'un autre motif.
  const titres = {
    assurance: 'cotransportInsuranceTitle',
    pays: 'cotransportStatusTitle',
    plafond: 'cotransportCapTitle',
  };
  const textes = {
    assurance: attestationEnvoyee ? 'cotransportInsuranceSent' : 'cotransportInsuranceText',
    pays: 'cotransportCountryText',
    plafond: 'cotransportCapText',
  };
  const titre = t(titres[motif] || 'cotransportBlockedTitle');
  const texte = t(textes[motif] || 'cotransportBlockedText');

  // Véhicule : une question et deux grandes cartes à toucher (14/12/2026).
  if (motif === 'vehicule') {
    const carte = (icone, titreCle, ligneCle, onPress) => (
      <Pressable
        style={({ pressed }) => [s.carte, pressed && s.cartePressee]}
        accessibilityRole="button"
        accessibilityLabel={`${t(titreCle)}. ${t(ligneCle)}`}
        onPress={onPress}
      >
        <View style={s.carteIcone}>
          <Ionicons name={icone} size={28} color={BRAND} />
        </View>
        <View style={s.carteTextes}>
          <Text style={s.carteTitre}>{t(titreCle)}</Text>
          <Text style={s.carteLigne}>{t(ligneCle)}</Text>
        </View>
        <Ionicons name={dirIcon('chevron-forward')} size={20} color={colors.chevron} />
      </Pressable>
    );
    return (
      <ScrollView style={s.ecran} contentContainerStyle={[s.contenu, { paddingTop: insets.top + 24 }]}>
        <Text style={s.question}>{t('cotransportHowDeliver')}</Text>
        {carte('car-outline', 'cotransportByCar', 'cotransportByCarSub', () => ouvrirProfil('Vehicle'))}
        {passageAE && carte('bicycle-outline', 'cotransportOtherVehicles', 'cotransportOtherVehiclesSub', () => ouvrirProfil('MonStatut'))}
        <Pressable style={s.lienAide} accessibilityRole="link" hitSlop={8} onPress={() => ouvrirProfil('ContactSupport')}>
          <Text style={s.lienAideTxt}>{t('cotransportHelpLink')}</Text>
        </Pressable>
      </ScrollView>
    );
  }

  return (
    <ScrollView style={s.ecran} contentContainerStyle={[s.contenu, { paddingTop: insets.top + 24 }]}>
      <View style={s.icone}>
        <Ionicons name={assurance ? 'shield-checkmark-outline' : 'information-circle-outline'} size={36} color={BRAND} />
      </View>
      <Text style={s.titre}>{titre}</Text>
      <Text style={s.texte}>{texte}</Text>

      {assurance && !attestationEnvoyee && (
        <Pressable
          style={s.bouton}
          accessibilityRole="button"
          onPress={() => ouvrirProfil('DocumentDetail', {
            doc: {
              field: 'rc_pro_url',
              label: t('docInsuranceHireReward'),
              status: t('missing'),
              icon: 'alert-circle-outline',
              color: '#e74c3c',
              provided: false,
            },
          })}
        >
          <Text style={s.boutonTxt}>{t('cotransportInsuranceSend')}</Text>
        </Pressable>
      )}
      {passageAE && (
        <Pressable style={s.bouton} accessibilityRole="button" onPress={() => ouvrirProfil('MonStatut')}>
          <Text style={s.boutonTxt}>{t('monStatutSubmit')}</Text>
        </Pressable>
      )}
      {assurance ? (
        <Pressable style={s.boutonSecondaire} accessibilityRole="button" onPress={relire} disabled={relecture}>
          {relecture ? <ActivityIndicator color={BRAND} /> : <Text style={s.boutonSecondaireTxt}>{t('cotransportRefresh')}</Text>}
        </Pressable>
      ) : (
        <Pressable style={passageAE ? s.boutonSecondaire : s.bouton} accessibilityRole="button" onPress={() => ouvrirProfil('ContactSupport')}>
          <Text style={passageAE ? s.boutonSecondaireTxt : s.boutonTxt}>{t('cotransportContactSupport')}</Text>
        </Pressable>
      )}
    </ScrollView>
  );
}

const styles = (c) => StyleSheet.create({
  ecran: { flex: 1, backgroundColor: c.bg },
  // Bloc centré verticalement entre le haut et la barre d'onglets.
  contenu: { flexGrow: 1, justifyContent: 'center', paddingHorizontal: 24, paddingBottom: 40 },
  icone: { width: 72, height: 72, borderRadius: 36, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center', alignSelf: 'center' },
  titre: { fontSize: 26, fontWeight: '800', color: c.text, textAlign: 'center', marginTop: 18 },
  texte: { fontSize: 15, color: c.textSoft, lineHeight: 22, marginTop: 10, textAlign: 'center' },
  bouton: { height: 54, backgroundColor: BRAND, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  boutonTxt: { color: '#fff', fontWeight: '800', fontSize: 17 },
  boutonSecondaire: { height: 54, borderRadius: 14, borderWidth: 1, borderColor: BRAND, alignItems: 'center', justifyContent: 'center', marginTop: 12 },
  boutonSecondaireTxt: { color: BRAND, fontWeight: '800', fontSize: 17 },
  question: { fontSize: 28, fontWeight: '800', color: c.text, textAlign: 'center', marginBottom: 28 },
  carte: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderRadius: 18,
    borderWidth: 1, borderColor: c.borderStrong, paddingVertical: 18, paddingHorizontal: 16, marginBottom: 14,
  },
  cartePressee: { opacity: 0.7 },
  carteIcone: { width: 56, height: 56, borderRadius: 28, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' },
  carteTextes: { flex: 1, marginHorizontal: 14 },
  carteTitre: { fontSize: 18, fontWeight: '700', color: c.text },
  carteLigne: { fontSize: 14, lineHeight: 20, color: c.textMuted, marginTop: 4 },
  lienAide: { alignSelf: 'center', marginTop: 18, paddingVertical: 6 },
  lienAideTxt: { fontSize: 14, color: c.textMuted, textDecorationLine: 'underline', textAlign: 'center' },
});
