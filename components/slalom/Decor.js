/**
 * Décor 3D du « Slalom urbain » : ciel, rue, voies de tram, façades en relief
 * et tout ce qui défile, selon le quartier (commerçant, port, parc, nuit
 * néon ; un nouveau tous les 1 km, voir quartierPour dans utils/jeux/slalom.js).
 *
 * Deux sortes de dessins :
 * - Couches fixes (une par quartier) : ciel en dégradé, silhouette de la
 *   ville au loin, trottoirs, chaussée en dégradé, rails des trois voies,
 *   murs des façades avec soubassement, corniches et bandeaux. Tout ce qui
 *   est parallèle à la rue fuit vers le point de fuite : dessiné une fois en
 *   View (triangles déformés, dégradés natifs ; pas de react-native-svg dans
 *   l'app livreur), jamais redessiné. Seule leur opacité change (fondu de
 *   quartier).
 * - Éléments recyclés (tirets, joints, lampadaires, devantures, arbres,
 *   conteneurs, enseignes) : posés à chaque image sur le fil d'interface
 *   selon la seule distance parcourue. Les devantures d'un quartier ne sont
 *   montées que quand ce quartier est en vue (prop `quartiers`).
 *
 * Brume : voile rond de la couleur de l'horizon, posé au-dessus des objets
 * autour du point de fuite, qui éclaircit seulement ce qui est très loin
 * (composant Brume) ; les façades proches ne sont jamais voilées.
 */
import React, {memo} from 'react';
import {View, StyleSheet} from 'react-native';
import Animated, {useAnimatedStyle} from 'react-native-reanimated';
import {PlaqueLogo, mesurePlaque, OPACITE_LOGO_DISCRET} from '../jeux/FondJeu';
import {LARGEUR_VOIE, VOIES, LONGUEUR_QUARTIER, QUARTIERS} from '../../utils/jeux/slalom';
import {BASE, affine, echelle, visibilite, paraMur, quadVertical, opaciteQuartier, quartierA, para3} from './projection';

export const U = 40; // px par mètre des dessins de base (mis à l'échelle ensuite)
export const DEMI_ROUTE = (VOIES * LARGEUR_VOIE) / 2;
const BORDURE = 0.18;
export const FACADE = 6.4; // m : façades à cette distance de l'axe
const H_FACADE = 15;
const H_HAIE = 1.4;
const NB_Q = QUARTIERS.length;
const COUPE = 1.2; // m devant la caméra : les murs fixes s'arrêtent là

// Couleurs de chaque quartier (index de QUARTIERS).
export const PALETTES = [
  {
    // Rue commerçante, plein jour.
    cielHaut: '#4EA8E8',
    cielBas: '#DDF0FA',
    astre: '#FFF4C8',
    ville: '#B4C6DC',
    villeOmbre: '#9DB1CB',
    murG: '#E3C29C',
    murD: '#EFD8BA',
    corniche: '#FFF7EC',
    ombre: '#A88566',
    socle: '#7E604A',
    trottoir: '#D8CFC2',
    route: '#4F5468',
    routeLoin: '#9AA2B8',
    bordure: '#F2EFEA',
    rail: '#D3D8E2',
    brume: '#E2F0F8',
  },
  {
    // Le port, fin d'après-midi dorée.
    cielHaut: '#5A72C6',
    cielBas: '#FBCB8E',
    astre: '#FFE2A8',
    ville: '#7C6E8E',
    villeOmbre: '#5F5473',
    murG: '#9A4A35',
    murD: '#3E6A88',
    corniche: '#D9D2C4',
    ombre: '#4E2A20',
    socle: '#43434F',
    trottoir: '#BEB6AA',
    route: '#474B5E',
    routeLoin: '#A3999D',
    bordure: '#E8DFC9',
    rail: '#E0D2BD',
    brume: '#F3D6B2',
  },
  {
    // Le parc, ciel clair, haies et pelouses.
    cielHaut: '#3FA1EC',
    cielBas: '#E6F8EF',
    astre: '#FFFBE0',
    ville: '#7DB98A',
    villeOmbre: '#5E9E6E',
    murG: '#2E7A42',
    murD: '#3A8B4F',
    corniche: '#5DAF6E',
    ombre: '#1C5A2E',
    socle: '#6B4A2E',
    trottoir: '#D6CDBC',
    route: '#525869',
    routeLoin: '#A3B4B0',
    bordure: '#EFEDE6',
    rail: '#D3D8E2',
    brume: '#E0F2EA',
    pelouse: '#5DAE5A',
    pelouseLoin: '#9CCB8E',
  },
  {
    // Nuit néon.
    cielHaut: '#060A24',
    cielBas: '#3A2567',
    astre: '#ECEAFF',
    ville: '#191736',
    villeOmbre: '#100F26',
    murG: '#22203C',
    murD: '#2A2847',
    corniche: '#3F3B66',
    ombre: '#100F22',
    socle: '#15142A',
    trottoir: '#323350',
    route: '#1B1E31',
    routeLoin: '#4A3E78',
    bordure: '#565880',
    rail: '#9AA2DA',
    brume: '#2B2356',
  },
];

// Objets de style constants : renvoyer toujours le même objet évite toute
// mise à jour native (Reanimated compare les styles par référence).
export const CACHE = {opacity: 0, transform: [{translateX: -9999}]};
const OPAQUE = {opacity: 1};
const INVISIBLE = {opacity: 0};

function modulo(a, n) {
  'worklet';
  const m = a % n;
  return m < 0 ? m + n : m;
}

/** Position recyclée d'un élément de décor : de -derriere à n * periode - derriere. */
export function emplacement(j, periode, n, d, derriere) {
  'worklet';
  return modulo(j * periode - d, n * periode) - derriere;
}

/**
 * Transformations pour poser le bas-centre d'une View de base (bw x bh px)
 * au point écran (px, py), avec les échelles kx, ky.
 */
export function poser(px, py, kx, ky, bw, bh) {
  'worklet';
  return [{translateX: px - bw / 2}, {translateY: py - bh / 2 - (ky * bh) / 2}, {scaleX: kx}, {scaleY: ky}];
}

// Couches fixes ----------------------------------------------------------

/** Petit générateur déterministe pour les silhouettes au loin. */
function suite(graine) {
  let a = graine;
  return () => {
    a = (a * 9301 + 49297) % 233280;
    return a / 233280;
  };
}

