/**
 * Écran « Mini-jeux » (onglet Profil), même présentation qu'AppUser
 * (src/screens/Jeux/JeuxScreen.js, demande du 26/12/2026) : une ligne
 * « Classement du mois », le jeu le plus lancé en grand avec « Jouer », puis
 * les autres en petites cartes, trois par ligne, avec leur nom et le record de
 * ce téléphone. Dessous : le son des jeux et le rappel de la mise en pause à
 * l'arrivée d'une course.
 * Compte de démonstration (utils/simulation.js) : en tête, « Simuler une
 * course » ouvre l'accueil avec une course d'essai.
 * La ligne du haut ouvre la fenêtre du classement (ClassementMois, GET
 * driver/jeux/classement-mois/, relu à chaque retour, erreurs silencieuses).
 * L'ordre vient du compteur local `CLE_USAGE` (égalité : ordre de JEUX).
 * Boutons en texte seul, sans flèche ni icône.
 */
import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { View, Text, StyleSheet, Pressable, ScrollView, Switch, Image, Modal, Platform, useWindowDimensions } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { SafeAreaProvider, SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';
import { useFocusEffect } from '@react-navigation/native';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme, BRAND } from '../contexts/ThemeContext';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { JEUX, entierJeu, lireMeilleurScore } from '../utils/jeux/commun';
import { deliveryService } from '../services/deliveryService';
import { formaterNombre } from '../components/BandeauClassement';
import { peutSimuler } from '../utils/simulation';
import { chargerReglagesSon, changerReglageSon, reglagesSon } from '../utils/sonJeux';
import BoutonRetour from '../components/BoutonRetour';
import ClassementMois, { couleursMenuJeux } from '../components/jeux/ClassementMois';
import CarteClassementMois from '../components/jeux/CarteClassementMois';

// Cartes par ligne sous le jeu mis en avant.
const PAR_LIGNE = 3;
// Ombre au bas de la grande image (bandes de plus en plus sombres : cette app
// n'a pas de module de dégradé).
const BANDES = Array.from({ length: 24 }, (_, i) => 0.72 * ((i + 1) / 24) ** 1.4);

/**
 * Hauteur du jeu mis en avant et format des vignettes pour que les jeux
 * tiennent sur l'écran : l'image du haut rétrécit d'abord, puis les vignettes
 * s'aplatissent un peu (petits téléphones). Hauteurs fixes : en-tête 60, ligne
 * du classement 80, « Tous les jeux » 52, textes d'une carte 74.
 */
function mesuresEcran({ width, height }, insets) {
  const largeur = Math.min(width - 32, 640);
  const tuile = (largeur - 12 * (PAR_LIGNE - 1)) / PAR_LIGNE;
  const lignes = Math.ceil((JEUX.length - 1) / PAR_LIGNE);
  const reste = (ratio) => height - insets.top - insets.bottom - 60 - 80 - 52 - 12 - lignes * (tuile / ratio + 74);
  const ratio = reste(1) >= 130 ? 1 : 1.25;
  return { hauteur: Math.round(Math.max(120, Math.min((largeur * 600) / 1040, reste(ratio)))), ratio };
}

// Nombre de lancements de chaque jeu sur ce téléphone : { [jeu]: n } (comme AppUser #9989).
const CLE_USAGE = 'jeux_usage_v1';

async function lireUsage() {
  try {
    const brut = await AsyncStorage.getItem(CLE_USAGE);
    const u = brut ? JSON.parse(brut) : null;
    return u && typeof u === 'object' ? u : {};
  } catch (e) {
    return {};
  }
}

async function compterLancement(jeu) {
  const u = await lireUsage();
  u[jeu] = entierJeu(u[jeu]) + 1;
  try {
    await AsyncStorage.setItem(CLE_USAGE, JSON.stringify(u));
  } catch (e) {
    // Mémoire indisponible : l'ordre ne bouge simplement pas.
  }
}

