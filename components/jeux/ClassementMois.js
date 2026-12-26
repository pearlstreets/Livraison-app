/**
 * Classement du mois des mini-jeux (fenêtre ouverte depuis l'écran Mini-jeux),
 * maquettes « B puis A » choisies par le user le 26/12/2026.
 *
 *   <ClassementMois etat={etat} onRecharger={charger} onFermer={fermer} onJouer={jouer} records={records}
 *     retourRef={ref} />
 *
 * `etat` : {charge, erreur, donnees} où `donnees` est la réponse de
 * GET driver/jeux/classement-mois/ (deliveryService.getClassementMoisJeux).
 * À l'ouverture (B) : la place en très grand et les points qui manquent pour
 * monter, le top 3 du mois (la suite sur demande), puis la place à chaque jeu.
 * Toucher un jeu ouvre son classement (A) : grande image, joueurs, « Jouer ».
 * `onJouer(jeu)` reçoit le jeu, null pour le jeu mis en avant.
 * `retourRef.current()` ramène du jeu au résumé (retour Android), false sinon.
 * Suit le mode clair ou sombre. Même présentation qu'AppUser.
 */
import React, {useEffect, useMemo, useState} from 'react';
import {ActivityIndicator, Image, Platform, Pressable, ScrollView, StyleSheet, Text, useWindowDimensions, View} from 'react-native';
import {Ionicons} from '@expo/vector-icons';
import {useSafeAreaInsets} from 'react-native-safe-area-context';
import {useLanguage} from '../../contexts/LanguageContext';
import {useTheme} from '../../contexts/ThemeContext';
import {useAuth} from '../../contexts/AuthContext';
import {COULEURS_JEUX, JEUX, entierJeu} from '../../utils/jeux/commun';
import {finMoisParis} from '../../utils/jeux/useEnvoiRecord';
import {dirIcon} from '../../lib/rtl';
import {formaterNombre} from '../BandeauClassement';

const FOND_PLACE = require('../../assets/images/jeux/fond-place.webp');

// Couleurs du podium (or, argent, bronze).
const PODIUM = {1: '#F5B301', 2: '#9CA3AF', 3: '#CD7F32'};
// Les points vont de 5 en 5 : à égalité, le premier arrivé reste devant.
const PAS_POINTS = 5;
// Points d'une place à un jeu : 100 au 1er, 5 de moins à chaque place.
const pointsPlace = rang => Math.max(0, 100 - PAS_POINTS * (rang - 1));
// Fond d'une carte du top 3 (or, argent, bronze très clairs).
const TEINTES = {1: '#FFF6DF', 2: '#F1F3F7', 3: '#FBEDE1'};
// Ombre au bas de la grande image (bandes de plus en plus sombres : cette app
// n'a pas de module de dégradé).
const BANDES = Array.from({length: 24}, (_, i) => 0.85 * ((i + 1) / 24) ** 1.4);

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
    // Orange lisible en texte.
    orange: dark ? COULEURS_JEUX.marque : '#D9690B',
    sombre: !!dark,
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

function texteRang(t, rang) {
  const n = entierJeu(rang);
  return n === 1 ? t('moisRangUn') : t('jeuxRang', {n});
}

/** Points à gagner pour passer devant la place juste au-dessus, 0 si inconnu. */
export function pointsPourMonter(lignes, maPlace) {
  const rang = entierJeu(maPlace?.rang);
  if (rang < 2) return 0;
  const devant = lignes.find(l => entierJeu(l.rang) === rang - 1);
  if (!devant) return 0;
  return Math.max(0, entierJeu(devant.points) - entierJeu(maPlace.points)) + PAS_POINTS;
}

/** Place du joueur à un jeu ce mois-ci, null s'il n'y est pas classé. */
function placeAuJeu(donnees, jeu) {
  const jeux = donnees?.moi?.jeux;
  const place = Array.isArray(jeux) ? jeux.find(l => l && l.jeu === jeu) : jeux?.[jeu];
  if (place && entierJeu(place.rang) > 0) return place;
  return lignesJeu(classementParJeu(donnees), jeu).find(l => l.moi) || null;
}