/** Couleur #RRGGBB avec une opacité (rgba), pour les dégradés. */
function rgba(hex, a) {
  const n = parseInt(hex.slice(1, 7), 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/** Mélange de deux couleurs #RRGGBB (k = 0 : a, k = 1 : b). */
function melange(a, b, k) {
  const na = parseInt(a.slice(1, 7), 16);
  const nb = parseInt(b.slice(1, 7), 16);
  const canal = s => Math.round(((na >> s) & 255) * (1 - k) + ((nb >> s) & 255) * k);
  return `rgb(${canal(16)},${canal(8)},${canal(0)})`;
}

/**
 * Triangle plein fixe par trois points de l'écran (sans react-native-svg,
 * absent de l'app livreur) : triangle de base (bordure basse d'une View vide)
 * déformé par `affine`. p0 va sur le coin (0, 0) de la forme de base, p1 sur
 * (0, BASE), p2 sur (BASE, BASE).
 */
function Tri({p0, p1, p2, c}) {
  const t = affine(false, p0[0], p0[1], p1[0], p1[1], p2[0], p2[1]);
  if (!t) return null;
  return <View pointerEvents="none" style={[styles.triangle, {borderBottomColor: c, transform: t}]} />;
}

/** Rectangle plein fixe (silhouette de la ville). */
function Bloc({x, y, l, h, c, o}) {
  return <View pointerEvents="none" style={[styles.bloc, {left: x, top: y, width: l, height: h, backgroundColor: c}, o != null && {opacity: o}]} />;
}

const MAX_FENETRES = 160; // fenêtres allumées des tours (une View chacune)

/**
 * Silhouette de la ville au bout de la rue, selon le quartier : rectangles
 * (immeubles, grues) et bosses (collines du parc), en View.
 */
function silhouette(q, W, hy, couleur) {
  const h = suite(17 + q * 31);
  const formes = [];
  if (q === 2) {
    // Parc : collines et cimes d'arbres (bosse = disque écrasé posé sur un pied).
    for (let x = 0, k = 0; x <= W; x += 18 + h() * 14, k += 1) {
      const r = 10 + h() * 14;
      formes.push(<Bloc key={`p${k}`} x={x} y={hy - r * 0.6} l={2 * r} h={r * 0.6 + 1} c={couleur} />);
      formes.push(
        <View
          key={`b${k}`}
          pointerEvents="none"
          style={[styles.bloc, {left: x, top: hy - 1.6 * r, width: 2 * r, height: 2 * r, borderRadius: r, backgroundColor: couleur, transform: [{scaleY: 0.55}]}]}
        />,
      );
    }
    return formes;
  }
  let x = 0;
  let n = 0;
  let nf = 0;
  while (x < W) {
    const l = q === 3 ? 14 + h() * 22 : 16 + h() * 26;
    const haut = q === 3 ? 26 + h() * 70 : q === 1 ? 10 + h() * 22 : 14 + h() * 34;
    formes.push(<Bloc key={`i${n}`} x={x} y={hy - haut} l={l + 0.5} h={haut + 1} c={couleur} />);
    if (q === 3) {
      // Fenêtres allumées des tours.
      for (let fy = hy - haut + 5; fy < hy - 4; fy += 7) {
        for (let fx = x + 3; fx < x + l - 3; fx += 6) {
          if (h() < 0.42 && nf < MAX_FENETRES) {
            formes.push(<Bloc key={`f${nf}`} x={fx} y={fy} l={2.4} h={3} c="#FFD27A" o={0.8} />);
            nf += 1;
          }
        }
      }
    }
    x += l;
    n += 1;
  }
  if (q === 1) {
    // Grues du port : mât, flèche, contre-flèche, câble.
    [0.18, 0.72].forEach((f, k) => {
      const gx = W * f;
      const gh = 62 + k * 14;
      formes.push(<Bloc key={`gm${k}`} x={gx} y={hy - gh} l={4} h={gh} c={couleur} />);
      formes.push(<Bloc key={`gf${k}`} x={gx + 4} y={hy - gh} l={48} h={3} c={couleur} />);
      formes.push(<Bloc key={`gc${k}`} x={gx - 14} y={hy - gh} l={18} h={3} c={couleur} />);
      formes.push(<Bloc key={`gl${k}`} x={gx + 40} y={hy - gh + 3} l={1} h={19} c={couleur} />);
    });
  }
  return formes;
}

const ETAPES_ROUTE = 8; // bandes du dégradé de la chaussée (triangles emboîtés)

/**
 * Couche fixe d'un quartier : ciel, ville au loin, sol, chaussée, rails,
 * murs et leurs bandeaux. Dessinée une fois par taille d'écran, en View :
 * dégradés en `experimental_backgroundImage` (nouvelle architecture), formes
 * vers le point de fuite en triangles déformés.
 */
const CoucheFixe = memo(function CoucheFixe({g, q, bandeaux}) {
  const P = PALETTES[q];
  const {W, H, cx, hy, camH} = g;
  const sB = (H - hy) / camH; // échelle au bas de l'écran (sol)
  const xs = X => cx + X * sB;
  const sN = g.f / COUPE; // échelle des murs, coupés à COUPE m de la caméra
  const pt = (X, Y) => [cx + X * sN, hy + (camH - Y) * sN];
  const V = [cx, hy];
  // Triangle du point de fuite au bas de l'écran, de X1 à X2 (chaussée, rails).
  const coin = (k, X1, X2, c) => <Tri key={k} p0={V} p1={[xs(X1), H]} p2={[xs(X2), H]} c={c} />;
  const parc = q === 2;
  const hMur = parc ? H_HAIE : Math.max(H_FACADE, camH + 3);
  // Bandeaux horizontaux d'un mur (corniches, soubassement) : fins triangles vers le point de fuite.
  const bande = (k, cote, y1, y2, c) => <Tri key={k} p0={V} p1={pt(cote * FACADE, y2)} p2={pt(cote * FACADE, y1)} c={c} />;
  const BANDEAUX = [
    [7.0, 7.35, P.corniche],
    [6.85, 7.0, P.ombre],
    [10.8, 11.05, P.corniche],
    [13.8, 15.2, P.corniche],
    [13.6, 13.8, P.ombre],
  ];
  if (bandeaux) {
    // Par-dessus les devantures : soubassement et corniches couvrent leurs bords.
    if (parc) return null;
    return (
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        {[-1, 1].map(cote => [
          bande(`s${cote}`, cote, 0, 0.8, P.socle),
          ...BANDEAUX.map(([a, b, c], k) => bande(`b${cote}${k}`, cote, a, b, c)),
        ])}
      </View>
    );
  }
  const murs = [-1, 1].map(cote => {
    const fond = cote < 0 ? P.murG : P.murD;
    const elements = [<Tri key={`m${cote}`} p0={V} p1={pt(cote * FACADE, hMur)} p2={pt(cote * FACADE, 0)} c={fond} />];
    if (parc) {
      elements.push(bande(`h${cote}`, cote, hMur - 0.25, hMur, P.corniche));
      elements.push(bande(`s${cote}`, cote, 0, 0.3, P.ombre));
    } else {
      elements.push(bande(`s${cote}`, cote, 0, 0.8, P.socle));
      BANDEAUX.forEach(([a, b, c], k) => elements.push(bande(`b${cote}${k}`, cote, a, b, c)));
    }
    return elements;
  });
  const rails = [];
  for (let v = 0; v < VOIES; v += 1) {
    const X = (v - 1) * LARGEUR_VOIE;
    [-0.72, 0.72].forEach((r, k) => {
      rails.push(coin(`g${v}${k}`, X + r - 0.07, X + r + 0.07, 'rgba(10,12,24,0.35)'));
      rails.push(coin(`r${v}${k}`, X + r - 0.025, X + r + 0.035, P.rail));
    });
  }
  // Chaussée en dégradé : du gris clair au loin au gris de la rue (35 % de la
  // hauteur du sol), en triangles emboîtés du plus grand au plus petit.
  const route = [coin('route', -DEMI_ROUTE, DEMI_ROUTE, P.route)];
  for (let i = ETAPES_ROUTE; i >= 1; i -= 1) {
    const f = (0.35 * i) / ETAPES_ROUTE;
    const y = hy + (H - hy) * f;
    const s = (y - hy) / camH;
    route.push(<Tri key={`rl${i}`} p0={V} p1={[cx - DEMI_ROUTE * s, y]} p2={[cx + DEMI_ROUTE * s, y]} c={melange(P.routeLoin, P.route, (i - 1) / ETAPES_ROUTE)} />);
  }
  const solHaut = parc ? P.pelouseLoin : P.brume;
  const solBas = parc ? P.pelouse : P.trottoir;
  return (
    <View pointerEvents="none" style={[StyleSheet.absoluteFill, styles.couche]}>
      <View
        style={[
          styles.bloc,
          {left: 0, top: 0, width: W, height: hy + 2, backgroundColor: P.cielBas},
          {experimental_backgroundImage: `linear-gradient(to bottom, ${P.cielHaut} 0%, ${P.cielBas} 100%)`},
        ]}
      >
        {/* Halo du soleil (ou de la lune), coupé à l'horizon. */}
        <View
          style={[
            styles.bloc,
            {left: W * 0.72 - hy * 0.45, top: hy * 0.32 - hy * 0.45, width: hy * 0.9, height: hy * 0.9},
            {experimental_backgroundImage: `radial-gradient(circle closest-side, ${rgba(P.astre, 0.95)} 0%, ${rgba(P.astre, 0.75)} 18%, ${rgba(P.astre, 0)} 100%)`},
          ]}
        />
      </View>
      {q === 3 && <View style={[styles.bloc, {left: W * 0.72 - 9, top: hy * 0.32 - 9, width: 18, height: 18, borderRadius: 9, backgroundColor: P.astre}]} />}
      {silhouette(q, W, hy + 1, P.ville)}
      <View
        style={[
          styles.bloc,
          {left: 0, top: hy, width: W, height: H - hy, backgroundColor: solBas},
          {experimental_backgroundImage: `linear-gradient(to bottom, ${solHaut} 0%, ${solBas} 30%, ${solBas} 100%)`},
        ]}
      />
      {parc && coin('trottoir', -DEMI_ROUTE - 1.6, DEMI_ROUTE + 1.6, P.trottoir)}
      {coin('bordure', -DEMI_ROUTE - BORDURE, DEMI_ROUTE + BORDURE, P.bordure)}
      {route}
      {rails}
      {murs}
    </View>
  );
});

/** Fondu de la couche fixe du quartier q selon la distance. */
const Couche = memo(function Couche({g, q, monde, bandeaux = false}) {
  const style = useAnimatedStyle(() => {
    const o = opaciteQuartier(q, monde.value.d, LONGUEUR_QUARTIER, NB_Q);
    return o >= 1 ? OPAQUE : o <= 0 ? INVISIBLE : {opacity: o};
  });
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, style]}>
      <CoucheFixe g={g} q={q} bandeaux={bandeaux} />
    </Animated.View>
  );
});

