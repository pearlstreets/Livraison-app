/**
 * Livreur Pearl Streets (le coureur) et policier du « Slalom urbain », vus de dos.
 *
 * Corps articulé en View, animé sur le fil d'interface (Reanimated) : cuisses
 * et tibias (genou), bras et avant-bras (coude), buste et tête. Vu de dos,
 * une jambe qui revient vers l'avant replie le tibia vers le haut (on voit
 * la semelle), un bras qui part en arrière laisse voir la main près de la
 * hanche : l'écrasement vertical (scaleY, négatif quand le tibia remonte)
 * rend cette profondeur. Poses : course (cycle selon la vitesse, léger
 * rebond et balancement), saut (jambes groupées, bras levés), roulade
 * baissée (corps en boule, sous la barre), trébuchement (bras qui battent).
 *
 * Tenue originale Pearl Streets : casquette orange, veste sombre à bandes
 * orange, gros sac de livraison orange en volume (dessus éclairé, petit
 * logo discret, bande réfléchissante), baskets orange.
 */
import React, {memo} from 'react';
import {View, Image, StyleSheet} from 'react-native';
import Animated, {useAnimatedStyle} from 'react-native-reanimated';
import {COULEURS_JEUX as C} from '../../utils/jeux/commun';
import {LOGO_PEARL} from '../jeux/FondJeu';
import {DUREE_POLICE} from '../../utils/jeux/slalom';
import {clamp, echelle} from './projection';
import {CACHE, poser} from './Decor';

const RU = 64; // px par mètre du dessin de base
const BW = 64;
const BH = 116; // 1,81 m, casquette comprise ; pieds en bas
const RAD = Math.PI / 180;

// Articulations (px du dessin de base). Gauche de l'écran = gauche du livreur (vu de dos).
const HANCHE_Y = 58;
const HANCHES = [26.5, 37.5];
const CUISSE = 31;
const TIBIA = 27; // pied compris
const L_CUISSE = 12;
const L_TIBIA = 10;
const EPAULE_Y = 27;
const EPAULES = [19, 45];
const BRAS = 21;
const AVANT_BRAS = 20; // main comprise
const L_BRAS = 9;
const L_AVANT_BRAS = 8;
const BAISSE = 52; // px : le buste descend dans la roulade (haut du corps sous 0,95 m)

const IMMOBILE = {transform: [{rotate: '0deg'}]};

function lerp(a, b, t) {
  'worklet';
  return a + (b - a) * t;
}

/** Pose commune : phase de course, part en l'air, baissé, trébuchement, rebond. */
function pose(m, dephase) {
  'worklet';
  const ph = m.t * m.cad + dephase;
  const bas = m.acc ? 1 : 0;
  const air = bas ? 0 : clamp((m.jy - m.sol - 0.05) / 0.35, 0, 1);
  const s = Math.sin(ph);
  return {
    ph,
    bas,
    air,
    treb: m.treb > 0 && !bas && air < 0.5,
    dy: bas ? BAISSE : lerp(2.2 * Math.cos(2 * ph), -2, air),
    dx: bas ? 0 : 1.2 * s * (1 - air),
    s,
  };
}

/** Segment suspendu à son point haut (px, py), tourné de rot degrés, écrasé de k. */
function segment(px, py, rot, k, w, h) {
  'worklet';
  return {transform: [{translateX: px - w / 2}, {translateY: py - h / 2}, {rotate: `${rot}deg`}, {scaleY: k}, {translateY: h / 2}]};
}

/** Jambe (cote +1 : gauche, -1 : droite) : hanche, angle et écrasement de la cuisse, genou, tibia. */
function jambe(m, dephase, cote) {
  'worklet';
  const P = pose(m, dephase);
  const p = P.ph + (cote > 0 ? 0 : Math.PI);
  const s = Math.sin(p);
  const c = Math.cos(p);
  // a : cuisse vers l'avant ; b : pliure du genou (forte quand la jambe revient).
  let a = lerp(30 * s, cote > 0 ? 60 : 45, P.air);
  let b = lerp(12 + 95 * Math.max(0, c), 95, P.air);
  let rot = lerp(cote * (3 - 2 * c), cote * 6, P.air);
  let kc = Math.cos(a * RAD);
  let kt = clamp(Math.cos((a - b) * RAD), -0.55, 1);
  let rt = rot - cote * 2;
  if (P.bas) {
    a = 0;
    b = 0;
    kc = 0.22;
    kt = -0.3;
    rot = cote * 25;
    rt = -cote * 10;
  }
  const hx = HANCHES[cote > 0 ? 0 : 1] + P.dx * 0.6;
  const hy = HANCHE_Y + (P.bas ? BAISSE - 8 : P.dy * 0.6);
  const lc = CUISSE * kc;
  return {hx, hy, rot, kc, gx: hx - lc * Math.sin(rot * RAD), gy: hy + lc * Math.cos(rot * RAD), rt, kt};
}