/** Record à un jeu : le plus grand du téléphone, du palmarès et du mois (le
 * téléphone n'a plus rien après une réinstallation). */
function recordAuJeu(donnees, records, jeu) {
  const duPalmares = Array.isArray(donnees?.palmares?.records)
    ? donnees.palmares.records.find(r => r?.jeu === jeu)
    : null;
  const duMois = lignesJeu(classementParJeu(donnees), jeu).find(l => l.moi);
  return Math.max(...[records?.[jeu], duPalmares?.score, duMois?.score].map(n => entierJeu(n)));
}

export default function ClassementMois({etat, onRecharger, onFermer, onJouer, records, retourRef}) {
  const {t} = useLanguage();
  const {colors, dark} = useTheme();
  const C = useMemo(() => couleursMenuJeux(colors, dark), [colors, dark]);
  const s = useMemo(() => makeStyles(C), [C]);
  const margeHaut = useSafeAreaInsets().top + (Platform.OS === 'ios' ? 8 : 16);
  const [onglet, setOnglet] = useState(null);
  const donnees = etat?.donnees;
  const pret = !!donnees;
  const jeu = pret && classementParJeu(donnees) ? JEUX.find(j => j.jeu === onglet) : null;
  const temps = texteTempsRestant(t, donnees?.fin);

  // Bouton retour d'Android : d'un jeu, on revient au résumé avant de fermer.
  useEffect(() => {
    if (!retourRef) return undefined;
    retourRef.current = () => {
      if (!jeu) return false;
      setOnglet(null);
      return true;
    };
    return () => {
      retourRef.current = null;
    };
  }, [retourRef, jeu]);

  return (
    <View style={s.bloc}>
      {/* Reste monté sous le jeu ouvert : au retour, la page n'a pas bougé. */}
      <View
        style={s.bloc}
        accessibilityElementsHidden={!!jeu}
        importantForAccessibility={jeu ? 'no-hide-descendants' : 'auto'}>
        <VueResume s={s} C={C}
          t={t}
          donnees={pret ? donnees : null}
          records={records}
          temps={temps}
          margeHaut={margeHaut}
          onOuvrir={setOnglet}
          onFermer={onFermer}
          onJouer={j => onJouer?.(j)}>
          {etat?.charge && !donnees && (
            <View style={s.centre}>
              <ActivityIndicator color={C.texte} />
            </View>
          )}

          {!etat?.charge && etat?.erreur && !donnees && (
            <View style={s.centre}>
              <Ionicons name="cloud-offline-outline" size={36} color={C.doux} />
              <Text style={s.texteCentre}>{t('moisHorsLigne')}</Text>
              <Bouton s={s} C={C} onPress={onRecharger} libelle={t('moisReessayer')} style={s.boutonCentre} />
            </View>
          )}
        </VueResume>
      </View>
      {!!jeu && (
        <View style={s.dessus}>
          <VueJeu s={s} C={C}
            t={t}
            jeu={jeu}
            donnees={donnees}
            record={recordAuJeu(donnees, records, jeu.jeu)}
            temps={temps}
            margeHaut={margeHaut}
            onChoisir={setOnglet}
            onRetour={() => setOnglet(null)}
            onFermer={onFermer}
            onJouer={() => onJouer?.(jeu.jeu)}
          />
        </View>
      )}
    </View>
  );
}