/**
 * Brume : voile rond de la couleur de l'horizon centré sur le point de fuite,
 * au-dessus des objets : il éclaircit le fond de la rue (là où les objets
 * apparaissent) et s'efface bien avant les façades proches (un quartier par
 * couche, en fondu).
 */
// Rayon du voile (part du petit côté de la zone de jeu) : à cette distance du
// point de fuite, une façade est à ~18 m devant le livreur et n'est plus voilée.
const RAYON_BRUME = 0.24;
const BrumeQuartier = memo(function BrumeQuartier({g, q, monde}) {
  const style = useAnimatedStyle(() => {
    const o = opaciteQuartier(q, monde.value.d, LONGUEUR_QUARTIER, NB_Q);
    return o >= 1 ? OPAQUE : o <= 0 ? INVISIBLE : {opacity: o};
  });
  const r = Math.round(Math.min(g.W, g.H) * RAYON_BRUME);
  const c = PALETTES[q].brume;
  const degrade = `radial-gradient(circle closest-side, ${rgba(c, 0.9)} 0%, ${rgba(c, 0.65)} 30%, ${rgba(c, 0.22)} 65%, ${rgba(c, 0)} 100%)`;
  return (
    <Animated.View pointerEvents="none" style={[styles.brume, {left: g.cx - r, top: g.hy - r, width: 2 * r, height: 2 * r}, style]}>
      <View style={[StyleSheet.absoluteFill, {experimental_backgroundImage: degrade}]} />
    </Animated.View>
  );
});

export const Brume = memo(function Brume({g, monde}) {
  return (
    <>
      {QUARTIERS.map((_, q) => (
        <BrumeQuartier key={q} g={g} q={q} monde={monde} />
      ))}
    </>
  );
});

// Éléments recyclés communs ---------------------------------------------

/** Tiret blanc entre deux voies (segment de zr à zr + 2,6 m). */
const Tiret = memo(function Tiret({geo, monde, X, j}) {
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const zr = emplacement(j, 8, 12, monde.value.d, 8);
    const vis = visibilite(zr);
    if (vis <= 0) return CACHE;
    const zr2 = zr + 2.6;
    const s1 = echelle(g, Math.max(zr, -g.recul + 1));
    const s2 = echelle(g, zr2);
    if (!s1 || !s2) return CACHE;
    const x1 = g.cx + X * s1;
    const y1 = g.hy + g.camH * s1;
    const x2 = g.cx + X * s2;
    const y2 = g.hy + g.camH * s2;
    const dx = x1 - x2;
    const dy = y1 - y2;
    const long = Math.sqrt(dx * dx + dy * dy);
    const large = 0.12 * (s1 + s2) * 0.5;
    return {
      opacity: vis * 0.75,
      transform: [
        {translateX: (x1 + x2) / 2 - 5},
        {translateY: (y1 + y2) / 2 - 50},
        {rotate: `${-Math.atan2(dx, dy)}rad`},
        {scaleX: large / 10},
        {scaleY: long / 100},
      ],
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.tiret, style]} />;
});

/** Joint en travers de la rue et des trottoirs : donne la vitesse. */
const Joint = memo(function Joint({geo, monde, j}) {
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const zr = emplacement(j, 4, 22, monde.value.d, 8);
    const vis = visibilite(zr);
    if (vis <= 0) return CACHE;
    const s = echelle(g, zr);
    if (!s) return CACHE;
    return {
      opacity: vis,
      transform: [
        {translateX: g.cx - 50},
        {translateY: g.hy + g.camH * s - 0.5},
        {scaleX: (2 * FACADE * s) / 100},
        {scaleY: Math.max(1, 0.06 * s)},
      ],
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.joint, style]} />;
});

