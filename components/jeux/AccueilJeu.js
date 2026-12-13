/**
 * Fenêtre d'accueil commune aux mini-jeux du livreur (avant de jouer), de la
 * même famille que la fenêtre de fin (FinPartie), comme dans AppUser :
 *
 *   <AccueilJeu
 *     jeu="sommet"                          // image du menu (assets/images/jeux/<jeu>.webp)
 *     titre={t('jeuSommet.titre')}
 *     consigne={t('jeuxConsigneSommet')}    // UNE phrase courte
 *     geste="gesture-swipe-horizontal"      // pictogramme du geste (MaterialCommunityIcons)
 *     meilleurScore={meilleur}              // « Record : 20 », masqué à 0
 *     bandeau={bandeau}                     // useBandeauClassement : rang, record, devant
 *     onClassement={ouvrirClassement}
 *     onJouer={jouer} jouerDesactive={!taille.h} texteJouer={...}
 *     onMenu={quitter}                      // retour au menu des jeux
 *     son={false}                           // facultatif : sans l'icône son
 *   >{contenu facultatif au-dessus du bouton Jouer}</AccueilJeu>
 *
 * En haut : illustration et titre, l'icône son discrète dans le coin de la
 * carte. Puis la consigne avec le geste, le record en une ligne, la ligne du
 * classement (comme FinPartie), le gros bouton noir « Jouer » et le bouton
 * blanc pleine largeur « Menu des jeux ». Rien sous la barre système.
 * Ne monte qu'à l'accueil : aucun coût pendant la partie.
 */
import React, {memo} from 'react';
import {Image, Pressable, StyleSheet, Text, View} from 'react-native';
import Animated, {FadeIn, ZoomIn} from 'react-native-reanimated';
import {Ionicons, MaterialCommunityIcons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useLanguage} from '../../contexts/LanguageContext';
import {COULEURS_JEUX as C, JEUX, entierJeu} from '../../utils/jeux/commun';
import {formaterNombre} from './BandeauClassement';
import {LigneClassement, stylesFenetre} from './FinPartie';
import {ReglagesSon} from './SonJeux';

// Illustrations du menu, plus le basket retiré de la liste (même fichier).
const IMAGES = {
  ...Object.fromEntries(JEUX.map(j => [j.jeu, {image: j.image, couleur: j.couleur, icone: j.icone}])),
  basket: {image: require('../../assets/images/jeux/basket.webp'), couleur: '#E67E22', icone: 'basketball'},
};

function AccueilJeu({
  jeu,
  titre,
  consigne,
  geste,
  meilleurScore = 0,
  bandeau,
  onClassement,
  onJouer,
  jouerDesactive = false,
  texteJouer,
  onMenu,
  son = true,
  children,
}) {
  const {t} = useLanguage();
  const insets = useSafeAreaInsets();
  const illustration = IMAGES[jeu];
  const record = entierJeu(meilleurScore);

  return (
    <Animated.View
      entering={FadeIn.duration(160)}
      style={[styles.voile, {paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16}]}>
      <Animated.View entering={ZoomIn.springify().damping(16).stiffness(190)} style={styles.carte} testID="accueil-jeu">
        {son ? (
          <View style={styles.coinSon}>
            <ReglagesSon style={styles.son} />
          </View>
        ) : null}

        <View style={[styles.illustration, {backgroundColor: illustration?.couleur || C.marqueClair}]}>
          {/* Icône toujours dessinée dessous : jamais de carré vide, même si l'image tarde. */}
          <Ionicons
            name={illustration?.icone || 'game-controller'}
            size={46}
            color={illustration ? C.blanc : C.marque}
          />
          {illustration ? (
            <Image source={illustration.image} style={styles.image} resizeMode="cover" testID="accueil-image" />
          ) : null}
        </View>

        <Text style={styles.titre} numberOfLines={2}>
          {titre}
        </Text>

        {consigne ? (
          <View style={styles.consigne}>
            {geste ? (
              <View style={styles.geste}>
                <MaterialCommunityIcons name={geste} size={24} color={C.marque} />
              </View>
            ) : null}
            <Text style={styles.consigneTexte} numberOfLines={3} testID="accueil-consigne">
              {consigne}
            </Text>
          </View>
        ) : null}

        {record > 0 ? (
          <View style={styles.record} testID="accueil-record">
            <Ionicons name="trophy" size={14} color={C.or} />
            <Text style={styles.recordTexte}>{t('jeuxRecord', {n: formaterNombre(record)})}</Text>
          </View>
        ) : null}

        <LigneClassement bandeau={bandeau} onClassement={onClassement} testID="accueil-classement" />

        {children}

        <Pressable
          onPress={onJouer}
          disabled={jouerDesactive}
          style={({pressed}) => [styles.principal, jouerDesactive && styles.desactive, pressed && styles.appuye]}
          accessibilityRole="button"
          accessibilityState={{disabled: !!jouerDesactive}}
          testID="accueil-jouer">
          <Ionicons name="play" size={22} color={C.blanc} />
          <Text style={styles.principalTexte} numberOfLines={1}>
            {texteJouer || t('jeuJouer')}
          </Text>
        </Pressable>

        <Pressable
          onPress={onMenu}
          style={({pressed}) => [styles.secondaire, pressed && styles.appuye]}
          accessibilityRole="button"
          testID="accueil-menu">
          <Ionicons name="grid-outline" size={18} color={C.texte} />
          <Text style={styles.secondaireTexte} numberOfLines={1}>
            {t('jeuxFinMenu')}
          </Text>
        </Pressable>
      </Animated.View>
    </Animated.View>
  );
}

export default memo(AccueilJeu);

const styles = StyleSheet.create({
  ...stylesFenetre,
  coinSon: {position: 'absolute', top: 14, right: 14, zIndex: 2},
  son: {
    alignSelf: 'auto',
    marginTop: 0,
    marginRight: 0,
    marginBottom: 0,
    width: 34,
    height: 34,
    borderRadius: 17,
    borderColor: C.bordure,
  },
  illustration: {
    width: 96,
    height: 96,
    borderRadius: 26,
    overflow: 'hidden',
    alignItems: 'center',
    justifyContent: 'center',
  },
  image: {...StyleSheet.absoluteFillObject, width: '100%', height: '100%'},
  titre: {color: C.texte, fontSize: 24, fontWeight: '900', textAlign: 'center', marginTop: 14},
  consigne: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 12,
    marginTop: 14,
    paddingVertical: 12,
    paddingHorizontal: 14,
    borderRadius: 18,
    backgroundColor: C.marqueClair,
  },
  geste: {width: 40, height: 40, borderRadius: 20, alignItems: 'center', justifyContent: 'center', backgroundColor: C.blanc},
  consigneTexte: {flex: 1, color: C.texte, fontSize: 15, lineHeight: 20, fontWeight: '700'},
  record: {flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 12},
  recordTexte: {color: C.texteDoux, fontSize: 14, fontWeight: '700'},
  desactive: {opacity: 0.5},
});