/** Bras (cote +1 : gauche, -1 : droite), opposé à la jambe du même côté. */
function bras(m, dephase, cote) {
  'worklet';
  const P = pose(m, dephase);
  const g = -36 * P.s * cote;
  let ku = 0.8 + 0.2 * Math.cos(g * RAD);
  let ru = cote * 10;
  let kf = Math.max(0.15, Math.cos((g + 85) * RAD));
  let rf = ru - cote * 22;
  ku = lerp(ku, 0.95, P.air);
  ru = lerp(ru, cote * 125, P.air);
  kf = lerp(kf, 0.8, P.air);
  rf = lerp(rf, cote * 150, P.air);
  if (P.treb) {
    ru = cote * (55 + 15 * Math.sin(m.t * 22));
    rf = ru + cote * 20;
    kf = 0.8;
  }
  if (P.bas) {
    ru = -cote * 15;
    ku = 0.7;
    rf = -cote * 70;
    kf = 0.7;
  }
  const ex = EPAULES[cote > 0 ? 0 : 1] + P.dx;
  const ey = EPAULE_Y + P.dy;
  const lu = BRAS * ku;
  return {ex, ey, ru, ku, cx: ex - lu * Math.sin(ru * RAD), cy: ey + lu * Math.cos(ru * RAD), rf, kf};
}

/** Visibilité du policier (0 : absent), selon les secondes de police restantes. */
function visPolice(m) {
  'worklet';
  const arrive = clamp((DUREE_POLICE - m.pol) / 1.4, 0, 1);
  const part = clamp(m.pol / 1.2, 0, 1);
  return m.pol > 0 ? arrive * part : 0;
}

/**
 * Corps articulé. `tenue` : couleurs ; `policier` : membres figés tant
 * qu'il est absent (aucune mise à jour) ; `casque` : casque booster.
 */
