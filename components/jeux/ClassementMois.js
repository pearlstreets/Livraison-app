/**
 * Classement du mois des mini-jeux (fenêtre ouverte depuis l'écran Mini-jeux),
 * même présentation qu'AppUser (src/components/jeux/ClassementMois.js, 26/12/2026).
 *
 *   <ClassementMois etat={etat} onRecharger={charger} onFermer={fermer} onJouer={jouer} records={records} />
 *
 * `etat` : {charge, erreur, donnees} où `donnees` est la réponse de
 * GET driver/jeux/classement-mois/ (deliveryService.getClassementMoisJeux).
 * `onJouer(jeu)` reçoit le jeu de l'onglet ouvert, null sur « Total ».
 * En-tête : « i » (règles des points), titre et temps restant, fermer. Dessous,
 * « Total » et une vignette par jeu (`par_jeu`, absent d'un serveur pas encore
 * à jour : pas de ligne), le podium, les places suivantes. En bas, toujours
 * visible, la place du livreur et « Jouer ». Suit le mode clair ou sombre.
 */
import React, {useMemo, useState} from 'react';
import {ActivityIndicator, Image, Pressable, ScrollView, StyleSheet, Text, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useLanguage} from '../../contexts/LanguageContext';
import {useTheme} from '../../contexts/ThemeContext';
import {COULEURS_JEUX, JEUX, entierJeu} from '../../utils/jeux/commun';
import {finMoisParis} from '../../utils/jeux/useEnvoiRecord';
import {formaterNombre} from '../BandeauClassement';

// Couleurs du podium (or, argent, bronze).
const PODIUM = {1: '#F5B301', 2: '#9CA3AF', 3: '#CD7F32'};
// Les points vont de 5 en 5 : à égalité, le premier arrivé reste devant.
const PAS_POINTS = 5;
// Points d'une place à un jeu : 100 au 1er, 5 de moins à chaque place.
const pointsPlace = rang => Math.max(0, 100 - PAS_POINTS * (rang - 1));
// Places toujours affichées : celles que personne n'a prises sont « À prendre ».
const PLACES_AFFICHEES = 10;

/** Couleurs de l'écran Mini-jeux et de son classement, en clair ou en sombre. */
export function couleursMenuJeux(c, dark) {
  return {
    fond: dark ? c.bg : '#FFFFFF',
    carte: dark ? c.card : '#F5F5F7',
    bord: dark ? c.border : '#E3E5EC',
    texte: dark ? c.text : COULEURS_JEUX.texte,
    doux: dark ? c.textMuted : COULEURS_JEUX.texteDoux,
    discret: dark ? c.textFaint : COULEURS_JEUX.texteDiscret,
    marque: COULEURS_JEUX.marque,
    marqueClair: dark ? c.cardAlt : COULEURS_JEUX.marqueClair,
    // Bouton principal : noir en clair, blanc en sombre.
    bouton: dark ? '#FFFFFF' : '#111111',
    boutonTexte: dark ? '#111111' : '#FFFFFF',
  };
}

/** Lignes du classement, nettoyées. */
export function lignesClassement(donnees) {
  return Array.isArray(donnees?.classement)
    ? donnees.classement.filter(l => l && typeof l === 'object')
    : [];
}

/** Classement du mois par jeu ({jeu: lignes}), null si le serveur ne le donne pas. */
function classementParJeu(donnees) {
  const p = donnees?.par_jeu;
  return p && typeof p === 'object' && !Array.isArray(p) ? p : null;
}

/** Lignes d'un jeu, nettoyées. */
function lignesJeu(parJeu, jeu) {
  const l = parJeu?.[jeu];
  return Array.isArray(l) ? l.filter(x => x && typeof x === 'object') : [];
}

/** Initiales affichées dans l'avatar (« Karim B. » : « KB », « king » : « K »). */
function initiales(nom) {
  const mots = String(nom ?? '')
    .replace(/[@._-]/g, ' ')
    .split(/\s+/)
    .filter(Boolean);
  const lettres = mots.slice(0, 2).map(m => Array.from(m)[0] || '');
  return lettres.join('').toUpperCase() || '?';
}