export default function JeuxScreen({ navigation }) {
  const insets = useSafeAreaInsets();
  const mesures = mesuresEcran(useWindowDimensions(), insets);
  const { t } = useLanguage();
  const { colors, dark } = useTheme();
  const { user } = useAuth();
  const s = useMemo(() => makeStyles(colors, dark), [colors, dark]);
  const [records, setRecords] = useState({});
  // null tant que l'ordre n'est pas lu : les jeux ne changent pas de place sous le doigt.
  const [usage, setUsage] = useState(null);
  const [son, setSon] = useState(reglagesSon());
  const [mois, setMois] = useState({ charge: true, erreur: false, donnees: null });
  const [details, setDetails] = useState(false);
  // Retour d'Android dans le classement : d'abord du jeu ouvert au résumé.
  const retourClassementRef = useRef(null);

  useEffect(() => { chargerReglagesSon().then((r) => setSon(r)); }, []);
  const basculer = useCallback((cle, v) => {
    changerReglageSon(cle, v);
    setSon(reglagesSon());
  }, []);

  const chargerMois = useCallback((vivant = () => true) => {
    setMois((m) => ({ ...m, charge: true, erreur: false }));
    deliveryService.getClassementMoisJeux()
      .then((d) => { if (vivant()) setMois({ charge: false, erreur: false, donnees: d && typeof d === 'object' ? d : null }); })
      .catch(() => { if (vivant()) setMois((m) => ({ ...m, charge: false, erreur: true })); });
  }, []);

  useFocusEffect(useCallback(() => {
    let vivant = true;
    Promise.all(JEUX.map((j) => lireMeilleurScore(j.jeu, user?.id != null ? String(user.id) : null)))
      .then((scores) => {
        if (!vivant) return;
        const r = {};
        JEUX.forEach((j, i) => { r[j.jeu] = scores[i]; });
        setRecords(r);
      })
      .catch(() => {});
    lireUsage().then((u) => { if (vivant) setUsage(u); });
    chargerMois(() => vivant);
    return () => { vivant = false; };
  }, [user?.id, chargerMois]));

  // Le jeu le plus lancé en premier ; à égalité, l'ordre habituel.
  const jeuxTries = usage
    ? JEUX.map((j, i) => ({ j, i, n: entierJeu(usage[j.jeu]) }))
      .sort((a, b) => b.n - a.n || a.i - b.i)
      .map((x) => x.j)
    : [];
  const [vedette, ...autres] = jeuxTries;
  const rangees = [];
  for (let i = 0; i < autres.length; i += PAR_LIGNE) rangees.push(autres.slice(i, i + PAR_LIGNE));

  const texteRecord = (j) => (records[j.jeu] > 0
    ? t('jeuxRecord', { n: formaterNombre(records[j.jeu]) })
    : t('jeuxPasEncoreJoue'));
  const lancer = (j) => {
    compterLancement(j.jeu);
    navigation.navigate(j.route);
  };
  // « Jouer » du classement : le jeu de l'onglet ouvert, sinon le jeu mis en avant.
  const jouerDepuisClassement = (jeu) => {
    setDetails(false);
    lancer(JEUX.find((x) => x.jeu === jeu) || vedette || JEUX[0]);
  };

  return (
    <View style={[s.ecran, { paddingTop: insets.top + 8 }]}>
      <View style={s.entete}>
        <BoutonRetour onPress={() => navigation.goBack()} accessibilityLabel={t('jeuFermer')} />
        {/* Titre au centre de l'écran : cale de la même largeur que le bouton retour. */}
        <Text style={s.titre} numberOfLines={1}>{t('jeuxTitre')}</Text>
        <View style={{ width: 44 }} />
      </View>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={[s.contenu, { paddingBottom: insets.bottom + 24 }]}>
        {peutSimuler(user) && (
          <Pressable
            onPress={() => navigation.navigate('Accueil', { screen: 'OrdersMain', params: { simulerCourse: Date.now() }, pop: true })}
            style={({ pressed }) => [s.carte, pressed && { opacity: 0.85 }]}
            accessibilityLabel={t('jeuxSimulerTitre')}
          >
            <View style={[s.pastille, { backgroundColor: BRAND }]}>
              <Ionicons name="flask-outline" size={22} color="#fff" />
            </View>
            <View style={{ flex: 1 }}>
              <Text style={s.nom}>{t('jeuxSimulerTitre')}</Text>
              <Text style={s.texte}>{t('jeuxSimulerTexte')}</Text>
            </View>
          </Pressable>
        )}
        <CarteClassementMois onPress={() => setDetails(true)} donnees={mois.donnees} />
        {vedette && (
          <Pressable
            onPress={() => lancer(vedette)}
            accessibilityRole="button"
            style={({ pressed }) => [s.vedette, { height: mesures.hauteur, backgroundColor: vedette.couleur }, pressed && s.appuye]}
          >
            <Image source={vedette.grande} style={s.image} resizeMode="cover" />
            <View style={s.ombre} pointerEvents="none">
              {BANDES.map((o) => <View key={o} style={{ flex: 1, backgroundColor: `rgba(0,0,0,${o.toFixed(3)})` }} />)}
            </View>
            <View style={s.vedetteBas}>
              <View style={{ flex: 1 }}>
                <Text style={s.vedetteNom} numberOfLines={2}>{t(`${vedette.prefixe}Titre`)}</Text>
                <Text style={s.vedetteRecord} numberOfLines={1}>{texteRecord(vedette)}</Text>
              </View>
              <View style={s.jouer}>
                <Text style={s.jouerTexte} numberOfLines={1}>{t('jeuJouer')}</Text>
              </View>
            </View>
          </Pressable>
        )}
        {rangees.length > 0 && <Text style={s.titreSection}>{t('jeuxTousLesJeux')}</Text>}
        {rangees.map((rangee) => (
          <View key={rangee[0].jeu} style={s.rangee}>
            {rangee.map((j) => (
              <Pressable
                key={j.jeu}
                onPress={() => lancer(j)}
                accessibilityRole="button"
                style={({ pressed }) => [s.tuile, pressed && s.appuye]}
              >
                <View style={[s.vignette, { aspectRatio: mesures.ratio, backgroundColor: j.couleur }]}>
                  <Image source={j.image} style={s.image} resizeMode="cover" />
                </View>
                <Text style={s.nomJeu} numberOfLines={2}>{t(`${j.prefixe}Titre`)}</Text>
                <Text style={s.recordJeu} numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8}>{texteRecord(j)}</Text>
              </Pressable>
            ))}
            {/* Dernière ligne incomplète : les cartes gardent leur largeur. */}
            {Array.from({ length: PAR_LIGNE - rangee.length }, (_, i) => <View key={`vide-${i}`} style={s.tuile} />)}
          </View>
        ))}

        {/* Réglages du son de tous les jeux */}
        <Text style={s.titreSection}>{t('jeuxSon')}</Text>
        <View style={s.reglages}>
          <View style={s.ligneReglage}>
            <Ionicons name="musical-notes" size={20} color={BRAND} />
            <Text style={s.libelle}>{t('jeuxSonMusique')}</Text>
            <Switch value={son.musique} onValueChange={(v) => basculer('musique', v)} trackColor={{ true: BRAND }} accessibilityLabel={t('jeuxSonMusique')} />
          </View>
          <View style={[s.ligneReglage, s.separateur]}>
            <Ionicons name="volume-high" size={20} color={BRAND} />
            <Text style={s.libelle}>{t('jeuxSonBruitages')}</Text>
            <Switch value={son.bruitages} onValueChange={(v) => basculer('bruitages', v)} trackColor={{ true: BRAND }} accessibilityLabel={t('jeuxSonBruitages')} />
          </View>
        </View>
        <Text style={s.intro}>{t('jeuxIntro')}</Text>
      </ScrollView>

      <Modal visible={details} animationType="slide" presentationStyle="pageSheet" onRequestClose={() => { if (!(Platform.OS === 'android' && retourClassementRef.current?.())) setDetails(false); }}>
        {/* Marges mesurées dans la fenêtre elle-même (feuille iPhone, plein écran Android). */}
        <SafeAreaProvider>
          <SafeAreaView edges={['bottom']} style={s.fenetre}>
            <ClassementMois etat={mois} onRecharger={() => chargerMois()} onFermer={() => setDetails(false)} onJouer={jouerDepuisClassement} records={records} retourRef={retourClassementRef} />
          </SafeAreaView>
        </SafeAreaProvider>
      </Modal>
    </View>
  );
}