/** Ouverture : la place du joueur en grand, le top 3 du mois, sa place à chaque jeu. */
function VueResume({s, C, t, donnees, records, temps, margeHaut, onOuvrir, onFermer, onJouer, children}) {
  const [reglesOuvertes, setReglesOuvertes] = useState(false);
  const [toutVoir, setToutVoir] = useState(false);
  const lignes = lignesClassement(donnees);
  const parJeu = classementParJeu(donnees);
  const moi = donnees?.moi && typeof donnees.moi === 'object' ? donnees.moi : null;
  const maPlace = moi && entierJeu(moi.rang) > 0 ? moi : lignes.find(l => l.moi) || null;
  const nbTop1 = entierJeu(donnees?.palmares?.nb_top1);
  // Serveur pas encore à jour (sans classement par jeu) : la liste, tout de suite.
  const listeOuverte = toutVoir || !parJeu;

  return (
    <ScrollView
      style={s.bloc}
      contentContainerStyle={[s.contenu, {paddingTop: margeHaut}]}
      showsVerticalScrollIndicator={false}>
      <View style={s.haut}>
        <Rond s={s} C={C} icone="close" onPress={onFermer} libelle={t('jeuFermer')} />
        <View style={s.hautTextes}>
          <Text style={s.titre} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {t('jeuClassement')}
          </Text>
          <Text style={s.sousTitre} numberOfLines={1}>
            {temps}
          </Text>
        </View>
        <Rond s={s} C={C}
          icone="information-circle-outline"
          onPress={() => setReglesOuvertes(o => !o)}
          ouvert={reglesOuvertes}
          libelle={t('moisBaremeCourt')}
        />
      </View>

      {reglesOuvertes && (
        <View style={s.regles}>
          <Text style={s.reglesTexte}>{t('moisRegle')}</Text>
          <Text style={s.reglesTexte}>{t('jeuClassementInfo')}</Text>
        </View>
      )}

      {children}

      {!!donnees && (
        <>
          <MaPlace s={s} C={C} t={t} maPlace={maPlace} manque={pointsPourMonter(lignes, maPlace)} onJouer={() => onJouer(null)} />

          <Text style={s.section}>{t('moisEnTete')}</Text>
          <View style={s.tete}>
            {[1, 2, 3].map(rang => (
              <CarteTete s={s} C={C} key={rang} t={t} rang={rang} l={lignes[rang - 1]} />
            ))}
          </View>
          {listeOuverte &&
            lignes.slice(3).map((l, i) => <LigneMois s={s} C={C} key={`${l.rang}-${l.nom}-${i}`} l={l} t={t} />)}
          {!listeOuverte && lignes.length > 3 && (
            <Pressable
              onPress={() => setToutVoir(true)}
              accessibilityRole="button"
              style={({pressed}) => [s.voirTout, pressed && s.appuye]}>
              <Text style={s.voirToutTexte} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
                {t('moisVoirTout')}
              </Text>
            </Pressable>
          )}

          {!!parJeu && (
            <>
              <Text style={s.section}>{t('moisPlacesParJeu')}</Text>
              {JEUX.map((j, i) => (
                <LigneDeJeu s={s} C={C}
                  key={j.jeu}
                  t={t}
                  jeu={j}
                  dernier={i === JEUX.length - 1}
                  place={placeAuJeu(donnees, j.jeu)}
                  record={recordAuJeu(donnees, records, j.jeu)}
                  onOuvrir={() => onOuvrir(j.jeu)}
                  onJouer={() => onJouer(j.jeu)}
                />
              ))}
              {nbTop1 > 0 && <Text style={s.nbTop1}>{t('moisNbTop1', {n: nbTop1})}</Text>}
            </>
          )}
        </>
      )}

    </ScrollView>
  );
}

/** Fond de la carte « Votre place » : violet vers orange (image : cette app n'a pas de dégradé). */
function FondMaPlace({s, children}) {
  return (
    <View style={s.maPlace}>
      <Image source={FOND_PLACE} style={s.maPlaceFond} resizeMode="stretch" />
      {children}
    </View>
  );
}

/** Carte colorée : place du joueur en très grand, ses points et ce qui manque pour monter. */
function MaPlace({s, C, t, maPlace, manque, onJouer}) {
  if (!maPlace) {
    return (
      <FondMaPlace s={s}>
        <Text style={s.maPlaceInvite}>{t('moisPasClasseTexte')}</Text>
        <Pressable
          onPress={onJouer}
          accessibilityRole="button"
          style={({pressed}) => [s.boutonClair, pressed && s.appuye]}>
          <Text style={s.boutonClairTexte} numberOfLines={1}>
            {t('jeuJouer')}
          </Text>
        </Pressable>
      </FondMaPlace>
    );
  }
  const points = entierJeu(maPlace.points);
  return (
    <FondMaPlace s={s}>
      <View style={s.maPlaceLigne}>
        <View style={s.maPlaceGauche}>
          <Text style={s.maPlaceTitre} numberOfLines={1}>
            {t('moisVotrePlace')}
          </Text>
          <Text style={s.maPlaceRang} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.5}>
            {texteRang(t, maPlace.rang)}
          </Text>
        </View>
        <View style={s.maPlaceDroite}>
          <Text style={s.maPlacePoints} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.7}>
            {t('moisPoints', {n: formaterNombre(points)})}
          </Text>
          {manque > 0 && (
            <Text style={s.maPlaceDetail} numberOfLines={2}>
              {t('moisEncorePoints', {n: formaterNombre(manque)})}
            </Text>
          )}
        </View>
      </View>
      {manque > 0 && (
        <View style={s.jauge}>
          <View style={[s.jaugePleine, {width: `${Math.round((points / (points + manque)) * 100)}%`}]} />
        </View>
      )}
    </FondMaPlace>
  );
}