/** Temps restant avant la fin du mois, en texte. */
export function texteTempsRestant(t, finIso) {
  let fin = finIso ? Date.parse(finIso) : NaN;
  if (!Number.isFinite(fin)) fin = finMoisParis();
  const reste = fin - Date.now();
  if (reste <= 0) return t('moisFinImminente');
  const heures = Math.floor(reste / 3600000);
  const jours = Math.floor(heures / 24);
  if (jours >= 2) return t('moisFinDansJours', {n: jours});
  if (jours === 1) return t('moisFinDansUnJour');
  if (heures >= 2) return t('moisFinDansHeures', {n: heures});
  return t('moisFinImminente');
}

// Un ton doux par joueur (toujours le même pour un même nom) : la liste se lit
// d'un coup d'œil, sans rond gris partout.
const TONS = [
  ['#FFE4D1', '#9A4A12'], ['#DCEBFF', '#1F4E8C'], ['#E3F5E1', '#2C6B2F'],
  ['#F1E4FF', '#62369C'], ['#FFE1E8', '#9B2C4B'], ['#DDF4F4', '#1C6464'],
];
function tonJoueur(nom) {
  let n = 0;
  for (const c of String(nom ?? '')) n = (n * 31 + c.codePointAt(0)) % 9973;
  return TONS[n % TONS.length];
}

/** Avatar rond aux initiales, bordé de la couleur de la médaille sur le podium. */
function Avatar({s, C, nom, taille = 36, couleur, moi}) {
  const [fond, encre] = tonJoueur(nom);
  return (
    <View
      style={[
        s.avatar,
        {width: taille, height: taille, borderRadius: taille / 2, backgroundColor: fond},
        moi && {backgroundColor: C.marqueClair},
        couleur && {borderColor: couleur, borderWidth: 3},
      ]}>
      <Text style={[s.avatarTexte, {fontSize: Math.round(taille * 0.36), color: moi ? C.texte : encre}]} numberOfLines={1}>
        {initiales(nom)}
      </Text>
    </View>
  );
}

/** Points à gagner pour passer devant la place juste au-dessus, 0 si inconnu. */
function pointsPourMonter(lignes, maPlace) {
  const rang = entierJeu(maPlace?.rang);
  if (rang < 2) return 0;
  const devant = lignes.find(l => entierJeu(l.rang) === rang - 1);
  if (!devant) return 0;
  return Math.max(0, entierJeu(devant.points) - entierJeu(maPlace.points)) + PAS_POINTS;
}