/** Lampadaire au bord du trottoir, halo allumé (plus visible la nuit). */
const Lampadaire = memo(function Lampadaire({geo, monde, cote, j}) {
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const zr = emplacement(j, 22, 5, monde.value.d, 8) + (cote > 0 ? 0 : 11);
    const vis = visibilite(zr);
    if (vis <= 0) return CACHE;
    const s = echelle(g, zr);
    if (!s) return CACHE;
    const k = s / U;
    return {
      opacity: vis,
      transform: poser(g.cx + cote * (DEMI_ROUTE + 0.9) * s, g.hy + g.camH * s, -cote * k, k, 2 * U, 5 * U),
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.lampadaire, style]}>
      <View style={styles.lampeHalo} />
      <View style={styles.lampeBras} />
      <View style={styles.lampeTete} />
      <View style={styles.lampeMat} />
      <View style={styles.lampeMatOmbre} />
      <View style={styles.lampeSocle} />
    </Animated.View>
  );
});

/** Passage piéton en travers de la rue (bandes blanches). */
const Zebra = memo(function Zebra({geo, monde, j}) {
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const zr = emplacement(j, 70, 2, monde.value.d, 8) + 20;
    const vis = visibilite(zr);
    if (vis <= 0) return CACHE;
    const s1 = echelle(g, zr);
    const s2 = echelle(g, zr + 3);
    if (!s1 || !s2) return CACHE;
    const y1 = g.hy + g.camH * s1;
    const y2 = g.hy + g.camH * s2;
    const sm = (s1 + s2) / 2;
    return {
      opacity: vis * 0.9,
      transform: [
        {translateX: g.cx - 50},
        {translateY: (y1 + y2) / 2 - 50},
        {scaleX: (2 * DEMI_ROUTE * sm) / 100},
        {scaleY: Math.max(2, y1 - y2) / 100},
      ],
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.zebra, style]}>
      {[0, 1, 2, 3, 4, 5, 6, 7, 8].map(k => (
        <View key={k} style={[styles.zebraBande, k % 2 === 1 && styles.transparent]} />
      ))}
    </Animated.View>
  );
});

const ENSEIGNE_M = 1.1; // m de large (petite, discrète)
const ENSEIGNE_OPACITE = 0.45;
const ENSEIGNE_BW = 200; // px du dessin de base
const ENSEIGNE_PLAQUE = mesurePlaque((ENSEIGNE_BW - 8) / 1.82).h;
const ENSEIGNE_BH = ENSEIGNE_PLAQUE + 16;

/** Petite enseigne drapeau translucide au logo, accrochée à une façade (pas au parc). */
const Enseigne = memo(function Enseigne({geo, monde, cote, j}) {
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = emplacement(j, 52, 2, m.d, 8) + (cote > 0 ? 6 : 32);
    if (quartierA(m.d + zr, LONGUEUR_QUARTIER, NB_Q) === 2) return CACHE;
    const vis = visibilite(zr);
    if (vis <= 0) return CACHE;
    const s = echelle(g, zr);
    if (!s) return CACHE;
    const k = (s * ENSEIGNE_M) / ENSEIGNE_BW;
    return {
      opacity: vis * ENSEIGNE_OPACITE,
      transform: poser(g.cx + cote * (FACADE - 1.5) * s, g.hy + (g.camH - 3.9) * s, k, k, ENSEIGNE_BW, ENSEIGNE_BH),
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.enseigne, style]}>
      <View style={[styles.potence, cote > 0 ? {right: -24} : {left: -24}]} />
      <View style={styles.chaines}>
        <View style={styles.chaine} />
        <View style={styles.chaine} />
      </View>
      <PlaqueLogo hauteur={ENSEIGNE_PLAQUE} />
    </Animated.View>
  );
});

/**
 * Petit panneau du logo au bout de la rue, translucide : posé dans le ciel
 * visible entre les deux façades, sur un mât.
 */
function PanneauLoin({g}) {
  const s = g.f / COUPE;
  const x = FACADE * s;
  const yHaut = (g.camH - Math.max(H_FACADE, g.camH + 3)) * s;
  const yBas = Math.round(g.hy * 0.45);
  const ciel = (2 * x * (g.hy - yBas)) / -yHaut;
  const l = Math.min(ciel * 0.94, g.W * 0.17);
  const h = Math.max(24, Math.min((l - 8) / 1.82, yBas - 6));
  const m = mesurePlaque(h);
  return (
    <View pointerEvents="none" style={[styles.panneauLoin, {top: yBas - m.h, height: g.hy - yBas + m.h, opacity: OPACITE_LOGO_DISCRET}]}>
      <View style={[styles.mat, {top: m.h, height: g.hy - yBas}]} />
      <PlaqueLogo hauteur={m.h} />
    </View>
  );
}

// Éléments propres à chaque quartier ------------------------------------

const PERIODE_BAIE = 3.0; // m entre deux devantures
const LONG_BAIE = 2.7; // m de devanture (l'écart laisse voir le pilastre du mur)
const NB_BAIES = 27;

// Une baie couvre le mur de BAIE_BAS à BAIE_HAUT ; son dessin de base fait
// BASE x BASE px (1 px = M_PX m en hauteur).
const BAIE_BAS = 0.4;
const BAIE_HAUT = 13.9;
const M_PX = (BAIE_HAUT - BAIE_BAS) / BASE;
// Détails (fenêtres, vitrines) posés seulement si la baie fait au moins
// cette hauteur à l'écran (px) : au loin, le mur seul suffit.
const DETAIL_MIN_PX = 16;

/**
 * Pièce d'une baie de façade du quartier q, cachée hors de son quartier :
 * - 'murP' / 'murT' : le mur entier en vrai trapèze (parallélogramme et
 *   triangle, bords haut et bas exacts vers le point de fuite) ;
 * - 'bande' : une tranche horizontale du dessin de base (de `haut` sur
 *   `hauteur` px : rangée de fenêtres, vitrine), posée avec sa propre pente.
 * Ainsi fenêtres, vitrines et corniches fuient ensemble vers le point de
 * fuite. Le soubassement et les corniches des couches fixes recouvrent les
 * bords en haut et en bas. Baies hors écran et détails lointains : rien posé.
 */