/** Une des trois premières places du mois, « À prendre » si personne n'y est. */
function CarteTete({s, C, t, rang, l}) {
  return (
    <View style={[s.carteTete, l?.moi && s.carteTeteMoi]}>
      {l ? <Avatar s={s} C={C} l={l} taille={50} medaille={PODIUM[rang]} /> : <AvatarLibre s={s} C={C} rang={rang} taille={50} />}
      <Text style={[s.carteTeteNom, l?.moi && s.nomMoi]} numberOfLines={1} adjustsFontSizeToFit={!l} minimumFontScale={0.75}>
        {l ? (l.moi ? t('moisVous') : String(l.nom ?? '')) : t('moisAPrendre')}
      </Text>
      <Text style={s.carteTeteDetail} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
        {l ? `${texteRang(t, rang)} · ${t('moisPoints', {n: formaterNombre(l.points)})}` : texteRang(t, rang)}
      </Text>
    </View>
  );
}

/** Un jeu du résumé : touché, il ouvre son classement ; « Jouer » lance la partie. */
function LigneDeJeu({s, C, t, jeu, dernier, place, record, onOuvrir, onJouer}) {
  const titre = t(`${jeu.prefixe}Titre`);
  let detail = t('jeuxPasEncoreJoue');
  if (place) detail = t('moisPoints', {n: formaterNombre(place.points)});
  else if (record > 0) detail = t('jeuxRecord', {n: formaterNombre(record)});
  return (
    <View style={[s.jeu, dernier && s.sansTrait]}>
      <Pressable
        onPress={onOuvrir}
        accessibilityRole="button"
        accessibilityLabel={`${titre}, ${place ? `${texteRang(t, place.rang)}, ` : ''}${detail}`}
        style={({pressed}) => [s.jeuOuvrir, pressed && s.appuye]}>
        <View style={[s.jeuImage, {backgroundColor: jeu.couleur}]}>
          <Image source={jeu.image} style={s.image} resizeMode="cover" />
        </View>
        <View style={s.jeuTextes}>
          <Text style={s.nom} numberOfLines={1}>
            {titre}
          </Text>
          <Text style={s.detail} numberOfLines={1}>
            {detail}
          </Text>
        </View>
        {!!place && <Text style={s.jeuRang}>{texteRang(t, place.rang)}</Text>}
      </Pressable>
      {!place && (
        <Pressable
          onPress={onJouer}
          hitSlop={{top: 8, bottom: 8, left: 4, right: 8}}
          accessibilityRole="button"
          accessibilityLabel={`${t('jeuJouer')}, ${titre}`}
          style={({pressed}) => [s.jeuJouer, pressed && s.appuye]}>
          <Text style={s.jeuJouerTexte} numberOfLines={1}>
            {t('jeuJouer')}
          </Text>
        </Pressable>
      )}
    </View>
  );
}