export default function ClassementMois({etat, onRecharger, onFermer, onJouer, records}) {
  const {t} = useLanguage();
  const {colors, dark} = useTheme();
  const C = useMemo(() => couleursMenuJeux(colors, dark), [colors, dark]);
  const styles = useMemo(() => makeStyles(C), [C]);
  const [onglet, setOnglet] = useState('total');
  const [reglesOuvertes, setReglesOuvertes] = useState(false);
  const donnees = etat?.donnees;
  const moi = donnees?.moi && typeof donnees.moi === 'object' ? donnees.moi : null;
  const parJeu = classementParJeu(donnees);
  const ongletJeu = parJeu ? JEUX.find(j => j.jeu === onglet) : null;

  let lignes = lignesClassement(donnees);
  let maPlace = moi && entierJeu(moi.rang) > 0 ? moi : null;
  if (ongletJeu) {
    lignes = lignesJeu(parJeu, ongletJeu.jeu);
    const duJeu = moi?.jeux?.[ongletJeu.jeu];
    maPlace = duJeu && entierJeu(duJeu.rang) > 0 ? duJeu : null;
  }
  const maLigne = lignes.find(l => l.moi);
  maPlace = maPlace || maLigne || null;
  // Record du téléphone, du palmarès ou du mois : le plus grand (le téléphone
  // n'a plus rien après une réinstallation).
  const duPalmares = ongletJeu && Array.isArray(donnees?.palmares?.records)
    ? donnees.palmares.records.find(r => r?.jeu === ongletJeu.jeu)
    : null;
  const record = ongletJeu
    ? Math.max(...[records?.[ongletJeu.jeu], duPalmares?.score, maPlace?.score, maLigne?.score].map(n => entierJeu(n)))
    : 0;
  const placesLibres = [];
  for (let r = Math.max(3, lignes.length) + 1; r <= PLACES_AFFICHEES; r++) placesLibres.push(r);
  const temps = texteTempsRestant(t, donnees?.fin);
  const jouer = () => onJouer?.(ongletJeu ? ongletJeu.jeu : null);

  // Sous « Vous » : son score sur un jeu, les points qui manquent sur le total.
  let maPrecision = null;
  let avance = 0;
  if (ongletJeu) {
    if (maLigne) maPrecision = t('moisScore', {n: formaterNombre(maLigne.score)});
  } else {
    const manque = pointsPourMonter(lignes, maPlace);
    if (manque > 0) {
      maPrecision = t('moisEncorePoints', {n: formaterNombre(manque)});
      avance = entierJeu(maPlace.points) / (entierJeu(maPlace.points) + manque);
    }
  }

  return (
    <View style={styles.bloc}>
      <View style={styles.haut}>
        <Pressable
          onPress={() => setReglesOuvertes(o => !o)}
          style={[styles.rond, reglesOuvertes && styles.rondActif]}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityState={{expanded: reglesOuvertes}}
          accessibilityLabel={t('moisBaremeCourt')}>
          <Ionicons name="information-circle-outline" size={22} color={C.texte} />
        </Pressable>
        <View style={styles.hautTextes}>
          <Text style={styles.titre} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {t('jeuClassement')}
          </Text>
          <Text style={styles.sousTitre} numberOfLines={1}>
            {temps}
          </Text>
        </View>
        <Pressable
          onPress={onFermer}
          style={styles.rond}
          hitSlop={10}
          accessibilityRole="button"
          accessibilityLabel={t('jeuFermer')}>
          <Ionicons name="close" size={22} color={C.texte} />
        </Pressable>
      </View>

      {reglesOuvertes && (
        <View style={styles.regles}>
          <Text style={styles.reglesTexte}>{t('moisRegle')}</Text>
          <Text style={styles.reglesTexte}>{t('jeuClassementInfo')}</Text>
        </View>
      )}

      {parJeu && (
        <View style={styles.onglets} accessibilityRole="tablist">
          <Pressable
            onPress={() => setOnglet('total')}
            hitSlop={{top: 8, bottom: 8}}
            style={[styles.total, !ongletJeu && styles.totalActif]}
            accessibilityRole="tab"
            accessibilityState={{selected: !ongletJeu}}>
            <Text style={[styles.totalTexte, !ongletJeu && {color: C.boutonTexte}]} numberOfLines={1}>
              {t('moisOngletTotal')}
            </Text>
          </Pressable>
          {JEUX.map(j => {
            const actif = ongletJeu?.jeu === j.jeu;
            return (
              <Pressable
                key={j.jeu}
                onPress={() => setOnglet(j.jeu)}
                hitSlop={{top: 8, bottom: 8}}
                style={[styles.vignette, actif && styles.vignetteActive]}
                accessibilityRole="tab"
                accessibilityState={{selected: actif}}
                accessibilityLabel={t(`${j.prefixe}Titre`)}>
                <View style={[styles.vignetteCadre, {backgroundColor: j.couleur}]}>
                  <Image source={j.image} style={styles.vignetteImage} resizeMode="cover" />
                </View>
              </Pressable>
            );
          })}
        </View>
      )}

      <ScrollView
        // Revient en haut à chaque changement d'onglet.
        key={ongletJeu ? ongletJeu.jeu : 'total'}
        style={styles.defile}
        contentContainerStyle={styles.contenu}
        showsVerticalScrollIndicator={false}>
        {etat?.charge && !donnees && (
          <View style={styles.centre}>
            <ActivityIndicator color={C.texte} />
          </View>
        )}

        {!etat?.charge && etat?.erreur && !donnees && (
          <View style={styles.centre}>
            <Ionicons name="cloud-offline-outline" size={36} color={C.doux} />
            <Text style={styles.texteCentre}>{t('moisHorsLigne')}</Text>
            <Bouton s={styles} onPress={onRecharger} libelle={t('moisReessayer')} style={styles.boutonCentre} />
          </View>
        )}

        {donnees && (
          <>
            {ongletJeu && (
              <Affiche s={styles} jeu={ongletJeu} titre={t(`${ongletJeu.prefixe}Titre`)}>
                {record > 0
                  ? t('jeuxRecord', {n: formaterNombre(record)})
                  : t('jeuxPasEncoreJoue')}
              </Affiche>
            )}
            <Podium s={styles} C={C} lignes={lignes.slice(0, 3)} t={t} avecScore={!!ongletJeu} />
            {lignes.slice(3).map((l, i) => (
              <LigneMois s={styles} C={C} key={`${l.rang}-${l.nom}-${i}`} l={l} t={t} avecScore={!!ongletJeu} />
            ))}
            {placesLibres.map(rang => (
              <LigneLibre s={styles} C={C} key={`libre-${rang}`} rang={rang} t={t} avecPoints={!!ongletJeu} />
            ))}
          </>
        )}

        <View style={styles.suite}>
          {donnees && !ongletJeu && <Palmares s={styles} palmares={donnees.palmares} t={t} />}
        </View>
      </ScrollView>

      {donnees && (
        <View style={styles.maPlace}>
          <View style={styles.maPlaceFond} />
          {maPlace ? (
            <>
              <View style={styles.maPlaceRang}>
                <Text style={styles.maPlaceRangTexte} numberOfLines={1} adjustsFontSizeToFit>
                  {entierJeu(maPlace.rang)}
                </Text>
              </View>
              <View style={styles.maPlaceTextes}>
                <Text style={styles.maPlaceTitre} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                  {`${t('moisVous')} · ${t('moisPoints', {n: formaterNombre(maPlace.points)})}`}
                </Text>
                {avance > 0 && (
                  <View style={styles.jauge}>
                    <View style={[styles.jaugePleine, {width: `${Math.round(avance * 100)}%`}]} />
                  </View>
                )}
                {!!maPrecision && (
                  <Text style={styles.maPlaceDetail} numberOfLines={2}>
                    {maPrecision}
                  </Text>
                )}
              </View>
            </>
          ) : (
            <Text style={styles.maPlaceInvite}>
              {t(ongletJeu ? 'moisPasJoueJeu' : 'moisPasClasseTexte')}
            </Text>
          )}
          <Bouton s={styles} onPress={jouer} libelle={t('jeuJouer')} />
        </View>
      )}
    </View>
  );
}

