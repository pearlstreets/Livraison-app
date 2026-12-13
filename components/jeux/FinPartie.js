/**
 * Fenêtre de fin commune aux mini-jeux du livreur (même fenêtre qu'AppUser) :
 * partie perdue ou niveau réussi.
 *
 *   <FinPartie
 *     titre={t('jeuNiveauReussi', {n: 3})}  // facultatif, « Partie terminée » par défaut
 *     cause={t('jeuPlusDeVies')}            // une seule ligne de contexte, facultative
 *     score={820} etoiles={2}               // etoiles : 0 à 3, null = sans étoiles
 *     record={false} meilleurScore={1200}   // « Nouveau record ! » ou « Record : 1 200 »
 *     bandeau={bandeau}                     // useBandeauClassement : rang, record, devant
 *     onClassement={ouvrirClassement}
 *     onRejouer={jouer}                     // texteRejouer facultatif
 *     onNiveauSuivant={suivant}             // facultatif : devient le bouton principal
 *     autreAction={{texte, onPress}}        // facultatif, lien discret (ex. « Nouvelle partie »)
 *     onMenu={quitter}                      // retour au menu des jeux (quitterVersMenuJeux)
 *   />
 *
 * Ne monte qu'à la fin d'une partie : aucun coût pendant le jeu. Animations
 * Reanimated sur le fil d'interface (compteur du score, étoiles une à une,
 * badge du record), tout affiché en 0,8 s environ. Petit « tic » à chaque
 * étoile pleine et fanfare au badge du record (bruitages synthétisés du moteur
 * des jeux, aucun son si « Bruitages » est coupé ou sans <SonJeux /> monté).
 * Rien ne passe sous la barre système (marges mesurées).
 * Boutons : principal noir texte blanc, secondaires blancs bordés.
 * Logique pure (ligne du classement, durée du compteur) : utils/jeux/finPartie.js.
 */
import React, {memo, useEffect} from 'react';
import {Pressable, StyleSheet, Text, TextInput, View} from 'react-native';
import Animated, {
  Easing,
  FadeIn,
  ZoomIn,
  useAnimatedProps,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useLanguage} from '../../contexts/LanguageContext';
import {COULEURS_JEUX as C, entierJeu, useCompteJeu} from '../../utils/jeux/commun';
import {
  DEBUT_COMPTEUR,
  bruitsFin,
  delaiBadgeRecord,
  delaiEtoile,
  dureeCompteur,
  etoilesFin,
  ligneClassement,
  texteLigneClassement,
} from '../../utils/jeux/finPartie';
import {reglagesSon} from '../../utils/jeux/sonJeux';
import {formaterNombre} from './BandeauClassement';
import {bruit} from './SonJeux';

export const NOIR = '#111111';
const OR_FONCE = '#D99A00';

/** Bruitage synchronisé avec une animation : rend la fonction d'annulation. */
function bruitDans(nom, delai) {
  const id = setTimeout(() => {
    try {
      if (reglagesSon()?.bruitages) bruit(nom);
    } catch (e) {
      // Sans son.
    }
  }, delai);
  return () => clearTimeout(id);
}

const TexteAnime = Animated.createAnimatedComponent(TextInput);

/** 1840 devient « 1 840 », sur le fil d'interface (même rendu que formaterNombre). */
function grouperChiffres(n) {
  'worklet';
  const s = String(Math.max(0, Math.floor(n)));
  let r = '';
  for (let i = 0; i < s.length; i += 1) {
    if (i > 0 && (s.length - i) % 3 === 0) r += ' ';
    r += s[i];
  }
  return r;
}

const Etoile = memo(function Etoile({k, pleine}) {
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = withDelay(delaiEtoile(k), withSpring(1, {damping: 10, stiffness: 340}));
  }, [k, v]);
  const style = useAnimatedStyle(() => ({
    opacity: v.value > 0.05 ? 1 : 0,
    transform: [{scale: 0.3 + v.value * 0.7}, {rotate: `${(1 - v.value) * -40}deg`}],
  }));
  return (
    <Animated.View style={[k === 1 && styles.etoileMilieu, style]}>
      <Ionicons name="star" size={k === 1 ? 46 : 36} color={pleine ? C.or : C.bordure} />
    </Animated.View>
  );
});

function Compteur({score}) {
  const s = entierJeu(score);
  const v = useSharedValue(0);
  useEffect(() => {
    v.value = 0;
    v.value = withDelay(DEBUT_COMPTEUR, withTiming(s, {duration: dureeCompteur(s), easing: Easing.out(Easing.cubic)}));
  }, [s, v]);
  const props = useAnimatedProps(() => ({text: grouperChiffres(v.value)}));
  return (
    <TexteAnime
      testID="fin-score"
      editable={false}
      pointerEvents="none"
      underlineColorAndroid="transparent"
      defaultValue="0"
      animatedProps={props}
      accessibilityLabel={formaterNombre(s)}
      style={styles.score}
    />
  );
}