const Corps = memo(function Corps({monde, tenue, casque, dephase = 0, policier = false}) {
  const absent = m => {
    'worklet';
    return policier && visPolice(m) <= 0.01;
  };
  const cuisseG = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const j = jambe(m, dephase, 1);
    return segment(j.hx, j.hy, j.rot, j.kc, L_CUISSE, CUISSE);
  });
  const tibiaG = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const j = jambe(m, dephase, 1);
    return segment(j.gx, j.gy, j.rt, j.kt, L_TIBIA, TIBIA);
  });
  const cuisseD = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const j = jambe(m, dephase, -1);
    return segment(j.hx, j.hy, j.rot, j.kc, L_CUISSE, CUISSE);
  });
  const tibiaD = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const j = jambe(m, dephase, -1);
    return segment(j.gx, j.gy, j.rt, j.kt, L_TIBIA, TIBIA);
  });
  const brasG = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const b = bras(m, dephase, 1);
    return segment(b.ex, b.ey, b.ru, b.ku, L_BRAS, BRAS);
  });
  const avantBrasG = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const b = bras(m, dephase, 1);
    return segment(b.cx, b.cy, b.rf, b.kf, L_AVANT_BRAS, AVANT_BRAS);
  });
  const brasD = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const b = bras(m, dephase, -1);
    return segment(b.ex, b.ey, b.ru, b.ku, L_BRAS, BRAS);
  });
  const avantBrasD = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const b = bras(m, dephase, -1);
    return segment(b.cx, b.cy, b.rf, b.kf, L_AVANT_BRAS, AVANT_BRAS);
  });
  const buste = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const P = pose(m, dephase);
    return {transform: [{translateX: P.dx}, {translateY: P.dy}, {rotate: `${2 * P.s * (1 - P.air) * (1 - P.bas)}deg`}]};
  });
  const tete = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const P = pose(m, dephase);
    return {transform: [{translateX: P.dx * 1.1}, {translateY: P.dy + (P.bas ? 8 : 0)}]};
  });
  // Même mouvement pour le sac et la casquette (un style animé par vue).
  const busteSac = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const P = pose(m, dephase);
    return {transform: [{translateX: P.dx}, {translateY: P.dy}, {rotate: `${2 * P.s * (1 - P.air) * (1 - P.bas)}deg`}]};
  });
  const teteCasquette = useAnimatedStyle(() => {
    const m = monde.value;
    if (absent(m)) return IMMOBILE;
    const P = pose(m, dephase);
    return {transform: [{translateX: P.dx * 1.1}, {translateY: P.dy + (P.bas ? 8 : 0)}]};
  });
  const cuisse = [styles.segment, {width: L_CUISSE, height: CUISSE, backgroundColor: tenue.pantalon}];
  const tibia = [styles.segment, {width: L_TIBIA, height: TIBIA, backgroundColor: tenue.pantalon}];
  const brasStyle = [styles.segment, {width: L_BRAS, height: BRAS, backgroundColor: tenue.haut}];
  const avantBras = [styles.segment, {width: L_AVANT_BRAS, height: AVANT_BRAS, backgroundColor: tenue.haut}];
  const chaussure = (
    <View style={[styles.chaussure, {backgroundColor: tenue.chaussures}]}>
      <View style={styles.semelle} />
    </View>
  );
  const main = <View style={styles.main} />;
  return (
    <View style={styles.corps}>
      <Animated.View style={[cuisse, cuisseG]}>
        <View style={styles.ombreDroite} />
      </Animated.View>
      <Animated.View style={[cuisse, cuisseD]}>
        <View style={styles.ombreDroite} />
      </Animated.View>
      <Animated.View style={[tibia, tibiaG]}>{chaussure}</Animated.View>
      <Animated.View style={[tibia, tibiaD]}>{chaussure}</Animated.View>
      <Animated.View style={[styles.groupe, buste]}>
        <View style={[styles.torse, {backgroundColor: tenue.haut}]}>
          <View style={styles.torseOmbre} />
          {tenue.bandes && <View style={[styles.bandeVeste, {backgroundColor: tenue.bandes}]} />}
          {tenue.badge && <View style={[styles.badge, {backgroundColor: tenue.badge}]} />}
        </View>
        <View style={[styles.ceinture, {backgroundColor: tenue.pantalon}]} />
      </Animated.View>
      <Animated.View style={[brasStyle, brasG]}>
        {tenue.bandes && <View style={[styles.bandeBras, {backgroundColor: tenue.bandes}]} />}
      </Animated.View>
      <Animated.View style={[brasStyle, brasD]}>
        {tenue.bandes && <View style={[styles.bandeBras, {backgroundColor: tenue.bandes}]} />}
      </Animated.View>
      <Animated.View style={[avantBras, avantBrasG]}>{main}</Animated.View>
      <Animated.View style={[avantBras, avantBrasD]}>{main}</Animated.View>
      <Animated.View style={[styles.groupe, tete]}>
        <View style={styles.oreille} />
        <View style={[styles.oreille, styles.oreilleD]} />
        <View style={styles.tete}>
          <View style={[styles.cheveux, {backgroundColor: tenue.cheveux}]} />
        </View>
      </Animated.View>
      {tenue.sac && (
        <Animated.View style={[styles.groupe, busteSac]}>
          <View style={[styles.sacDessus, {borderBottomColor: tenue.sacDessus}]} />
          <View style={[styles.sac, {backgroundColor: tenue.sac}]}>
            <View style={styles.sacOmbre} />
            <View style={styles.sacCouture} />
            <View style={styles.plaqueSac}>
              <Image source={LOGO_PEARL} style={styles.logoSac} resizeMode="contain" />
            </View>
            <View style={styles.reflechissant} />
          </View>
          <View style={[styles.sangle, {left: 18}]} />
          <View style={[styles.sangle, {right: 18}]} />
        </Animated.View>
      )}
      <Animated.View style={[styles.groupe, teteCasquette]}>
        <View style={[styles.casquette, {backgroundColor: tenue.casquette}]}>
          <View style={styles.casquetteOmbre} />
          <View style={styles.bouton} />
          {tenue.sac && <View style={styles.ouvertureCasquette} />}
        </View>
        {casque && <View style={styles.casqueBooster} />}
      </Animated.View>
    </View>
  );
});