/** Bouton noir, texte seul (règle du user : ni flèche ni icône). */
function Bouton({s, onPress, libelle, style}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({pressed}) => [s.bouton, style, pressed && {opacity: 0.8}]}>
      <Text style={s.boutonTexte} numberOfLines={1}>
        {libelle}
      </Text>
    </Pressable>
  );
}

/**
 * Podium du top 3 : 2e à gauche, 1er au centre (plus haut), 3e à droite, la
 * place écrite en grand sur chaque marche. Place libre : « À prendre ».
 */
const MARCHES = {1: 92, 2: 66, 3: 48};
function Podium({s, C, lignes, t, avecScore}) {
  return (
    <View style={s.podium}>
      {[1, 0, 2].map(i => {
        const l = lignes[i];
        const rang = (l && entierJeu(l.rang)) || i + 1;
        const marche = MARCHES[i + 1];
        const couleur = PODIUM[rang] || PODIUM[3];
        if (!l) {
          const taille = i === 0 ? 72 : 56;
          return (
            <View key={`libre-${i}`} style={s.colonne}>
              {i === 0 && <Ionicons name="trophy" size={24} color={PODIUM[1]} style={s.coupe} />}
              <View style={[s.avatar, s.avatarLibre, {width: taille, height: taille, borderRadius: taille / 2, borderColor: couleur}]}>
                <Text style={[s.avatarTexte, {fontSize: Math.round(taille * 0.4), color: couleur}]}>?</Text>
              </View>
              <Text style={s.podiumNom} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
                {t('moisAPrendre')}
              </Text>
              {avecScore && (
                <Text style={s.podiumPoints} numberOfLines={1}>
                  {t('moisPoints', {n: pointsPlace(rang)})}
                </Text>
              )}
              <View style={[s.marche, {height: marche, backgroundColor: couleur}]}>
                <Text style={[s.marcheRang, i === 0 && {fontSize: 40}]}>{rang}</Text>
              </View>
            </View>
          );
        }
        return (
          <View key={`${i}-${l.nom}`} style={s.colonne}>
            {i === 0 && <Ionicons name="trophy" size={24} color={PODIUM[1]} style={s.coupe} />}
            <Avatar s={s} C={C} nom={l.nom} taille={i === 0 ? 72 : 56} couleur={couleur} moi={l.moi} />
            <Text style={[s.podiumNom, l.moi && {color: C.marque}]} numberOfLines={1}>
              {l.moi ? t('moisVous') : String(l.nom ?? '')}
            </Text>
            <Text style={s.podiumPoints} numberOfLines={1}>
              {t('moisPoints', {n: formaterNombre(l.points)})}
            </Text>
            {avecScore && (
              <Text style={s.podiumScore} numberOfLines={1}>
                {t('moisScore', {n: formaterNombre(l.score)})}
              </Text>
            )}
            <View style={[s.marche, {height: marche, backgroundColor: couleur}]}>
              <Text style={[s.marcheRang, i === 0 && {fontSize: 40}]}>{rang}</Text>
            </View>
          </View>
        );
      })}
    </View>
  );
}