function useBaie(geo, monde, q, cote, j, mode, haut = 0, hauteur = BASE) {
  return useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = emplacement(j, PERIODE_BAIE, NB_BAIES, m.d, 6) + (cote > 0 ? 0 : 1.5);
    if (quartierA(m.d + zr + LONG_BAIE / 2, LONGUEUR_QUARTIER, NB_Q) !== q) return CACHE;
    const vis = visibilite(zr);
    if (vis <= 0) return CACHE;
    const X = cote * (FACADE - 0.02);
    // Baie entièrement hors de l'écran (sur le côté, tout près) : rien à poser.
    const sLoin = echelle(g, zr + LONG_BAIE);
    if (FACADE * sLoin > g.W / 2 + 2) return CACHE;
    let t = null;
    if (mode === 'bande') {
      // Détail trop petit à l'écran (baie lointaine) : le mur seul suffit.
      if ((BAIE_HAUT - BAIE_BAS) * echelle(g, zr) < DETAIL_MIN_PX) return CACHE;
      const yh = BAIE_HAUT - haut * M_PX;
      t = paraMur(g, X, zr, zr + LONG_BAIE, yh - hauteur * M_PX, yh, hauteur);
    } else {
      const quad = quadVertical(g, X, zr, zr + LONG_BAIE, BAIE_BAS, BAIE_HAUT, BAIE_BAS, BAIE_HAUT);
      if (quad) t = mode === 'murP' ? quad.para : quad.tri;
    }
    if (!t) return CACHE;
    return {opacity: vis, transform: t};
  });
}

/** Mur d'une baie (couleur pleine, en trapèze) ; `children` : motif du mur. */
const MurBaie = memo(function MurBaie({geo, monde, q, cote, j, couleur, style, children}) {
  const para = useBaie(geo, monde, q, cote, j, 'murP');
  const tri = useBaie(geo, monde, q, cote, j, 'murT');
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.baie, {backgroundColor: couleur}, style, para]}>
        {children}
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.triangle, {borderBottomColor: couleur}, tri]} />
    </>
  );
});

/**
 * Tranche horizontale d'une baie (`haut`, `hauteur` en px du dessin de base) :
 * ses enfants gardent leurs positions dans le dessin de base entier.
 */
const Tranche = memo(function Tranche({geo, monde, q, cote, j, haut, hauteur, children}) {
  const style = useBaie(geo, monde, q, cote, j, 'bande', haut, hauteur);
  return (
    <Animated.View pointerEvents="none" style={[styles.baie, {height: hauteur}, style]}>
      <View style={[styles.dessinBaie, {top: -haut}]}>{children}</View>
    </Animated.View>
  );
});

// Rangées de fenêtres (haut, hauteur en px de base sur 100) : entre les
// corniches des couches fixes (baie de 0,4 à 13,9 m).
const RANGS = [
  [7, 10],
  [30, 11],
  [55, 11],
];
const MURS_BOUTIQUE = ['#E8C8A2', '#D99E7E', '#F0E0C4', '#C9B49A', '#E5B98E', '#D7C3A6'];
const ENSEIGNES = ['#C0392B', '#1F7A6B', '#2F5DA8', '#8E44AD', '#FF6A13', '#2C3E50'];
const AUVENTS = ['#E74C3C', '#09A88A', '#F2B705', '#8E6CEF', '#FF6A13', '#2F80ED'];

/** Rue commerçante : vitrine éclairée, auvent rayé, enseigne, deux étages de fenêtres. */
const Boutique = memo(function Boutique({geo, monde, cote, j}) {
  const v = (j * 7 + (cote > 0 ? 3 : 0)) % 6;
  const auvent = AUVENTS[(j + v) % AUVENTS.length];
  const p = {geo, monde, q: 0, cote, j};
  return (
    <>
      <MurBaie {...p} couleur={MURS_BOUTIQUE[v]} />
      {RANGS.map(([y, h]) => (
        <Tranche key={y} {...p} haut={y} hauteur={h}>
          <View style={[styles.rangFenetres, {top: y, height: h}]}>
            <View style={styles.fenetre}>
              <View style={styles.fenetreReflet} />
            </View>
            <View style={styles.fenetre}>
              <View style={styles.fenetreReflet} />
            </View>
            <View style={styles.appui} />
          </View>
        </Tranche>
      ))}
      <Tranche {...p} haut={69} hauteur={29}>
        <View style={[styles.enseigneBoutique, {backgroundColor: ENSEIGNES[v]}]} />
        <View style={styles.devanture}>
          <View style={styles.vitrineLumiere} />
          <View style={[styles.porte, j % 2 ? {right: '8%'} : {left: '8%'}]} />
        </View>
        <View style={[styles.auvent, {backgroundColor: auvent}]}>
          {[0, 1, 2, 3, 4].map(k => (
            <View key={k} style={[styles.auventRayure, k % 2 === 1 && styles.transparent]} />
          ))}
        </View>
        <View style={styles.auventOmbre} />
      </Tranche>
    </>
  );
});

const ENTREPOTS = ['#9A4A35', '#3E6A88', '#7A3B2C', '#4F7C5A', '#A5683A'];

/** Port : entrepôt en tôle ondulée, grande porte, numéro de dock. */
const Entrepot = memo(function Entrepot({geo, monde, cote, j}) {
  const c = ENTREPOTS[(j * 3 + (cote > 0 ? 1 : 0)) % ENTREPOTS.length];
  const p = {geo, monde, q: 1, cote, j};
  return (
    <>
      <MurBaie {...p} couleur={c} style={styles.ondule}>
        {[0, 1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => (
          <View key={k} style={styles.onde} />
        ))}
      </MurBaie>
      <Tranche {...p} haut={18} hauteur={10}>
        <View style={styles.hublots}>
          <View style={styles.hublot} />
          <View style={styles.hublot} />
          <View style={styles.hublot} />
        </View>
      </Tranche>
      <Tranche {...p} haut={58} hauteur={39}>
        <View style={styles.porteQuai}>
          {[0, 1, 2, 3, 4, 5].map(k => (
            <View key={k} style={styles.lattePorte} />
          ))}
        </View>
      </Tranche>
      <Tranche {...p} haut={52} hauteur={3}>
        <View style={styles.bandeDock} />
      </Tranche>
    </>
  );
});

const NEONS = ['#FF3EA5', '#28E7FF', '#B46BFF', '#FFE14D', '#FF6A13'];

/** Nuit : façade sombre, fenêtres allumées au hasard, enseigne néon qui luit. */
const FacadeNeon = memo(function FacadeNeon({geo, monde, cote, j}) {
  const neon = NEONS[(j * 5 + (cote > 0 ? 2 : 0)) % NEONS.length];
  const allume = k => ((j * 13 + k * 7 + (cote > 0 ? 5 : 0)) % 10) < 5;
  const p = {geo, monde, q: 3, cote, j};
  return (
    <>
      <MurBaie {...p} couleur="#25233F" />
      {RANGS.map(([y, h], r) => (
        <Tranche key={y} {...p} haut={y} hauteur={h}>
          <View style={[styles.rangFenetres, {top: y, height: h}]}>
            <View style={[styles.fenetre, styles.fenetreNuit, allume(r * 2) && styles.fenetreAllumee]} />
            <View style={[styles.fenetre, styles.fenetreNuit, allume(r * 2 + 1) && styles.fenetreAllumee]} />
          </View>
        </Tranche>
      ))}
      <Tranche {...p} haut={61} hauteur={13}>
        <View style={[styles.neonHalo, {backgroundColor: neon}]} />
        <View style={[styles.neon, {borderColor: neon}]}>
          <View style={[styles.neonTrait, {backgroundColor: neon}]} />
        </View>
      </Tranche>
      <Tranche {...p} haut={77} hauteur={21}>
        <View style={[styles.devanture, styles.devantureNuit]}>
          <View style={[styles.vitrineLumiere, styles.vitrineNuit, {backgroundColor: neon}]} />
        </View>
      </Tranche>
    </>
  );
});