function BadgeRecord({texte, score}) {
  const v = useSharedValue(0);
  useEffect(() => {
    // Juste après le compteur.
    v.value = withDelay(
      delaiBadgeRecord(score),
      withSequence(withSpring(1.18, {damping: 7, stiffness: 420}), withSpring(1, {damping: 12, stiffness: 320})),
    );
  }, [v, score]);
  const style = useAnimatedStyle(() => ({
    opacity: v.value > 0.05 ? 1 : 0,
    transform: [{scale: v.value}, {rotate: `${(1 - Math.min(1, v.value)) * 12}deg`}],
  }));
  return (
    <Animated.View style={[styles.badge, style]} testID="fin-nouveau-record">
      <Ionicons name="sparkles" size={14} color={C.blanc} />
      <Text style={styles.badgeTexte}>{texte}</Text>
      <Ionicons name="trophy" size={16} color={C.blanc} />
    </Animated.View>
  );
}

/**
 * Ligne compacte du classement (rang, points pour monter, voir le classement),
 * commune à la fin de partie et à l'accueil du jeu.
 */
export const LigneClassement = memo(function LigneClassement({bandeau, onClassement, testID}) {
  const {t} = useLanguage();
  const {connecte} = useCompteJeu();
  const ligne = ligneClassement(bandeau, connecte);
  const invite = ligne.type === 'connecter';
  // Sans compte, l'app livreur montre l'écran de connexion : rien à ouvrir ici.
  const surPress = invite ? null : onClassement;
  return (
    <Pressable
      onPress={surPress}
      disabled={!surPress}
      style={({pressed}) => [styles.classement, pressed && styles.appuye]}
      accessibilityRole="button"
      testID={testID}>
      <View style={styles.coupe}>
        <Ionicons name={invite ? 'person' : 'trophy'} size={18} color={C.marque} />
      </View>
      <Text style={styles.classementTexte} numberOfLines={2}>
        {texteLigneClassement(ligne, t)}
      </Text>
      {surPress ? <Ionicons name="chevron-forward" size={18} color={C.texte} /> : null}
    </Pressable>
  );
});

function FinPartie({
  titre,
  cause,
  score = 0,
  etoiles = null,
  record = false,
  meilleurScore = 0,
  bandeau,
  onClassement,
  onRejouer,
  texteRejouer,
  onNiveauSuivant,
  autreAction,
  onMenu,
}) {
  const {t} = useLanguage();
  const insets = useSafeAreaInsets();
  const n = etoilesFin(etoiles);

  // Bruitages de fin (tics des étoiles pleines, fanfare du record), annulés si la fenêtre se ferme.
  useEffect(() => {
    let sons = [];
    try {
      sons = bruitsFin({score, etoiles, record, sonActif: reglagesSon()?.bruitages});
    } catch (e) {
      // Sans son.
    }
    const annuler = sons.map(s => bruitDans(s.nom, s.delai));
    return () => annuler.forEach(f => f());
  }, [score, etoiles, record]);

  const principal = onNiveauSuivant
    ? {texte: t('jeuNiveauSuivant'), icone: 'arrow-forward', onPress: onNiveauSuivant}
    : {texte: texteRejouer || t('jeuxFinRejouer'), icone: 'refresh', onPress: onRejouer};
  const second = onNiveauSuivant && onRejouer ? {texte: texteRejouer || t('jeuxFinRejouer'), onPress: onRejouer} : null;

  return (
    <Animated.View
      entering={FadeIn.duration(180)}
      style={[styles.voile, {paddingTop: insets.top + 16, paddingBottom: insets.bottom + 16}]}>
      <Animated.View entering={ZoomIn.springify().damping(15).stiffness(180)} style={styles.carte}>
        <Text style={styles.titre} numberOfLines={2}>
          {titre || t('jeuxFinTitre')}
        </Text>
        {cause ? (
          <Text style={styles.cause} numberOfLines={2}>
            {cause}
          </Text>
        ) : null}

        {n != null && (
          <View style={styles.etoiles} accessible accessibilityLabel={t('jeuRecompEtoiles', {n})}>
            {[0, 1, 2].map(k => (
              <Etoile key={k} k={k} pleine={k < n} />
            ))}
          </View>
        )}

        <Compteur score={score} />
        <Text style={styles.unite}>{t('jeuxFinPoints')}</Text>

        <View style={styles.zoneRecord}>
          {record ? (
            <BadgeRecord texte={t('jeuxBandeauNouveauRecord')} score={score} />
          ) : (
            entierJeu(meilleurScore) > 0 && (
              <Text style={styles.record} testID="fin-record">
                {t('jeuxRecord', {n: formaterNombre(meilleurScore)})}
              </Text>
            )
          )}
        </View>

        <LigneClassement bandeau={bandeau} onClassement={onClassement} testID="fin-classement" />

        <Pressable
          onPress={principal.onPress}
          style={({pressed}) => [styles.principal, pressed && styles.appuye]}
          accessibilityRole="button"
          testID="fin-principal">
          <Ionicons name={principal.icone} size={22} color={C.blanc} />
          <Text style={styles.principalTexte} numberOfLines={1}>
            {principal.texte}
          </Text>
        </Pressable>
        {second && (
          <Pressable
            onPress={second.onPress}
            style={({pressed}) => [styles.secondaire, pressed && styles.appuye]}
            accessibilityRole="button"
            testID="fin-rejouer">
            <Text style={styles.secondaireTexte} numberOfLines={1}>
              {second.texte}
            </Text>
          </Pressable>
        )}

        {/* Quitter aussi facilement que rejouer : un vrai bouton, pas un lien discret. */}
        <Pressable
          onPress={onMenu}
          style={({pressed}) => [styles.secondaire, styles.quitter, pressed && styles.appuye]}
          accessibilityRole="button"
          testID="fin-menu">
          <Ionicons name="grid-outline" size={18} color={C.texte} />
          <Text style={styles.secondaireTexte} numberOfLines={1}>
            {t('jeuxFinMenu')}
          </Text>
        </Pressable>

        {autreAction ? (
          <View style={styles.liens}>
            <Pressable onPress={autreAction.onPress} hitSlop={10} accessibilityRole="button" style={styles.lien}>
              <Text style={styles.lienTexte}>{autreAction.texte}</Text>
            </Pressable>
          </View>
        ) : null}
      </Animated.View>
    </Animated.View>
  );
}