function makeStyles(c, dark) {
  const m = couleursMenuJeux(c, dark);
  return StyleSheet.create({
    ecran: { flex: 1, backgroundColor: m.fond },
    entete: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 12, paddingBottom: 8 },
    titre: { flex: 1, fontSize: 22, fontWeight: '800', color: m.texte, textAlign: 'center' },
    // Tablette : les images ne s'étirent pas sur toute la largeur.
    contenu: { width: '100%', maxWidth: 672, alignSelf: 'center', paddingHorizontal: 16 },
    carte: { flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: m.fond, borderRadius: 18, paddingVertical: 11, paddingHorizontal: 12, marginBottom: 14, borderWidth: 1, borderColor: m.bord },
    pastille: { width: 42, height: 42, borderRadius: 21, alignItems: 'center', justifyContent: 'center' },
    nom: { fontSize: 16, fontWeight: '800', color: m.texte },
    texte: { fontSize: 13, lineHeight: 18, color: m.doux, marginTop: 1 },
    appuye: { opacity: 0.85 },
    image: { width: '100%', height: '100%' },
    vedette: { width: '100%', borderRadius: 22, overflow: 'hidden' },
    ombre: { position: 'absolute', left: 0, right: 0, bottom: 0, height: '60%' },
    vedetteBas: { position: 'absolute', left: 16, right: 14, bottom: 14, flexDirection: 'row', alignItems: 'flex-end', gap: 12 },
    vedetteNom: { color: '#FFFFFF', fontSize: 20, fontWeight: '800' },
    vedetteRecord: { color: '#FFFFFF', fontSize: 14, fontWeight: '600', marginTop: 1 },
    jouer: { backgroundColor: '#FFFFFF', borderRadius: 22, paddingVertical: 11, paddingHorizontal: 22 },
    jouerTexte: { color: '#111111', fontSize: 15, fontWeight: '800' },
    titreSection: { fontSize: 18, fontWeight: '800', color: m.texte, marginTop: 18, marginBottom: 12 },
    rangee: { flexDirection: 'row', gap: 12, marginBottom: 16 },
    tuile: { flex: 1 },
    vignette: { width: '100%', borderRadius: 20, overflow: 'hidden' },
    nomJeu: { color: m.texte, fontSize: 13, lineHeight: 17, fontWeight: '800', textAlign: 'center', marginTop: 7 },
    recordJeu: { color: m.doux, fontSize: 12, textAlign: 'center', marginTop: 2 },
    intro: { color: m.doux, fontSize: 13, lineHeight: 19, marginTop: 14, textAlign: 'center' },
    fenetre: { flex: 1, backgroundColor: m.fond },
    reglages: { borderRadius: 18, paddingHorizontal: 14, borderWidth: 1, borderColor: m.bord },
    ligneReglage: { flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 12 },
    separateur: { borderTopWidth: 1, borderTopColor: m.bord },
    libelle: { flex: 1, fontSize: 15, fontWeight: '600', color: m.texte },
  });
}