/** Parc : arbre (tronc, feuillage en boules ombrées) et son ombre, sur la pelouse. */
const Arbre = memo(function Arbre({geo, monde, cote, j}) {
  const rang = j % 2; // deux rangées d'arbres
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = emplacement(j, 7, 13, m.d, 8) + (cote > 0 ? 0 : 3.5);
    if (quartierA(m.d + zr, LONGUEUR_QUARTIER, NB_Q) !== 2) return CACHE;
    const vis = visibilite(zr);
    if (vis <= 0) return CACHE;
    const s = echelle(g, zr);
    if (!s) return CACHE;
    const k = s / U;
    const X = cote * (rang ? FACADE + 1.6 : DEMI_ROUTE + 2.1);
    return {opacity: vis, transform: poser(g.cx + X * s, g.hy + g.camH * s, k, k, 4 * U, 7 * U)};
  });
  const teinte = ['#2F8A3E', '#3E9B4A', '#287A38'][j % 3];
  return (
    <Animated.View pointerEvents="none" style={[styles.arbre, style]}>
      <View style={styles.arbreOmbre} />
      <View style={styles.tronc} />
      <View style={styles.troncOmbre} />
      <View style={[styles.feuille, styles.feuilleG, {backgroundColor: teinte}]} />
      <View style={[styles.feuille, styles.feuilleD, {backgroundColor: teinte}]} />
      <View style={[styles.feuille, styles.feuilleHaut, {backgroundColor: teinte}]} />
      <View style={styles.feuilleLumiere} />
      <View style={styles.feuilleOmbre} />
    </Animated.View>
  );
});

const CONTENEURS = ['#C0392B', '#2F80ED', '#F2B705', '#16A085', '#E67E22'];

/** Port : pile de conteneurs sur le quai (face, flanc et dessus ombrés). */
const Conteneur = memo(function Conteneur({geo, monde, cote, j}) {
  const c = CONTENEURS[(j * 2 + (cote > 0 ? 1 : 0)) % CONTENEURS.length];
  const zDe = m => {
    'worklet';
    return emplacement(j, 19, 5, m.d, 8) + (cote > 0 ? 4 : 13);
  };
  const face = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = zDe(m);
    if (quartierA(m.d + zr, LONGUEUR_QUARTIER, NB_Q) !== 1) return CACHE;
    const vis = visibilite(zr, zr + 6);
    if (vis <= 0) return CACHE;
    const s = echelle(g, zr);
    if (!s) return CACHE;
    const k = s / U;
    return {opacity: vis, transform: poser(g.cx + cote * (FACADE - 1.4) * s, g.hy + g.camH * s, k, k, 2.4 * U, 2.6 * U)};
  });
  const dessus = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = zDe(m);
    if (quartierA(m.d + zr, LONGUEUR_QUARTIER, NB_Q) !== 1) return CACHE;
    const vis = visibilite(zr, zr + 6);
    if (vis <= 0) return CACHE;
    const X = cote * (FACADE - 1.4);
    const t = para3(g, X - 1.2, 2.6, zr + 6, X + 1.2, 2.6, zr + 6, X - 1.2, 2.6, zr);
    if (!t) return CACHE;
    return {opacity: vis, transform: t};
  });
  const flanc = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = zDe(m);
    if (quartierA(m.d + zr, LONGUEUR_QUARTIER, NB_Q) !== 1) return CACHE;
    const vis = visibilite(zr, zr + 6);
    if (vis <= 0) return CACHE;
    const t = paraMur(g, cote * (FACADE - 1.4 - 1.2), zr, zr + 6, 0, 2.6);
    if (!t) return CACHE;
    return {opacity: vis, transform: t};
  });
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.forme, {backgroundColor: c, opacity: 1}, styles.flancConteneur, flanc]}>
        {[0, 1, 2, 3, 4, 5, 6, 7].map(k => (
          <View key={k} style={styles.nervure} />
        ))}
      </Animated.View>
      <Animated.View pointerEvents="none" style={[styles.forme, {backgroundColor: c}, styles.dessusConteneur, dessus]} />
      <Animated.View pointerEvents="none" style={[styles.conteneur, {backgroundColor: c}, face]}>
        <View style={styles.porteConteneur} />
        <View style={[styles.porteConteneur, styles.porteConteneurD]} />
        <View style={styles.barreConteneur} />
        <View style={[styles.barreConteneur, styles.barreConteneurD]} />
      </Animated.View>
    </>
  );
});

/** Terrasse de café sur le trottoir (rue commerçante) : table ronde et parasol. */
const PARASOLS = ['#E74C3C', '#F2B705', '#09D7AA', '#8E6CEF'];
const Terrasse = memo(function Terrasse({geo, monde, cote, j}) {
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = emplacement(j, 17, 6, m.d, 8) + (cote > 0 ? 4 : 11);
    if (quartierA(m.d + zr, LONGUEUR_QUARTIER, NB_Q) !== 0) return CACHE;
    const vis = visibilite(zr);
    if (vis <= 0) return CACHE;
    const s = echelle(g, zr);
    if (!s) return CACHE;
    const k = s / U;
    return {
      opacity: vis,
      transform: poser(g.cx + cote * (DEMI_ROUTE + 2.1) * s, g.hy + g.camH * s, k, k, U * 1.6, U * 2.3),
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.terrasse, style]}>
      <View style={styles.terrasseOmbre} />
      <View style={styles.pied1} />
      <View style={styles.table} />
      <View style={styles.chaise} />
      <View style={[styles.chaise, styles.chaiseD]} />
      <View style={styles.mat2} />
      <View style={[styles.parasol, {backgroundColor: PARASOLS[(j + (cote > 0 ? 1 : 0)) % PARASOLS.length]}]}>
        <View style={styles.parasolOmbre} />
      </View>
    </Animated.View>
  );
});

const DECOR = {
  tirets: Array.from({length: 12}, (_, j) => j),
  joints: Array.from({length: 22}, (_, j) => j),
  lampadaires: [4, 3, 2, 1, 0],
  enseignes: [0, 1],
  zebras: [0, 1],
  baies: Array.from({length: NB_BAIES}, (_, j) => j),
  // Éléments qui se chevauchent : dessinés du plus loin au plus près (j
  // décroissant), la seconde rangée d'arbres avant la première.
  terrasses: [5, 4, 3, 2, 1, 0],
  arbres: [11, 9, 7, 5, 3, 1, 12, 10, 8, 6, 4, 2, 0],
  conteneurs: [4, 3, 2, 1, 0],
};