export default memo(FinPartie);

/** Styles partagés avec AccueilJeu et FenetreReprise (même famille de fenêtres). */
export const stylesFenetre = StyleSheet.create({
  voile: {
    ...StyleSheet.absoluteFillObject,
    backgroundColor: C.voile,
    alignItems: 'center',
    justifyContent: 'center',
    paddingHorizontal: 20,
    zIndex: 40,
  },
  carte: {
    width: '100%',
    maxWidth: 380,
    backgroundColor: C.fond,
    borderRadius: 28,
    paddingHorizontal: 22,
    paddingTop: 26,
    paddingBottom: 16,
    alignItems: 'center',
    shadowColor: '#30334F',
    shadowOpacity: 0.25,
    shadowRadius: 20,
    shadowOffset: {width: 0, height: 8},
    elevation: 10,
  },
  principal: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 10,
    height: 58,
    marginTop: 16,
    borderRadius: 29,
    backgroundColor: NOIR,
  },
  principalTexte: {color: C.blanc, fontSize: 19, fontWeight: '900'},
  secondaire: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    gap: 8,
    alignItems: 'center',
    justifyContent: 'center',
    height: 52,
    marginTop: 10,
    borderRadius: 26,
    backgroundColor: C.blanc,
    borderWidth: 1,
    borderColor: C.bordureForte,
  },
  secondaireTexte: {color: C.texte, fontSize: 16, fontWeight: '800'},
  appuye: {opacity: 0.8, transform: [{scale: 0.98}]},
});

const styles = StyleSheet.create({
  ...stylesFenetre,
  carte: {...stylesFenetre.carte, paddingTop: 24, paddingBottom: 14},
  titre: {color: C.texte, fontSize: 22, fontWeight: '900', textAlign: 'center'},
  cause: {color: C.texteDoux, fontSize: 14, fontWeight: '600', textAlign: 'center', marginTop: 4},
  etoiles: {flexDirection: 'row', alignItems: 'flex-end', gap: 4, marginTop: 14},
  etoileMilieu: {marginBottom: 8},
  score: {
    color: C.marque,
    fontSize: 64,
    lineHeight: 72,
    fontWeight: '900',
    textAlign: 'center',
    padding: 0,
    marginTop: 6,
    minWidth: 200,
    includeFontPadding: false,
  },
  unite: {
    color: C.texteDiscret,
    fontSize: 13,
    fontWeight: '800',
    letterSpacing: 1.5,
    textTransform: 'uppercase',
    marginTop: -2,
  },
  zoneRecord: {minHeight: 34, alignItems: 'center', justifyContent: 'center', marginTop: 8},
  badge: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 6,
    paddingHorizontal: 14,
    paddingVertical: 6,
    borderRadius: 16,
    backgroundColor: OR_FONCE,
  },
  badgeTexte: {color: C.blanc, fontSize: 15, fontWeight: '900'},
  record: {color: C.texteDoux, fontSize: 14, fontWeight: '700'},
  classement: {
    alignSelf: 'stretch',
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    marginTop: 12,
    paddingVertical: 10,
    paddingHorizontal: 12,
    borderRadius: 16,
    backgroundColor: C.fond,
    borderWidth: 1,
    borderColor: C.bordure,
  },
  coupe: {width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: C.marqueClair},
  classementTexte: {flex: 1, color: C.texte, fontSize: 14, fontWeight: '800'},
  secondaire: {...stylesFenetre.secondaire, flexDirection: 'column', gap: 0, height: 48, borderRadius: 24},
  quitter: {flexDirection: 'row', gap: 8, height: 52, borderRadius: 26},
  liens: {flexDirection: 'row', justifyContent: 'center', flexWrap: 'wrap', columnGap: 22, marginTop: 12},
  lien: {flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 8},
  lienTexte: {color: C.texteDoux, fontSize: 15, fontWeight: '700'},
});