/** Un jeu ouvert : sa grande image en haut, les joueurs dessous, « Jouer » en bas. */
function VueJeu({s, C, t, jeu, donnees, record, temps, margeHaut, onChoisir, onRetour, onFermer, onJouer}) {
  const {height} = useWindowDimensions();
  const lignes = lignesJeu(classementParJeu(donnees), jeu.jeu);
  const place = placeAuJeu(donnees, jeu.jeu);
  const titre = t(`${jeu.prefixe}Titre`);
  return (
    <View style={s.bloc}>
      <View style={[s.affiche, {height: Math.round(Math.min(360, Math.max(250, height * 0.4))), backgroundColor: jeu.couleur}]}>
        <Image source={jeu.grande || jeu.image} style={s.afficheImage} resizeMode="cover" />
        <View style={s.ombre} pointerEvents="none">
          {BANDES.map(o => <View key={o} style={{flex: 1, backgroundColor: `rgba(10,12,30,${o.toFixed(3)})`}} />)}
        </View>
        <View style={[s.afficheHaut, {paddingTop: margeHaut}]}>
          <Rond s={s} C={C} surImage icone={dirIcon('chevron-back')} onPress={onRetour} libelle={t('back')} />
          <Rond s={s} C={C} surImage icone="close" onPress={onFermer} libelle={t('jeuFermer')} />
        </View>
        <View style={s.afficheBas}>
          <Text style={s.afficheTitre} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.6}>
            {titre}
          </Text>
          <Text style={s.afficheDetail} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>
            {`${record > 0 ? t('jeuxRecord', {n: formaterNombre(record)}) : t('jeuxPasEncoreJoue')} · ${temps}`}
          </Text>
          <View style={s.vignettes} accessibilityRole="tablist">
            {JEUX.map(j => {
              const actif = j.jeu === jeu.jeu;
              return (
                <Pressable
                  key={j.jeu}
                  onPress={() => onChoisir(j.jeu)}
                  hitSlop={{top: 8, bottom: 8}}
                  style={[s.vignette, actif && s.vignetteActive]}
                  accessibilityRole="tab"
                  accessibilityState={{selected: actif}}
                  accessibilityLabel={t(`${j.prefixe}Titre`)}>
                  <View style={[s.vignetteCadre, {backgroundColor: j.couleur}]}>
                    <Image source={j.image} style={s.image} resizeMode="cover" />
                  </View>
                </Pressable>
              );
            })}
          </View>
        </View>
      </View>

      <View style={s.feuille}>
        <ScrollView
          // Revient en haut à chaque changement de jeu.
          key={jeu.jeu}
          style={s.defile}
          contentContainerStyle={s.contenu}
          showsVerticalScrollIndicator={false}>
          {[1, 2, 3].map(rang => (
            <CarteJoueur s={s} C={C} key={rang} t={t} rang={rang} l={lignes[rang - 1]} />
          ))}
          {lignes.slice(3).map((l, i) => (
            <LigneMois s={s} C={C} key={`${l.rang}-${l.nom}-${i}`} l={l} t={t} avecScore />
          ))}
          {/* Classé, mais au-delà des places affichées. */}
          {!!place && !lignes.some(l => l.moi) && <LigneMois s={s} C={C} l={{...place, moi: true, nom: place.nom || t('moisVous')}} t={t} avecScore={entierJeu(place.score) > 0} />}
        </ScrollView>
        <View style={s.bas}>
          <Bouton s={s} C={C} onPress={onJouer} libelle={t('jeuJouer')} />
        </View>
      </View>
    </View>
  );
}

/** Bouton rond à icône (règles, retour, fermer). */
function Rond({s, C, icone, onPress, libelle, ouvert, surImage}) {
  return (
    <Pressable
      onPress={onPress}
      style={[s.rond, ouvert && s.rondActif, surImage && s.rondImage]}
      hitSlop={10}
      accessibilityRole="button"
      accessibilityState={ouvert === undefined ? undefined : {expanded: ouvert}}
      accessibilityLabel={libelle}>
      <Ionicons name={icone} size={22} color={surImage ? '#1F2937' : C.texte} />
    </Pressable>
  );
}

function Bouton({s, C, onPress, libelle, style}) {
  return (
    <Pressable
      onPress={onPress}
      accessibilityRole="button"
      style={({pressed}) => [s.bouton, style, pressed && s.appuye]}>
      <Text style={s.boutonTexte} numberOfLines={1}>
        {libelle}
      </Text>
    </Pressable>
  );
}