/** Éléments recyclés d'un quartier (montés seulement quand il est en vue). */
const ElementsQuartier = memo(function ElementsQuartier({q, geo, monde}) {
  const cotes = [-1, 1];
  if (q === 0) {
    return (
      <>
        {cotes.map(c => DECOR.baies.map(j => <Boutique key={`b${c}${j}`} geo={geo} monde={monde} cote={c} j={j} />))}
        {cotes.map(c => DECOR.terrasses.map(j => <Terrasse key={`t${c}${j}`} geo={geo} monde={monde} cote={c} j={j} />))}
      </>
    );
  }
  if (q === 1) {
    return (
      <>
        {cotes.map(c => DECOR.baies.map(j => <Entrepot key={`e${c}${j}`} geo={geo} monde={monde} cote={c} j={j} />))}
        {cotes.map(c => DECOR.conteneurs.map(j => <Conteneur key={`c${c}${j}`} geo={geo} monde={monde} cote={c} j={j} />))}
      </>
    );
  }
  if (q === 2) {
    // Du plus loin (seconde rangée) au plus près.
    return <>{cotes.map(c => DECOR.arbres.map(j => <Arbre key={`a${c}${j}`} geo={geo} monde={monde} cote={c} j={j} />))}</>;
  }
  return <>{cotes.map(c => DECOR.baies.map(j => <FacadeNeon key={`n${c}${j}`} geo={geo} monde={monde} cote={c} j={j} />))}</>;
});

/**
 * Ciel, sol, route, façades et tout ce qui défile. `quartiers` : index des
 * quartiers en vue (un, ou deux au passage de l'un à l'autre).
 */
export const Decor = memo(function Decor({g, geo, monde, quartiers = [0]}) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {QUARTIERS.map((_, q) => (
        <Couche key={q} g={g} q={q} monde={monde} />
      ))}
      {DECOR.joints.map(j => (
        <Joint key={`j${j}`} geo={geo} monde={monde} j={j} />
      ))}
      {[-1, 1].map(c => DECOR.tirets.map(j => <Tiret key={`t${c}${j}`} geo={geo} monde={monde} X={(c * LARGEUR_VOIE) / 2} j={j} />))}
      {DECOR.zebras.map(j => (
        <Zebra key={`z${j}`} geo={geo} monde={monde} j={j} />
      ))}
      <PanneauLoin g={g} />
      {quartiers.map(q => (
        <ElementsQuartier key={`q${q}`} q={q} geo={geo} monde={monde} />
      ))}
      {QUARTIERS.map((_, q) => (q === 2 ? null : <Couche key={`b${q}`} g={g} q={q} monde={monde} bandeaux />))}
      {[-1, 1].map(c => DECOR.enseignes.map(j => <Enseigne key={`e${c}${j}`} geo={geo} monde={monde} cote={c} j={j} />))}
      {[-1, 1].map(c => DECOR.lampadaires.map(j => <Lampadaire key={`l${c}${j}`} geo={geo} monde={monde} cote={c} j={j} />))}
    </View>
  );
});