// Livreur Pearl : veste sombre à bandes orange, casquette, sac isotherme et baskets orange.
const ORANGE_PEARL = '#FF6A13';
const TENUE_CLIENT = {
  haut: '#232A3B',
  bandes: ORANGE_PEARL,
  pantalon: '#2A3142',
  chaussures: ORANGE_PEARL,
  cheveux: '#3B2A1E',
  casquette: ORANGE_PEARL,
  sac: ORANGE_PEARL,
  sacDessus: '#FF9A5C',
};
const TENUE_POLICIER = {
  haut: '#2B3A67',
  pantalon: '#1F2A4F',
  chaussures: '#30334F',
  cheveux: '#2B2A2E',
  casquette: '#22305A',
  badge: '#F2B705',
};

/** Coureur (le livreur), vu de dos, avec son ombre (au sol ou sur le toit sous lui). */
export const Coureur = memo(function Coureur({geo, monde, casque}) {
  const ombre = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const s = g.f / g.recul;
    const haut = clamp(1 - (m.jy - m.sol) / 3, 0.35, 1);
    return {
      opacity: 0.32 * haut,
      transform: poser(g.cx + (m.jx - 0.08) * s, g.hy + (g.camH - m.sol) * s + 0.12 * s, (s * 0.95 * haut) / 40, (s * 0.32) / 12, 40, 12),
    };
  });
  const corps = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const s = g.f / g.recul;
    const k = s / RU;
    return {
      opacity: m.inv > 0 ? 0.55 + 0.45 * Math.cos(m.t * 40) : 1,
      transform: [
        {translateX: g.cx + m.jx * s - BW / 2},
        {translateY: g.hy + (g.camH - m.jy) * s - BH / 2 - (k * BH) / 2},
        {scaleX: k},
        {scaleY: k},
        {rotate: `${m.tilt}deg`},
      ],
    };
  });
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.ombre, ombre]} />
      <Animated.View pointerEvents="none" style={[styles.coureur, corps]}>
        <Corps monde={monde} tenue={TENUE_CLIENT} casque={casque} />
      </Animated.View>
    </>
  );
});

const GYRO_FIGE = {backgroundColor: '#FF3B30'};

/**
 * Policier à ses trousses : apparaît derrière le coureur au premier choc,
 * rattrape pendant la poursuite (gyrophare), puis s'éloigne et disparaît.
 */
export const Policier = memo(function Policier({geo, monde}) {
  const poursuite = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const vis = visPolice(m);
    if (vis <= 0.01) return CACHE;
    const zr = -2.4 - 3.2 * (1 - vis);
    const s = echelle(g, zr);
    if (!s) return CACHE;
    const k = s / RU;
    return {
      opacity: vis,
      transform: poser(g.cx + m.jxp * s, g.hy + g.camH * s, k, k, BW, BH),
    };
  });
  const gyro = useAnimatedStyle(() => {
    if (visPolice(monde.value) <= 0.01) return GYRO_FIGE;
    return {backgroundColor: Math.sin(monde.value.t * 16) > 0 ? '#FF3B30' : '#2F80ED'};
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.coureur, poursuite]}>
      <Corps monde={monde} tenue={TENUE_POLICIER} casque={false} dephase={1.2} policier />
      <Animated.View style={[styles.gyrophare, gyro]} />
    </Animated.View>
  );
});