/** Image du jeu de l'onglet ouvert, avec son nom et le record du joueur. */
function Affiche({s, jeu, titre, children}) {
  return (
    <View style={[s.affiche, {backgroundColor: jeu.couleur}]}>
      <Image source={jeu.grande || jeu.image} style={s.afficheImage} resizeMode="cover" />
      <View style={s.afficheTextes}>
        <Text style={s.afficheTitre} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
          {titre}
        </Text>
        <Text style={s.afficheRecord} numberOfLines={1}>
          {children}
        </Text>
      </View>
    </View>
  );
}

/** Place que personne n'a encore prise, avec les points qu'elle rapporte. */
function LigneLibre({s, C, rang, t, avecPoints}) {
  return (
    <View style={s.ligne}>
      <Text style={s.rangTexte}>{rang}</Text>
      <View style={[s.avatar, s.avatarLibre, s.avatarLibreLigne]}>
        <Text style={[s.avatarTexte, {fontSize: 14, color: C.discret}]}>?</Text>
      </View>
      <Text style={[s.nom, s.nomLibre]} numberOfLines={1}>
        {t('moisAPrendre')}
      </Text>
      {avecPoints && <Text style={[s.points, {color: C.discret}]}>{t('moisPoints', {n: pointsPlace(rang)})}</Text>}
    </View>
  );
}

function LigneMois({s, C, l, t, avecScore}) {
  return (
    <View style={[s.ligne, l.moi && s.ligneMoi]}>
      <Text style={s.rangTexte}>{entierJeu(l.rang)}</Text>
      <Avatar s={s} C={C} nom={l.nom} taille={34} moi={l.moi} />
      <View style={s.nomBloc}>
        <Text style={[s.nom, l.moi && {color: C.marque}]} numberOfLines={1}>
          {l.moi ? t('moisVous') : String(l.nom ?? '')}
        </Text>
        {avecScore && (
          <Text style={s.scoreLigne} numberOfLines={1}>
            {t('moisScore', {n: formaterNombre(l.score)})}
          </Text>
        )}
      </View>
      <Text style={s.points}>{t('moisPoints', {n: formaterNombre(l.points)})}</Text>
    </View>
  );
}