const styles = StyleSheet.create({
  transparent: {backgroundColor: 'transparent'},
  couche: {overflow: 'hidden'},
  bloc: {position: 'absolute'},
  // Triangle de base (0, 0), (0, BASE), (BASE, BASE) : bordure basse d'une View vide.
  triangle: {
    position: 'absolute',
    left: 0,
    top: 0,
    width: 0,
    height: 0,
    borderBottomWidth: BASE,
    borderRightWidth: BASE,
    borderRightColor: 'transparent',
    borderBottomColor: '#888888',
  },
  brume: {position: 'absolute'},
  joint: {position: 'absolute', left: 0, top: 0, width: 100, height: 1, backgroundColor: 'rgba(20,22,40,0.16)'},
  tiret: {position: 'absolute', left: 0, top: 0, width: 10, height: 100, borderRadius: 2, backgroundColor: '#FFFFFF'},
  zebra: {position: 'absolute', left: 0, top: 0, width: 100, height: 100, flexDirection: 'row'},
  zebraBande: {flex: 1, backgroundColor: 'rgba(255,255,255,0.9)'},
  forme: {position: 'absolute', left: 0, top: 0, width: BASE, height: BASE, overflow: 'hidden'},
  baie: {position: 'absolute', left: 0, top: 0, width: BASE, height: BASE, overflow: 'hidden'},
  // Dessin de base entier d'une baie, décalé dans sa tranche.
  dessinBaie: {position: 'absolute', left: 0, width: BASE, height: BASE},
  rangFenetres: {position: 'absolute', left: 0, right: 0, flexDirection: 'row', justifyContent: 'space-evenly'},
  fenetre: {width: '30%', height: '100%', backgroundColor: '#8FB8D8', borderWidth: 1.5, borderColor: '#F7F3EA', overflow: 'hidden'},
  fenetreReflet: {position: 'absolute', left: 0, top: 0, width: '45%', height: '100%', backgroundColor: 'rgba(255,255,255,0.28)'},
  appui: {position: 'absolute', left: '12%', right: '12%', bottom: 0, height: 2, backgroundColor: 'rgba(80,60,45,0.35)'},
  fenetreNuit: {backgroundColor: '#14132A', borderColor: '#3F3B66'},
  fenetreAllumee: {backgroundColor: '#FFD27A'},
  enseigneBoutique: {position: 'absolute', left: 4, right: 4, top: 71, height: 6},
  devanture: {position: 'absolute', left: 4, right: 4, top: 77, bottom: 2, backgroundColor: '#3B3030', padding: 1.5},
  devantureNuit: {backgroundColor: '#0E0D1C'},
  vitrineLumiere: {flex: 1, backgroundColor: '#FFE3A0'},
  vitrineNuit: {opacity: 0.55},
  porte: {position: 'absolute', top: 2, bottom: 0, width: '22%', backgroundColor: '#5A4636', borderWidth: 1, borderColor: '#2A201A'},
  auvent: {position: 'absolute', left: 2, right: 2, top: 69, height: 7, flexDirection: 'row', borderBottomLeftRadius: 3, borderBottomRightRadius: 3, overflow: 'hidden'},
  auventRayure: {flex: 1, backgroundColor: 'rgba(255,255,255,0.85)'},
  auventOmbre: {position: 'absolute', left: 4, right: 4, top: 76, height: 3, backgroundColor: 'rgba(0,0,0,0.25)'},
  ondule: {flexDirection: 'row'},
  onde: {flex: 1, borderRightWidth: 1, borderRightColor: 'rgba(0,0,0,0.18)', backgroundColor: 'rgba(255,255,255,0.06)'},
  hublots: {position: 'absolute', left: 0, right: 0, top: 18, height: 10, flexDirection: 'row', justifyContent: 'space-evenly'},
  hublot: {width: 14, height: 9, backgroundColor: '#C9DCEB', borderWidth: 1, borderColor: '#2C2C36'},
  porteQuai: {position: 'absolute', left: '14%', right: '14%', top: 58, bottom: 3, backgroundColor: '#B9BCC6', borderWidth: 1.5, borderColor: '#3A3A44'},
  lattePorte: {flex: 1, borderBottomWidth: 1, borderBottomColor: 'rgba(0,0,0,0.25)'},
  bandeDock: {position: 'absolute', left: 0, right: 0, top: 52, height: 3, backgroundColor: '#F2B705'},
  neonHalo: {position: 'absolute', left: '10%', right: '10%', top: 61, height: 13, borderRadius: 6, opacity: 0.35},
  neon: {position: 'absolute', left: '16%', right: '16%', top: 64, height: 7, borderWidth: 1.5, borderRadius: 3, justifyContent: 'center', paddingHorizontal: 3},
  neonTrait: {height: 1.5, borderRadius: 1},
  arbre: {position: 'absolute', left: 0, top: 0, width: 4 * U, height: 7 * U},
  arbreOmbre: {position: 'absolute', left: U * 0.4, right: U * 0.2, bottom: -U * 0.35, height: U * 0.7, borderRadius: U, backgroundColor: 'rgba(20,40,20,0.3)'},
  tronc: {position: 'absolute', left: 1.8 * U, bottom: 0, width: 0.4 * U, height: 3.2 * U, borderRadius: 4, backgroundColor: '#6B4A2E'},
  troncOmbre: {position: 'absolute', left: 2.0 * U, bottom: 0, width: 0.2 * U, height: 3.2 * U, backgroundColor: 'rgba(0,0,0,0.22)'},
  feuille: {position: 'absolute', borderRadius: 999},
  feuilleG: {left: 0.2 * U, top: 1.6 * U, width: 2.2 * U, height: 2.2 * U},
  feuilleD: {left: 1.6 * U, top: 1.4 * U, width: 2.3 * U, height: 2.3 * U},
  feuilleHaut: {left: 0.8 * U, top: 0.1 * U, width: 2.5 * U, height: 2.5 * U},
  feuilleLumiere: {position: 'absolute', left: 1.3 * U, top: 0.4 * U, width: 1.3 * U, height: 1.0 * U, borderRadius: 999, backgroundColor: 'rgba(255,255,210,0.28)'},
  feuilleOmbre: {position: 'absolute', left: 0.5 * U, top: 3.0 * U, width: 3.0 * U, height: 0.8 * U, borderRadius: 999, backgroundColor: 'rgba(0,30,0,0.22)'},
  conteneur: {position: 'absolute', left: 0, top: 0, width: 2.4 * U, height: 2.6 * U, borderWidth: 1.5, borderColor: 'rgba(0,0,0,0.35)', overflow: 'hidden'},
  porteConteneur: {position: 'absolute', left: 4, top: 4, bottom: 4, width: '44%', borderWidth: 1, borderColor: 'rgba(0,0,0,0.3)', backgroundColor: 'rgba(255,255,255,0.06)'},
  porteConteneurD: {left: undefined, right: 4},
  barreConteneur: {position: 'absolute', left: '28%', top: 6, bottom: 6, width: 2, backgroundColor: 'rgba(0,0,0,0.35)'},
  barreConteneurD: {left: undefined, right: '28%'},
  flancConteneur: {flexDirection: 'row'},
  nervure: {flex: 1, borderRightWidth: 1.5, borderRightColor: 'rgba(0,0,0,0.3)', backgroundColor: 'rgba(0,0,0,0.25)'},
  dessusConteneur: {opacity: 1, borderWidth: 2, borderColor: 'rgba(255,255,255,0.35)'},
  lampadaire: {position: 'absolute', left: 0, top: 0, width: 2 * U, height: 5 * U},
  lampeHalo: {position: 'absolute', left: U * 1.05, top: 0, width: 1.1 * U, height: 1.1 * U, borderRadius: U, backgroundColor: 'rgba(255,236,160,0.35)'},
  lampeMat: {position: 'absolute', left: U - 3, top: 10, bottom: 0, width: 6, borderRadius: 3, backgroundColor: '#4B5070'},
  lampeMatOmbre: {position: 'absolute', left: U + 1, top: 10, bottom: 0, width: 2, backgroundColor: 'rgba(0,0,0,0.25)'},
  lampeSocle: {position: 'absolute', left: U - 6, bottom: 0, width: 12, height: 10, borderRadius: 3, backgroundColor: '#3A3E5A'},
  lampeBras: {position: 'absolute', left: U - 2, top: 9, width: U * 0.6 + 2, height: 5, borderRadius: 2, backgroundColor: '#4B5070'},
  lampeTete: {position: 'absolute', left: U * 1.4, top: 7, width: 18, height: 9, borderRadius: 4, backgroundColor: '#FFF3B0'},
  enseigne: {position: 'absolute', left: 0, top: 0, width: ENSEIGNE_BW, height: ENSEIGNE_BH, alignItems: 'center'},
  potence: {position: 'absolute', top: 0, left: 0, right: 0, height: 6, borderRadius: 3, backgroundColor: '#5B6080'},
  chaines: {width: '70%', height: 10, flexDirection: 'row', justifyContent: 'space-between', marginTop: 6},
  chaine: {width: 3, height: 10, backgroundColor: '#5B6080'},
  panneauLoin: {position: 'absolute', left: 0, right: 0, alignItems: 'center'},
  mat: {position: 'absolute', width: 4, borderRadius: 2, backgroundColor: '#8D93AE'},
  terrasse: {position: 'absolute', left: 0, top: 0, width: U * 1.6, height: U * 2.3},
  terrasseOmbre: {position: 'absolute', left: 0, right: -8, bottom: -6, height: 12, borderRadius: 8, backgroundColor: 'rgba(30,25,20,0.22)'},
  pied1: {position: 'absolute', left: U * 0.75, bottom: 0, width: 4, height: 22, backgroundColor: '#5B6080'},
  table: {position: 'absolute', left: U * 0.5, bottom: 20, width: 24, height: 5, borderRadius: 3, backgroundColor: '#FFFFFF', borderWidth: 1, borderColor: '#C5C6C7'},
  chaise: {position: 'absolute', left: 4, bottom: 0, width: 12, height: 20, borderRadius: 3, backgroundColor: '#8A5A2B'},
  chaiseD: {left: undefined, right: 4},
  mat2: {position: 'absolute', left: U * 0.78, bottom: 24, width: 3, height: 52, backgroundColor: '#8D93AE'},
  parasol: {position: 'absolute', left: 0, right: 0, top: 4, height: 20, borderTopLeftRadius: 32, borderTopRightRadius: 32, overflow: 'hidden'},
  parasolOmbre: {position: 'absolute', right: 0, top: 0, bottom: 0, width: '40%', backgroundColor: 'rgba(0,0,0,0.18)'},
});