const styles = StyleSheet.create({
  coureur: {position: 'absolute', left: 0, top: 0, width: BW, height: BH},
  corps: {position: 'absolute', left: 0, top: 0, width: BW, height: BH},
  ombre: {position: 'absolute', left: 0, top: 0, width: 40, height: 12, borderRadius: 6, backgroundColor: '#14162A'},
  segment: {position: 'absolute', left: 0, top: 0, borderRadius: 5, overflow: 'hidden'},
  ombreDroite: {position: 'absolute', right: 0, top: 0, bottom: 0, width: '35%', backgroundColor: 'rgba(0,0,0,0.22)'},
  chaussure: {position: 'absolute', left: -1, right: -1, bottom: 0, height: 9, borderRadius: 4, overflow: 'hidden'},
  semelle: {position: 'absolute', left: 0, right: 0, bottom: 0, height: 3, backgroundColor: '#F4F2EE'},
  main: {position: 'absolute', left: 0, right: 0, bottom: 0, height: 7, borderRadius: 4, backgroundColor: '#E7B48C'},
  groupe: {position: 'absolute', left: 0, top: 0, width: BW, height: BH},
  torse: {
    position: 'absolute',
    left: 17,
    top: 22,
    width: 30,
    height: 40,
    borderTopLeftRadius: 12,
    borderTopRightRadius: 12,
    borderBottomLeftRadius: 6,
    borderBottomRightRadius: 6,
    overflow: 'hidden',
  },
  torseOmbre: {position: 'absolute', left: 0, top: 0, bottom: 0, width: '30%', backgroundColor: 'rgba(0,0,0,0.2)'},
  bandeVeste: {position: 'absolute', left: 0, right: 0, bottom: 7, height: 3},
  badge: {position: 'absolute', left: 9, top: 6, width: 12, height: 3, borderRadius: 1},
  ceinture: {position: 'absolute', left: 20, top: 58, width: 24, height: 6, borderRadius: 3},
  bandeBras: {position: 'absolute', left: 0, right: 0, top: '55%', height: 2.5},
  oreille: {position: 'absolute', left: 21, top: 10, width: 4, height: 7, borderRadius: 2, backgroundColor: '#E7B48C'},
  oreilleD: {left: 39},
  tete: {position: 'absolute', left: 22.5, top: 2.5, width: 19, height: 19, borderRadius: 10, backgroundColor: '#F1C7A0', overflow: 'hidden'},
  cheveux: {position: 'absolute', left: 0, right: 0, top: 0, height: 15, borderBottomLeftRadius: 7, borderBottomRightRadius: 7},
  sacDessus: {
    position: 'absolute',
    left: 16,
    top: 17,
    width: 32,
    height: 0,
    borderBottomWidth: 7,
    borderLeftWidth: 3,
    borderRightWidth: 3,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
  },
  sac: {position: 'absolute', left: 16, top: 24, width: 32, height: 33, borderRadius: 4, overflow: 'hidden', borderWidth: 1, borderColor: '#D9560B'},
  sacOmbre: {position: 'absolute', left: 0, top: 0, bottom: 0, width: 6, backgroundColor: 'rgba(0,0,0,0.16)'},
  sacCouture: {position: 'absolute', left: 2, right: 2, top: 3, height: 1, backgroundColor: 'rgba(255,255,255,0.45)'},
  plaqueSac: {
    position: 'absolute',
    left: 6,
    right: 6,
    top: 7,
    height: 9,
    borderRadius: 2,
    backgroundColor: 'rgba(255,255,255,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoSac: {width: 18, height: 8},
  reflechissant: {position: 'absolute', left: 0, right: 0, top: 21, height: 3, backgroundColor: '#E9ECF2', opacity: 0.85},
  sangle: {position: 'absolute', top: 54, width: 3, height: 6, backgroundColor: '#1A1F2C'},
  casquette: {position: 'absolute', left: 21, top: 0, width: 22, height: 11, borderTopLeftRadius: 11, borderTopRightRadius: 11, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, overflow: 'hidden'},
  casquetteOmbre: {position: 'absolute', left: 0, top: 0, bottom: 0, width: 6, backgroundColor: 'rgba(0,0,0,0.16)'},
  bouton: {position: 'absolute', left: 9.5, top: 0, width: 3, height: 2, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.8)'},
  ouvertureCasquette: {position: 'absolute', left: 7, bottom: 0, width: 8, height: 4, borderTopLeftRadius: 4, borderTopRightRadius: 4, backgroundColor: '#3B2A1E'},
  casqueBooster: {position: 'absolute', left: 19, top: -2, width: 26, height: 15, borderTopLeftRadius: 13, borderTopRightRadius: 13, backgroundColor: C.or, borderWidth: 2, borderColor: '#FFFFFF'},
  gyrophare: {position: 'absolute', left: BW / 2 - 6, top: -7, width: 12, height: 6, borderRadius: 3, borderWidth: 1, borderColor: '#FFFFFF'},
});
