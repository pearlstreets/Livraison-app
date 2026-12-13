/**
 * Fenêtre « Reprendre la partie », « Recommencer » ou « Retour » (niveau et score affichés).
 *
 *   <FenetreReprise proposition={proposition} onReprendre={reprendre} onRecommencer={recommencer} />
 *
 * `onRetour` (facultatif) : par défaut, retour à l'écran précédent.
 *
 * `proposition` : {niveau, score} (null : fenêtre fermée ; niveau null : score seul).
 * Voir utils/jeux/sauvegardePartie.js.
 * Se pose sur tout l'écran du jeu, même style que l'accueil et la fin de partie
 * (AccueilJeu, FinPartie) : gros bouton noir texte blanc, boutons blancs bordés.
 * Rien sous la barre système (marges mesurées).
 */
import React from 'react';
import {Pressable, StyleSheet, Text, View} from 'react-native';
import Animated, {FadeIn, ZoomIn} from 'react-native-reanimated';
import {Ionicons} from '@expo/vector-icons';
import {useNavigation} from '@react-navigation/native';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useLanguage} from '../../contexts/LanguageContext';
import {COULEURS_JEUX as C} from '../../utils/jeux/commun';
import {stylesFenetre} from './FinPartie';

export default function FenetreReprise({proposition, onReprendre, onRecommencer, onRetour}) {
  const {t} = useLanguage();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();
  // Retour : quitte le jeu (la partie reste proposée à la prochaine visite).
  const retour = () => {
    if (onRetour) onRetour();
    else if (navigation.canGoBack()) navigation.goBack();
  };
  if (!proposition) return null;
  const score = proposition.score ?? 0;
  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      style={[styles.voile, {paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16}]}>
      <Animated.View entering={ZoomIn.springify().damping(16).stiffness(190)} style={styles.carte}>
        <View style={styles.icone}>
          <Ionicons name="play" size={30} color={C.marque} />
        </View>
        <Text style={styles.titre}>{t('jeuxRepriseTitre')}</Text>
        <Text style={styles.texte}>
          {proposition.niveau != null
            ? t('jeuxRepriseTexteNiveau', {n: proposition.niveau, s: score})
            : t('jeuxRepriseTexte', {s: score})}
        </Text>
        <Pressable
          onPress={onReprendre}
          style={({pressed}) => [styles.principal, pressed && styles.appuye]}
          accessibilityRole="button"
          testID="reprise-reprendre">
          <Ionicons name="play" size={22} color={C.blanc} />
          <Text style={styles.principalTexte} numberOfLines={1}>
            {t('jeuxRepriseReprendre')}
          </Text>
        </Pressable>
        <Pressable
          onPress={onRecommencer}
          style={({pressed}) => [styles.secondaire, pressed && styles.appuye]}
          accessibilityRole="button"
          testID="reprise-recommencer">
          <Ionicons name="refresh" size={18} color={C.texte} />
          <Text style={styles.secondaireTexte} numberOfLines={1}>
            {t('jeuxRepriseRecommencer')}
          </Text>
        </Pressable>
        <Pressable
          onPress={retour}
          style={({pressed}) => [styles.secondaire, pressed && styles.appuye]}
          accessibilityRole="button"
          testID="reprise-retour">
          <Ionicons name="arrow-back" size={18} color={C.texte} />
          <Text style={styles.secondaireTexte} numberOfLines={1}>
            {t('jeuxRetour')}
          </Text>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ...stylesFenetre,
  voile: {...stylesFenetre.voile, zIndex: 50},
  icone: {width: 64, height: 64, borderRadius: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: C.marqueClair},
  titre: {color: C.texte, fontSize: 22, fontWeight: '900', marginTop: 14, textAlign: 'center'},
  texte: {color: C.texteDoux, fontSize: 15, fontWeight: '600', marginTop: 6, textAlign: 'center', lineHeight: 21},
  principal: {...stylesFenetre.principal, marginTop: 18},
});