/** Une des trois premières places d'un jeu, « À prendre » avec ses points si elle est libre. */
function CarteJoueur({s, C, t, rang, l}) {
  if (!l) {
    return (
      <View style={[s.joueur, s.joueurLibre]}>
        <AvatarLibre s={s} C={C} rang={rang} taille={52} />
        <View style={s.jeuTextes}>
          <Text style={[s.joueurNom, s.nomLibre]} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75}>
            {t('moisAPrendre')}
          </Text>
          <Text style={s.detail} numberOfLines={1}>
            {texteRang(t, rang)}
          </Text>
        </View>
        <Text style={[s.joueurPoints, s.nomLibre]}>{t('moisPoints', {n: pointsPlace(rang)})}</Text>
      </View>
    );
  }
  return (
    <View style={[s.joueur, {backgroundColor: l.moi ? C.marqueClair : C.sombre ? C.carte : TEINTES[rang]}]}>
      <Avatar s={s} C={C} l={l} taille={52} medaille={PODIUM[rang]} />
      <View style={s.jeuTextes}>
        <Text style={[s.joueurNom, l.moi && s.nomMoi]} numberOfLines={1}>
          {l.moi ? t('moisVous') : String(l.nom ?? '')}
        </Text>
        <Text style={s.detail} numberOfLines={1}>
          {`${texteRang(t, rang)} · ${t('moisScore', {n: formaterNombre(l.score)})}`}
        </Text>
      </View>
      <Text style={s.joueurPoints}>{t('moisPoints', {n: formaterNombre(l.points)})}</Text>
    </View>
  );
}

function LigneMois({s, C, l, t, avecScore}) {
  return (
    <View style={[s.ligne, l.moi && s.ligneMoi]}>
      <Text style={s.rangTexte}>{entierJeu(l.rang)}</Text>
      <Avatar s={s} C={C} l={l} taille={36} />
      <View style={s.jeuTextes}>
        <Text style={[s.nom, l.moi && s.nomMoi]} numberOfLines={1}>
          {l.moi ? t('moisVous') : String(l.nom ?? '')}
        </Text>
        {avecScore && (
          <Text style={s.detail} numberOfLines={1}>
            {t('moisScore', {n: formaterNombre(l.score)})}
          </Text>
        )}
      </View>
      <Text style={s.points}>{t('moisPoints', {n: formaterNombre(l.points)})}</Text>
    </View>
  );
}

/**
 * Le livreur voit sa photo sur ses lignes ; les autres, leurs initiales (leur
 * photo est une pièce de leur dossier, jamais envoyée ici). Fond blanc et filet
 * de la couleur de la médaille (top 3) ou gris.
 */
function Avatar({s, C, l, taille, medaille}) {
  const {user} = useAuth();
  const [illisible, setIllisible] = useState(false);
  const photo = l.moi && !illisible ? user?.photo : null;
  const bord = medaille ? 3 : 1.5;
  return (
    <View
      style={[
        s.avatar, s.avatarJoueur,
        {width: taille, height: taille, borderRadius: taille / 2, borderWidth: bord, borderColor: medaille || C.bord},
      ]}>
      {photo ? (
        <Image
          source={{uri: photo}}
          style={{width: taille - bord * 2, height: taille - bord * 2}}
          resizeMode="cover"
          onError={() => setIllisible(true)}
        />
      ) : (
        <Text style={[s.avatarTexte, {fontSize: Math.round(taille * 0.36), color: C.texte}]} numberOfLines={1}>
          {initiales(l.nom)}
        </Text>
      )}
    </View>
  );
}

/** Rond en pointillés d'une place que personne n'a prise. */
function AvatarLibre({s, C, rang, taille}) {
  return (
    <View style={[s.avatar, s.avatarLibre, {width: taille, height: taille, borderRadius: taille / 2, borderColor: PODIUM[rang]}]}>
      <Text style={[s.avatarTexte, {fontSize: Math.round(taille * 0.4), color: PODIUM[rang]}]}>{rang}</Text>
    </View>
  );
}