/** Palmarès du livreur, gardé d'un mois sur l'autre : 1res places et record de chaque jeu. */
function Palmares({s, palmares, t}) {
  const records = Array.isArray(palmares?.records) ? palmares.records.filter(r => r && typeof r === 'object') : [];
  const nbTop1 = entierJeu(palmares?.nb_top1);
  if (records.length === 0 && nbTop1 <= 0) return null;
  return (
    <View style={s.palmares}>
      <Text style={s.palmaresTitre}>{t('moisPalmaresTitre')}</Text>
      <Text style={s.palmaresLigne}>{t('moisNbTop1', {n: nbTop1})}</Text>
      {records.map(r => {
        const jeu = JEUX.find(j => j.jeu === r.jeu);
        if (!jeu) return null;
        return (
          <View key={r.jeu} style={s.palmaresRecord}>
            <Text style={[s.palmaresLigne, {flex: 1}]} numberOfLines={1}>
              {t(`${jeu.prefixe}Titre`)}
            </Text>
            <Text style={s.palmaresLigne}>{t('jeuxRecord', {n: formaterNombre(r.score)})}</Text>
          </View>
        );
      })}
    </View>
  );
}

const makeStyles = C => StyleSheet.create({
  // Tablette : le classement ne s'étire pas sur toute la largeur.
  bloc: {flex: 1, width: '100%', maxWidth: 640, alignSelf: 'center'},
  haut: {flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 14},
  rond: {
    width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.fond, borderWidth: 1, borderColor: C.bord,
  },
  rondActif: {backgroundColor: C.carte},
  hautTextes: {flex: 1, alignItems: 'center'},
  titre: {color: C.texte, fontSize: 22, fontWeight: '800'},
  sousTitre: {color: C.doux, fontSize: 13, marginTop: 1},
  regles: {backgroundColor: C.carte, borderRadius: 16, padding: 14, marginBottom: 14, gap: 6},
  reglesTexte: {color: C.doux, fontSize: 13, lineHeight: 19},
  // « Total » et les 7 vignettes tiennent sur une ligne, même sur un petit écran.
  onglets: {flexDirection: 'row', alignItems: 'center', gap: 4, marginBottom: 6},
  total: {
    height: 36, borderRadius: 18, paddingHorizontal: 14, marginRight: 2, justifyContent: 'center',
    maxWidth: 110, borderWidth: 1, borderColor: C.bord, backgroundColor: C.fond,
  },
  totalActif: {backgroundColor: C.bouton, borderColor: C.bouton},
  totalTexte: {color: C.texte, fontSize: 14, fontWeight: '800'},
  vignette: {
    flex: 1, maxWidth: 48, aspectRatio: 1, borderRadius: 12, padding: 2, borderWidth: 2, borderColor: 'transparent',
  },
  vignetteActive: {borderColor: C.bouton},
  vignetteCadre: {flex: 1, borderRadius: 8, overflow: 'hidden'},
  vignetteImage: {width: '100%', height: '100%'},
  defile: {flex: 1},
  contenu: {paddingBottom: 16},
  suite: {marginTop: 16},
  centre: {minHeight: 260, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12},
  texteCentre: {color: C.doux, fontSize: 15, marginTop: 10, textAlign: 'center', lineHeight: 21},
  bouton: {
    alignItems: 'center', justifyContent: 'center', backgroundColor: C.bouton, borderRadius: 22,
    paddingVertical: 11, paddingHorizontal: 20,
  },
  boutonCentre: {marginTop: 16},
  boutonTexte: {color: C.boutonTexte, fontSize: 15, fontWeight: '800'},
  podium: {
    flexDirection: 'row', alignItems: 'flex-end', gap: 8, marginTop: 10, marginBottom: 8, paddingTop: 14,
    paddingHorizontal: 12, borderRadius: 24, overflow: 'hidden', backgroundColor: C.marqueClair,
  },
  colonne: {flex: 1, alignItems: 'center'},
  coupe: {marginBottom: 4},
  podiumNom: {color: C.texte, fontSize: 15, fontWeight: '800', marginTop: 6, maxWidth: '100%'},
  podiumPoints: {color: C.texte, fontSize: 13, fontWeight: '600', marginTop: 1},
  podiumScore: {color: C.doux, fontSize: 12, marginTop: 1},
  marche: {
    alignSelf: 'stretch', alignItems: 'center', justifyContent: 'center', marginTop: 10,
    borderTopLeftRadius: 14, borderTopRightRadius: 14,
  },
  marcheRang: {color: '#FFFFFF', fontSize: 28, fontWeight: '900'},
  avatar: {alignItems: 'center', justifyContent: 'center'},
  avatarTexte: {fontWeight: '800'},
  avatarLibre: {borderWidth: 2, borderStyle: 'dashed', backgroundColor: C.fond},
  avatarLibreLigne: {width: 34, height: 34, borderRadius: 17, borderWidth: 1.5, borderColor: C.discret},
  nomLibre: {flex: 1, color: C.doux, fontWeight: '600'},
  affiche: {height: 150, borderRadius: 24, overflow: 'hidden', marginTop: 8, justifyContent: 'flex-end'},
  afficheImage: {position: 'absolute', top: 0, left: 0, width: '100%', height: '100%'},
  afficheTextes: {paddingHorizontal: 16, paddingVertical: 10, backgroundColor: 'rgba(0,0,0,0.55)'},
  afficheTitre: {color: '#FFFFFF', fontSize: 19, fontWeight: '800'},
  afficheRecord: {color: '#FFFFFF', fontSize: 13, fontWeight: '600', marginTop: 1},
  ligne: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 56, paddingVertical: 8, paddingHorizontal: 4,
    borderBottomWidth: 1, borderBottomColor: C.bord,
  },
  ligneMoi: {backgroundColor: C.marqueClair, borderRadius: 14, borderBottomColor: 'transparent'},
  rangTexte: {minWidth: 24, color: C.doux, fontSize: 15, fontWeight: '800', textAlign: 'center'},
  nomBloc: {flex: 1},
  nom: {color: C.texte, fontSize: 15, fontWeight: '800'},
  scoreLigne: {color: C.doux, fontSize: 12, marginTop: 1},
  points: {color: C.texte, fontSize: 15, fontWeight: '800'},
  // Barre collée au bas de la fenêtre, d'un bord à l'autre (marges de la fenêtre : 16).
  maPlace: {
    flexDirection: 'row', alignItems: 'center', gap: 12, marginHorizontal: -16, paddingTop: 14, paddingBottom: 12,
    paddingHorizontal: 16, borderTopLeftRadius: 22, borderTopRightRadius: 22, backgroundColor: C.fond,
    shadowColor: '#000', shadowOpacity: 0.1, shadowRadius: 12, shadowOffset: {width: 0, height: -4}, elevation: 12,
  },
  // Prolonge la barre sous la marge de l'écran, sinon son ombre se voit dessous.
  maPlaceFond: {position: 'absolute', top: '100%', left: 0, right: 0, height: 80, backgroundColor: C.fond},
  maPlaceRang: {
    minWidth: 44, height: 44, borderRadius: 22, paddingHorizontal: 8, alignItems: 'center', justifyContent: 'center',
    maxWidth: 72, backgroundColor: C.marque,
  },
  maPlaceRangTexte: {color: '#FFFFFF', fontSize: 18, fontWeight: '900'},
  jauge: {height: 6, borderRadius: 3, marginTop: 6, marginBottom: 3, overflow: 'hidden', backgroundColor: C.marqueClair},
  jaugePleine: {height: 6, borderRadius: 3, backgroundColor: C.marque},
  maPlaceTextes: {flex: 1},
  maPlaceTitre: {color: C.texte, fontSize: 15, fontWeight: '800'},
  maPlaceDetail: {color: C.doux, fontSize: 12, lineHeight: 16, marginTop: 1},
  maPlaceInvite: {flex: 1, color: C.texte, fontSize: 14, lineHeight: 19, fontWeight: '700'},
  palmares: {
    marginTop: 12, paddingVertical: 9, paddingHorizontal: 12, borderRadius: 14,
    borderWidth: 1, borderColor: C.bord, backgroundColor: C.carte,
  },
  palmaresTitre: {color: C.texte, fontSize: 15, fontWeight: '800', marginBottom: 4},
  palmaresRecord: {flexDirection: 'row', alignItems: 'center', gap: 8},
  palmaresLigne: {color: C.doux, fontSize: 14, lineHeight: 20},
});
