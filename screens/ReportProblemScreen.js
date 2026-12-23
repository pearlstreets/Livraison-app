import React, { useState } from 'react';
import { View, Text, StyleSheet, Pressable, TextInput, Alert, ActivityIndicator, ScrollView, KeyboardAvoidingView } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { useAuth } from '../contexts/AuthContext';
import { ticketService } from '../services/ticketService';
import BoutonRetour from '../components/BoutonRetour';
import useSuspendreRechargement from '../hooks/useSuspendreRechargement';

const BRAND = '#FF6A13';

const PROBLEMS = [
  { id: 'client_absent', icon: 'person-outline', labelKey: 'clientAbsent' },
  { id: 'adresse_incorrecte', icon: 'location-outline', labelKey: 'wrongAddress' },
  { id: 'commande_endommagee', icon: 'cube-outline', labelKey: 'damagedOrder' },
  { id: 'retard_restaurant', icon: 'time-outline', labelKey: 'restaurantDelay' },
  { id: 'probleme_paiement', icon: 'card-outline', labelKey: 'paymentIssue' },
  { id: 'accident', icon: 'warning-outline', labelKey: 'accident' },
  { id: 'autre', icon: 'chatbubble-outline', labelKey: 'otherProblem' },
];

export default function ReportProblemScreen({ navigation, route }) {
  const { t } = useLanguage();
  const { colors } = useTheme();
  const s = stylesPour(colors);
  const { markOrderReported } = useAuth();
  const insets = useSafeAreaInsets();
  const order = route.params?.order || {};
  // Identifiant NUMÉRIQUE de l'affectation (pas `order.id`, qui vaut « ORD-123 »
  // et que le serveur refuse).
  const assignmentNum = Number(order.assignmentId ?? order._assignmentId);
  const assignmentId = Number.isInteger(assignmentNum) && assignmentNum > 0 ? assignmentNum : undefined;
  const orderRef = [`${t('order')} ${order.id || ''}`.trim(), order.restaurant].filter(Boolean).join(' · ');
  const [selectedProblem, setSelectedProblem] = useState(null);
  const [comment, setComment] = useState('');
  const [submitting, setSubmitting] = useState(false);
  useSuspendreRechargement(!!selectedProblem || !!comment.trim());

  async function handleSubmit() {
    if (!selectedProblem) {
      Alert.alert(t('error'), t('selectProblem'));
      return;
    }
    setSubmitting(true);
    try {
      const res = await ticketService.createTicket({
        problem_type: selectedProblem,
        description: comment || undefined,
        assignment_id: assignmentId,
      });
      const ticketId = res?.data?.id;
      markOrderReported(order.id);
      // La réponse du support arrive dans le fil du ticket : on l'ouvre.
      Alert.alert(
        t('reportSent'),
        t('reportSentTicketMsg'),
        [{
          text: t('ok'),
          onPress: () => (ticketId
            ? navigation.replace('TicketChat', { ticketId })
            : navigation.goBack()),
        }]
      );
    } catch {
      Alert.alert(t('error'), t('genericError'));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    // Défilement + clavier : sur petit écran, le clavier cachait le bouton Envoyer
    // (le champ multiligne ne se ferme pas avec la touche Retour).
    <KeyboardAvoidingView style={[s.container, { paddingTop: insets.top }]} behavior="padding">
    <ScrollView keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 16 }}>
      {/* Header */}
      <View style={s.headerRow}>
        <BoutonRetour onPress={() => navigation.goBack()} />
        <Text style={s.headerTitle} numberOfLines={1}>{t('reportTitle')}</Text>
        <View style={{ width: 22 }} />
      </View>

      {/* Order ref */}
      <View style={s.orderRef}>
        <Ionicons name="receipt-outline" size={14} color={colors.dark ? colors.textMuted : '#888'} style={{ marginRight: 6 }} />
        <Text style={s.orderRefText} numberOfLines={2}>{orderRef}</Text>
      </View>

      <Text style={s.sectionTitle}>{t('problemType')}</Text>

      {/* Problem list */}
      {PROBLEMS.map(p => (
        <Pressable
          key={p.id}
          style={[s.problemRow, selectedProblem === p.id && s.problemRowActive]}
          onPress={() => setSelectedProblem(p.id)}
        >
          <Ionicons name={p.icon} size={16} color={selectedProblem === p.id ? BRAND : (colors.dark ? colors.textMuted : '#666')} />
          <Text style={[s.problemRowText, selectedProblem === p.id && { color: BRAND, fontWeight: '800' }]}>{t(p.labelKey)}</Text>
          {selectedProblem === p.id && <Ionicons name="checkmark-circle" size={18} color={BRAND} />}
        </Pressable>
      ))}

      {/* Comment */}
      <TextInput
        style={s.commentInput}
        placeholder={t('describeProblemPlaceholder')}
        placeholderTextColor={colors.dark ? colors.textFaint : '#aaa'}
        multiline
        numberOfLines={3}
        textAlignVertical="top"
        value={comment}
        onChangeText={setComment}
      />

      {/* Submit */}
      <Pressable
        style={[s.submitBtn, (!selectedProblem || submitting) && { opacity: 0.4 }]}
        onPress={handleSubmit}
        disabled={!selectedProblem || submitting}
      >
        {submitting
          ? <ActivityIndicator size="small" color="#fff" />
          : <>
              <Ionicons name="send" size={16} color="#fff" style={{ marginRight: 6 }} />
              <Text style={s.submitBtnTxt}>{t('sendReport')}</Text>
            </>
        }
      </Pressable>
    </ScrollView>
    </KeyboardAvoidingView>
  );
}

const makeStyles = (c) => StyleSheet.create({
  container: { flex: 1, backgroundColor: c.bg, paddingHorizontal: 16 },
  headerRow: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingTop: 8, paddingBottom: 8 },
  headerTitle: { fontSize: 16, fontWeight: '800', color: c.text, flex: 1, textAlign: 'center', marginHorizontal: 8 },

  orderRef: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderRadius: 10, padding: 8, marginBottom: 8 },
  orderRefText: { fontSize: 12, color: c.dark ? c.textMuted : '#666', fontWeight: '600', flexShrink: 1 },

  sectionTitle: { fontSize: 13, fontWeight: '800', color: c.text, marginBottom: 6 },

  problemRow: { flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderRadius: 10, paddingVertical: 10, paddingHorizontal: 12, marginBottom: 5, gap: 10, borderWidth: 1.5, borderColor: 'transparent' },
  problemRowActive: { borderColor: BRAND, backgroundColor: BRAND + '10' },
  problemRowText: { flex: 1, fontSize: 13, color: c.dark ? c.textSoft : '#333', fontWeight: '600' },

  // Case de saisie : fond blanc en clair, texte lisible en sombre.
  commentInput: { backgroundColor: c.dark ? c.input : '#fff', ...(c.dark ? { color: c.text } : null), borderRadius: 12, padding: 12, fontSize: 13, minHeight: 70, borderWidth: 1, borderColor: c.dark ? c.inputBorder : '#e0e0e0', marginBottom: 10 },

  submitBtn: { flexDirection: 'row', alignItems: 'center', justifyContent: 'center', backgroundColor: BRAND, borderRadius: 12, paddingVertical: 14 },
  submitBtnTxt: { color: '#fff', fontWeight: '800', fontSize: 14, flexShrink: 1 },
});

// Feuilles de style par thème (clair, sombre), créées une seule fois chacune.
const stylesParTheme = new Map();
function stylesPour(c) {
  if (!stylesParTheme.has(c)) stylesParTheme.set(c, makeStyles(c));
  return stylesParTheme.get(c);
}