const makeStyles = C => StyleSheet.create({
  bloc: {flex: 1, width: '100%'},
  dessus: {position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: C.fond},
  // Tablette : le contenu ne s'étire pas sur toute la largeur.
  contenu: {width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingBottom: 24},
  haut: {flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 16},
  hautTextes: {flex: 1, alignItems: 'center'},
  titre: {color: C.texte, fontSize: 22, fontWeight: '800', textAlign: 'center'},
  sousTitre: {color: C.doux, fontSize: 13, marginTop: 1, textAlign: 'center'},
  rond: {
    width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center',
    backgroundColor: C.fond, borderWidth: 1, borderColor: C.bord,
  },
  rondActif: {backgroundColor: C.carte},
  rondImage: {backgroundColor: '#FFFFFF', borderColor: '#FFFFFF'},
  regles: {backgroundColor: C.carte, borderRadius: 16, padding: 14, marginBottom: 14, gap: 6},
  reglesTexte: {color: C.doux, fontSize: 13, lineHeight: 19, textAlign: 'left'},
  appuye: {opacity: 0.75},
  image: {width: '100%', height: '100%'},
  centre: {minHeight: 260, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 12},
  texteCentre: {color: C.doux, fontSize: 15, marginTop: 10, textAlign: 'center', lineHeight: 21},
  bouton: {
    alignItems: 'center', justifyContent: 'center', backgroundColor: C.bouton, borderRadius: 26,
    paddingVertical: 15, paddingHorizontal: 24,
  },
  boutonCentre: {marginTop: 16},
  boutonTexte: {color: C.boutonTexte, fontSize: 16, fontWeight: '800'},

  // Votre place
  maPlace: {borderRadius: 26, padding: 20, overflow: 'hidden', backgroundColor: '#A32FB0'},
  maPlaceFond: {position: 'absolute', top: 0, left: 0, width: '100%', height: '100%'},
  maPlaceLigne: {flexDirection: 'row', alignItems: 'flex-end', gap: 12},
  maPlaceGauche: {flex: 1},
  maPlaceTitre: {color: '#FFFFFF', fontSize: 14, fontWeight: '600', textAlign: 'left'},
  maPlaceRang: {color: '#FFFFFF', fontSize: 58, lineHeight: 66, fontWeight: '900', textAlign: 'left'},
  maPlaceDroite: {maxWidth: '55%', alignItems: 'flex-end', paddingBottom: 8},
  maPlacePoints: {color: '#FFFFFF', fontSize: 23, fontWeight: '900'},
  maPlaceDetail: {color: '#FFFFFF', fontSize: 13, lineHeight: 17, marginTop: 3, textAlign: 'right'},
  jauge: {height: 8, borderRadius: 4, marginTop: 12, overflow: 'hidden', backgroundColor: 'rgba(255,255,255,0.3)'},
  jaugePleine: {height: 8, borderRadius: 4, backgroundColor: '#FFFFFF'},
  maPlaceInvite: {color: '#FFFFFF', fontSize: 18, lineHeight: 25, fontWeight: '800', textAlign: 'left'},
  boutonClair: {
    alignItems: 'center', justifyContent: 'center', marginTop: 16, borderRadius: 24, paddingVertical: 13,
    backgroundColor: '#FFFFFF',
  },
  boutonClairTexte: {color: '#111111', fontSize: 16, fontWeight: '800'},

  // En tête ce mois-ci
  section: {color: C.texte, fontSize: 19, fontWeight: '800', marginTop: 24, marginBottom: 10, textAlign: 'left'},
  tete: {flexDirection: 'row', gap: 10},
  carteTete: {
    flex: 1, alignItems: 'center', borderRadius: 20, paddingVertical: 14, paddingHorizontal: 6,
    borderWidth: 1, borderColor: C.bord, backgroundColor: C.fond,
  },
  carteTeteMoi: {backgroundColor: C.marqueClair, borderColor: C.marqueClair},
  carteTeteNom: {color: C.texte, fontSize: 15, fontWeight: '800', marginTop: 8, maxWidth: '100%'},
  carteTeteDetail: {color: C.doux, fontSize: 13, marginTop: 2, maxWidth: '100%'},
  voirTout: {alignSelf: 'center', paddingVertical: 14, paddingHorizontal: 16},
  voirToutTexte: {color: C.texte, fontSize: 15, fontWeight: '700', textDecorationLine: 'underline'},

  // Vos places par jeu
  jeu: {flexDirection: 'row', alignItems: 'center', borderBottomWidth: 1, borderBottomColor: C.bord},
  sansTrait: {borderBottomWidth: 0},
  jeuOuvrir: {flex: 1, flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 10},
  jeuImage: {width: 48, height: 48, borderRadius: 14, overflow: 'hidden'},
  jeuTextes: {flex: 1},
  jeuRang: {color: C.texte, fontSize: 18, fontWeight: '900'},
  jeuJouer: {borderRadius: 18, paddingVertical: 9, paddingHorizontal: 16, marginStart: 8, backgroundColor: C.marqueClair},
  jeuJouerTexte: {color: C.orange, fontSize: 14, fontWeight: '800'},
  nbTop1: {color: C.doux, fontSize: 14, marginTop: 10, textAlign: 'left'},

  // Un jeu ouvert
  affiche: {overflow: 'hidden', justifyContent: 'space-between'},
  afficheImage: {position: 'absolute', top: 0, left: 0, width: '100%', height: '100%'},
  ombre: {position: 'absolute', left: 0, right: 0, bottom: 0, height: '75%'},
  afficheHaut: {flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 16},
  // La feuille blanche remonte de 26 sur l'image.
  afficheBas: {width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingBottom: 40},
  afficheTitre: {color: '#FFFFFF', fontSize: 28, fontWeight: '900', textAlign: 'left'},
  afficheDetail: {color: '#FFFFFF', fontSize: 14, fontWeight: '600', marginTop: 2, marginBottom: 12, textAlign: 'left'},
  vignettes: {flexDirection: 'row', gap: 5, marginHorizontal: -4},
  vignette: {
    flex: 1, maxWidth: 56, aspectRatio: 1, borderRadius: 14, padding: 2, borderWidth: 2, borderColor: 'transparent',
  },
  vignetteActive: {borderColor: '#FFFFFF'},
  vignetteCadre: {flex: 1, borderRadius: 10, overflow: 'hidden'},
  feuille: {
    flex: 1, marginTop: -26, borderTopLeftRadius: 28, borderTopRightRadius: 28, overflow: 'hidden', backgroundColor: C.fond,
  },
  defile: {flex: 1, paddingTop: 18},
  bas: {width: '100%', maxWidth: 640, alignSelf: 'center', paddingHorizontal: 16, paddingTop: 10, paddingBottom: 12},
  joueur: {flexDirection: 'row', alignItems: 'center', gap: 14, borderRadius: 20, padding: 14, marginBottom: 10},
  joueurLibre: {borderWidth: 1.5, borderStyle: 'dashed', borderColor: C.bord, padding: 12.5},
  joueurNom: {color: C.texte, fontSize: 18, fontWeight: '800', textAlign: 'left'},
  joueurPoints: {color: C.texte, fontSize: 18, fontWeight: '900'},
  nomLibre: {color: C.doux, fontWeight: '700'},
  nomMoi: {color: C.orange},

  avatar: {alignItems: 'center', justifyContent: 'center'},
  avatarJoueur: {backgroundColor: C.sombre ? C.carte : '#FFFFFF', overflow: 'hidden'},
  avatarTexte: {fontWeight: '800'},
  avatarLibre: {borderWidth: 2, borderStyle: 'dashed'},
  ligne: {
    flexDirection: 'row', alignItems: 'center', gap: 12, minHeight: 58, paddingVertical: 8, paddingHorizontal: 8,
    borderBottomWidth: 1, borderBottomColor: C.bord,
  },
  ligneMoi: {backgroundColor: C.marqueClair, borderRadius: 16, borderBottomColor: 'transparent'},
  rangTexte: {minWidth: 24, color: C.doux, fontSize: 15, fontWeight: '800', textAlign: 'center'},
  nom: {color: C.texte, fontSize: 16, fontWeight: '700', textAlign: 'left'},
  detail: {color: C.doux, fontSize: 13, marginTop: 1, textAlign: 'left'},
  points: {color: C.texte, fontSize: 15, fontWeight: '800'},
});
