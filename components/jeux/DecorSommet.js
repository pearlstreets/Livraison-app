/**
 * Décor du mini-jeu « Livraison au sommet » (screens/JeuSommetScreen.js).
 *
 * Façade d'immeuble dessinée en View (étages à 4 fenêtres, petit logo
 * Pearl Streets discret un étage sur six), plateformes (balcon, store rayé,
 * nacelle, matelas, monte-charge), colis, bonus, pots de fleurs, pigeons et
 * le livreur Pearl Streets. Coordonnées du monde (utils/jeux/sommet.js) :
 * y vers le HAUT, l'écran les convertit avec l'échelle `s`. Thème clair
 * seulement, jamais de fond noir.
 *
 * Moteur du 13/12/2026 (utils/jeux/sommet.js), dessiné en simples View (pas
 * de react-native-svg dans l'app livreur) : volets dont la largeur respire
 * (dessinés à la largeur ET à la position exactes de la collision, recalculées
 * à chaque image par le moteur), balcons mobiles (bord doré et flèches),
 * traînées des rafales annoncées, ciel en bandes selon l'heure (heureCiel).
 * Chaque objet du moteur est listé dans utils/jeux/rendusDecors.js et marqué
 * ici par `@rendu <clé>`.
 */
import React, {memo, useEffect, useRef} from 'react';
import {View, Image, Animated, Easing, StyleSheet} from 'react-native';
import Reanimated, {useAnimatedStyle} from 'react-native-reanimated';
import {MaterialCommunityIcons} from '@expo/vector-icons';
import {COULEURS_JEUX as C} from '../../utils/jeux/commun';
import {LOGO_PEARL, RATIO_LOGO} from './FondJeu';
import {ETAGE, PLAT_H, JOUEUR_L, JOUEUR_H, VX_MAX, MONDE_L} from '../../utils/jeux/sommet';

export const OR_SOMMET = '#F2B705';
const VOLET = '#FF6A13';
const VOLET_BORD = '#9A3A00';
const BRAND = C.marque;
const BLANC = '#FFFFFF';

// Bonus : icône (MaterialCommunityIcons) et couleur, icône blanche dessus.
export const BONUS_VUE = {
  aimant: {icone: 'magnet', couleur: '#E74C3C'},
  casque: {icone: 'hard-hat', couleur: '#B7791F'},
  filet: {icone: 'grid', couleur: '#2F80ED'},
};

// Décor par palier (tous les 50 étages) : teintes de façade qui changent.
const DECORS = [
  null,
  ['#E8C3A6', '#D9AE8E', '#C9DDEA', '#C4A183'],
  ['#DCE3EA', '#CBD4DD', '#BFD9EC', '#B3BFCB'],
  ['#CFE6E8', '#BBD8DB', '#A9D3E6', '#9CBFC4'],
  ['#F1D9E8', '#E4C3D8', '#D3D6F2', '#CFA9C2'],
];

const PALETTE = {
  mur: '#F3E4D4',
  murJoint: '#EAD7C3',
  vitre: '#CFE3F1',
  cadre: '#DCC3A9',
  dalle: '#8E8073',
  dalleBord: '#B5A899',
  dalleTrait: '#3E352E',
  console: '#5E544B',
  trottoir: '#C9C9CC',
  route: '#9EA0A6',
  matelas: '#2F80ED',
  nacelle: '#7D8995',
  cable: '#6E7781',
  pot: '#C2643C',
  pigeon: '#7A8691',
  colis: '#B07A3B',
};

/** Couleurs du décor pour un palier donné. */
export function paletteSommet(palier) {
  if (!palier) return PALETTE;
  const k = 1 + ((palier - 1) % (DECORS.length - 1));
  const [mur, murJoint, vitre, cadre] = DECORS[k];
  return {...PALETTE, mur, murJoint, vitre, cadre};
}

// Un étage sur six porte un petit logo Pearl Streets discret entre deux
// fenêtres (jamais un grand panneau).
const LARGEUR_LOGO = 36;
const GAUCHE_LOGO = 155; // entre la 2e fenêtre (108 à 152) et la 3e (194)

/** Un étage de façade (4 fenêtres), redessiné seulement s'il change. */
export const Etage = memo(function Etage({rang, s, p}) {
  const h = ETAGE * s;
  const lf = 44 * s;
  const hf = 34 * s;
  const logo = rang % 6 === 1;
  const lLogo = LARGEUR_LOGO * s;
  const hLogo = lLogo / RATIO_LOGO;
  return (
    <View style={{position: 'absolute', left: 0, right: 0, top: -(rang + 1) * h, height: h}}>
      <View
        style={{position: 'absolute', left: 0, right: 0, bottom: 0, height: Math.max(1, 2 * s), backgroundColor: p.murJoint}}
      />
      {logo && (
        <Image
          source={LOGO_PEARL}
          resizeMode="contain"
          style={{position: 'absolute', left: GAUCHE_LOGO * s, top: (h - hLogo) / 2, width: lLogo, height: hLogo, opacity: 0.6}}
        />
      )}
      {[0, 1, 2, 3].map(c => (
        <View
          key={c}
          style={{
            position: 'absolute',
            left: (22 + c * 86) * s,
            top: (h - hf) / 2,
            width: lf,
            height: hf,
            borderRadius: 3 * s,
            borderWidth: Math.max(1, 2 * s),
            borderColor: p.cadre,
            backgroundColor: p.vitre,
          }}>
          <View
            style={{
              position: 'absolute',
              left: lf / 2 - 1.5 * s,
              top: 0,
              bottom: 0,
              width: Math.max(1, 2 * s),
              backgroundColor: p.cadre,
            }}
          />
        </View>
      ))}
    </View>
  );
});

/** Une plateforme (balcon, nacelle, store, matelas, monte-charge, volet). */
export const Plateforme = memo(function Plateforme({type, x, y, l, lMax, mobile, rot, dechire, s, p}) {
  const left = x * s;
  const top = -y * s;
  const w = l * s;
  const hh = PLAT_H * s;
  const trait = Math.max(1, 1.5 * s);
  // @rendu sol : le trottoir, dessiné par l'écran (bandes trottoir et route).
  if (type === 'sol') return null;
  if (type === 'volet') {
    // @rendu volet : deux battants qui s'écartent du centre fixe ; la largeur
    // dessinée est p.l, celle de la collision. Petites pattes de fixation
    // aux bords grands ouverts (lMax), sous la dalle : repère, pas un appui.
    const ouvert = Math.max(l, lMax || l) * s;
    const patte = {
      position: 'absolute',
      top: hh,
      width: Math.max(2, 3 * s),
      height: 8 * s,
      backgroundColor: p.console,
      borderBottomLeftRadius: 2 * s,
      borderBottomRightRadius: 2 * s,
    };
    return (
      <View style={{position: 'absolute', left, top, width: w, height: hh + 8 * s}}>
        <View style={[patte, {left: (w - ouvert) / 2}]} />
        <View style={[patte, {left: (w + ouvert) / 2 - Math.max(2, 3 * s)}]} />
        <View style={{flexDirection: 'row', height: hh}}>
          {[0, 1].map(c => (
            <View
              key={c}
              style={{
                flex: 1,
                backgroundColor: VOLET,
                borderWidth: trait,
                borderColor: VOLET_BORD,
                borderRadius: 2 * s,
                flexDirection: 'row',
                justifyContent: 'space-evenly',
                overflow: 'hidden',
              }}>
              {[0, 1, 2].map(i => (
                <View key={i} style={{width: Math.max(1, 1.5 * s), backgroundColor: BLANC, opacity: 0.6}} />
              ))}
            </View>
          ))}
        </View>
      </View>
    );
  }
  // @rendu store
  if (type === 'store') {
    const bandes = 8;
    return (
      <View
        style={{
          position: 'absolute',
          left,
          top,
          width: w,
          height: hh + 4 * s,
          flexDirection: 'row',
          borderRadius: 3 * s,
          overflow: 'hidden',
          opacity: dechire ? 0.7 : 1, // @rendu dechire
          borderWidth: trait,
          borderColor: p.dalleTrait,
          transform: [{rotate: `${dechire ? rot : 0}deg`}],
        }}>
        {Array.from({length: bandes}).map((_, i) => (
          <View
            key={i}
            style={{
              flex: 1,
              backgroundColor: i % 2 ? BLANC : BRAND,
              borderBottomLeftRadius: 5 * s,
              borderBottomRightRadius: 5 * s,
            }}
          />
        ))}
      </View>
    );
  }
  // @rendu nacelle
  if (type === 'nacelle') {
    return (
      <View style={{position: 'absolute', left, top: top - 70 * s, width: w, height: 70 * s + hh}}>
        <View style={{position: 'absolute', left: 6 * s, top: 0, width: trait, height: 70 * s, backgroundColor: p.cable}} />
        <View style={{position: 'absolute', right: 6 * s, top: 0, width: trait, height: 70 * s, backgroundColor: p.cable}} />
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            bottom: 0,
            height: hh,
            borderRadius: 2 * s,
            backgroundColor: p.nacelle,
            overflow: 'hidden',
            borderWidth: trait,
            borderColor: p.dalleTrait,
          }}>
          <View style={{position: 'absolute', left: 0, right: 0, bottom: 0, height: 4 * s, backgroundColor: OR_SOMMET}} />
        </View>
      </View>
    );
  }
  // @rendu monte
  if (type === 'monte') {
    return (
      <View style={{position: 'absolute', left, top: top - 50 * s, width: w, height: 50 * s + hh + 34 * s}}>
        <View
          style={{position: 'absolute', left: w / 2 - 1 * s, top: 0, width: Math.max(1, 2 * s), height: 50 * s, backgroundColor: p.cable}}
        />
        <View
          style={{
            position: 'absolute',
            left: 0,
            right: 0,
            top: 50 * s,
            height: hh,
            borderRadius: 2 * s,
            backgroundColor: OR_SOMMET,
            borderWidth: trait,
            borderColor: p.dalleTrait,
          }}
        />
        <View
          style={{
            position: 'absolute',
            left: 6 * s,
            right: 6 * s,
            top: 50 * s + hh,
            height: 34 * s,
            borderWidth: Math.max(1, 2 * s),
            borderTopWidth: 0,
            borderColor: OR_SOMMET,
            alignItems: 'center',
            justifyContent: 'center',
          }}>
          <MaterialCommunityIcons name="elevator" size={22 * s} color={OR_SOMMET} />
        </View>
      </View>
    );
  }
  // @rendu balcon @rendu trampo
  const trampo = type === 'trampo';
  const pied = {
    width: 6 * s,
    height: 10 * s,
    backgroundColor: p.console,
    borderBottomLeftRadius: 4 * s,
    borderBottomRightRadius: 4 * s,
  };
  return (
    <View style={{position: 'absolute', left, top, width: w, height: hh + (trampo ? 8 * s : 0) + 12 * s}}>
      {trampo && (
        <View
          style={{
            height: 8 * s,
            marginHorizontal: 6 * s,
            borderRadius: 4 * s,
            backgroundColor: p.matelas,
            borderWidth: Math.max(1, 1.2 * s),
            borderColor: p.dalleTrait,
          }}
        />
      )}
      <View
        style={{
          height: hh,
          borderRadius: 2 * s,
          backgroundColor: p.dalle,
          borderWidth: trait,
          borderColor: p.dalleTrait,
          borderTopWidth: Math.max(1, 3 * s),
          borderTopColor: mobile ? OR_SOMMET : p.dalleBord,
          alignItems: 'center',
          justifyContent: 'center',
        }}>
        {/* @rendu mobile : balcon qui glisse, bord doré et flèches */}
        {mobile && <MaterialCommunityIcons name="arrow-left-right-bold" size={Math.max(8, 10 * s)} color={OR_SOMMET} />}
      </View>
      <View style={{flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 8 * s}}>
        <View style={pied} />
        <View style={pied} />
      </View>
    </View>
  );
});

// @rendu colisListe
export const Colis = memo(function Colis({x, y, s, p}) {
  const t = 26 * s;
  return (
    <View style={{position: 'absolute', left: x * s - t / 2, top: -y * s - t / 2, width: t, height: t}}>
      <MaterialCommunityIcons name="package-variant-closed" size={t} color={p.colis} />
    </View>
  );
});

/** Bonus à ramasser : pastille colorée cernée de blanc. */
export const ObjetBonus = memo(function ObjetBonus({type, x, y, s}) {
  // @rendu aimant @rendu casque @rendu filet
  const v = BONUS_VUE[type];
  if (!v) return null;
  const t = 30 * s;
  return (
    <View
      style={{
        position: 'absolute',
        left: x * s - t / 2,
        top: -y * s - t / 2,
        width: t,
        height: t,
        borderRadius: t / 2,
        backgroundColor: v.couleur,
        borderWidth: Math.max(1, 2 * s),
        borderColor: BLANC,
        alignItems: 'center',
        justifyContent: 'center',
      }}>
      <MaterialCommunityIcons name={v.icone} size={18 * s} color={BLANC} />
    </View>
  );
});

/** Pot de fleurs qui tombe. */
export function Pot({x, y, s, p}) {
  return (
    <View style={{position: 'absolute', left: (x - 12) * s, top: -(y + 22) * s, width: 24 * s, alignItems: 'center'}}>
      <MaterialCommunityIcons name="flower-tulip" size={18 * s} color="#E0457B" />
      <View
        style={{
          width: 22 * s,
          height: 16 * s,
          marginTop: -3 * s,
          backgroundColor: p.pot,
          borderBottomLeftRadius: 7 * s,
          borderBottomRightRadius: 7 * s,
          borderTopLeftRadius: 2 * s,
          borderTopRightRadius: 2 * s,
        }}
      />
    </View>
  );
}

/** Pigeon en vol (retourné quand il est tombé). */
export function Pigeon({x, y, regard, mort, s, p}) {
  return (
    <View
      style={{
        position: 'absolute',
        left: (x - 17) * s,
        top: -(y + 15) * s,
        transform: [{scaleX: regard}, {rotate: mort ? '180deg' : '0deg'}],
      }}>
      <MaterialCommunityIcons name="bird" size={34 * s} color={p.pigeon} />
    </View>
  );
}

/** Le livreur Pearl Streets, colis au-dessus de la tête. */
export function Livreur({x, y, rot, vx, s, casque, aimant, centre = false}) {
  const l = JOUEUR_L * s;
  const h = JOUEUR_H * s;
  const penche = rot || (vx / VX_MAX) * 10;
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        // centre : posé dans un parent de sa taille (LivreurVivant, qui le déplace).
        left: centre ? 0 : x * s - l / 2,
        top: centre ? 0 : -y * s - h,
        width: l,
        height: h,
        alignItems: 'center',
        justifyContent: 'flex-end',
        transform: [{rotate: `${penche}deg`}],
      }}>
      {/* Halo clair : le livreur se détache toujours de la façade */}
      <View
        style={{
          position: 'absolute',
          left: -l * 0.2,
          top: -h * 0.05,
          width: l * 1.4,
          height: h * 1.1,
          borderRadius: l,
          backgroundColor: BLANC,
          opacity: 0.55,
        }}
      />
      {/* Casque actif : contour doré autour du livreur */}
      {casque && (
        <View
          style={{
            position: 'absolute',
            left: -l * 0.3,
            top: -h * 0.12,
            width: l * 1.6,
            height: h * 1.24,
            borderRadius: l,
            borderWidth: Math.max(1, 2.5 * s),
            borderColor: OR_SOMMET,
          }}
        />
      )}
      {aimant && (
        <View style={{position: 'absolute', right: -14 * s, top: h * 0.35}}>
          <MaterialCommunityIcons name="magnet" size={16 * s} color={BONUS_VUE.aimant.couleur} />
        </View>
      )}
      <View style={{position: 'absolute', top: casque ? -16 * s : -4 * s, alignItems: 'center'}}>
        {casque && <MaterialCommunityIcons name="hard-hat" size={18 * s} color={OR_SOMMET} style={{marginBottom: -6 * s}} />}
        <MaterialCommunityIcons name="package-variant-closed" size={18 * s} color="#B07A3B" />
      </View>
      <MaterialCommunityIcons name="human-handsup" size={h * 0.82} color={BRAND} />
    </View>
  );
}

// ---------------------------------------------------------------------------
// Versions « vivantes » (13/12/2026) : la position vient d'une valeur partagée
// Reanimated `vue` publiée une fois par image par la boucle du jeu
// (vueDeCourse dans utils/jeux/sommet.js) ; le fil d'interface applique les
// translations et rotations, React ne redessine rien tant que la liste des
// objets ne change pas. Chaque objet garde l'origine (x, y) vue à son montage
// et se décale de l'écart avec sa position du moment. Objet absent de `vue`
// (ramassé, sorti) : masqué jusqu'à son démontage.
// ---------------------------------------------------------------------------

const ORIGINE = {position: 'absolute', left: 0, top: 0};
const MASQUE = {opacity: 0, transform: [{translateX: 0}, {translateY: 0}]};

/** Origine figée au montage (le dessin enfant ne se redessine pas quand l'objet bouge). */
function useOrigine(x, y) {
  const r = useRef(null);
  if (r.current === null) r.current = {x, y};
  return r.current;
}

/** Calque sans taille décalé de (position du moment - origine). */
function Suivi({vue, cat, id, o, s, children}) {
  const ox = o.x;
  const oy = o.y;
  const style = useAnimatedStyle(() => {
    const v = vue.value[cat][id];
    if (!v) return MASQUE;
    // opacity: 1 explicite : le style a pu renvoyer MASQUE (opacité 0) juste avant.
    return {opacity: 1, transform: [{translateX: (v[0] - ox) * s}, {translateY: (oy - v[1]) * s}]};
  });
  return (
    <Reanimated.View pointerEvents="none" style={[ORIGINE, style]}>
      {children}
    </Reanimated.View>
  );
}

/** Store déchiré : opacité 0,7, chute et rotation sur le fil d'interface (même dessin que Plateforme). */
function StoreTombe({vue, id, o, l, s, p}) {
  const ox = o.x;
  const oy = o.y;
  const style = useAnimatedStyle(() => {
    const v = vue.value.pl[id];
    if (!v) return {opacity: 0, transform: [{translateX: 0}, {translateY: 0}, {rotate: '0deg'}]};
    return {opacity: 0.7, transform: [{translateX: (v[0] - ox) * s}, {translateY: (oy - v[1]) * s}, {rotate: `${v[2]}deg`}]};
  });
  return (
    <Reanimated.View
      pointerEvents="none"
      style={[{position: 'absolute', left: ox * s, top: -oy * s, width: l * s, height: (PLAT_H + 4) * s}, style]}>
      <Plateforme type="store" x={0} y={0} l={l} rot={0} dechire={false} s={s} p={p} />
    </Reanimated.View>
  );
}

/**
 * Plateforme suivie : volets redessinés par React (leur largeur change),
 * store déchiré qui tombe en tournant sur le fil d'interface, les autres
 * décalées en bloc.
 */
export const PlateformeVivante = memo(
  function PlateformeVivante({vue, id, type, x, y, l, lMax, mobile, rot, dechire, s, p}) {
    const o = useOrigine(x, y);
    if (type === 'sol') return null;
    if (type === 'volet') return <Plateforme type={type} x={x} y={y} l={l} lMax={lMax} mobile={mobile} rot={rot} dechire={dechire} s={s} p={p} />;
    if (type === 'store' && dechire) return <StoreTombe vue={vue} id={id} o={o} l={l} s={s} p={p} />;
    return (
      <Suivi vue={vue} cat="pl" id={id} o={o} s={s}>
        <Plateforme type={type} x={o.x} y={o.y} l={l} lMax={lMax} mobile={mobile} rot={0} dechire={false} s={s} p={p} />
      </Suivi>
    );
  },
  (a, b) =>
    a.vue === b.vue &&
    a.id === b.id &&
    a.type === b.type &&
    a.l === b.l &&
    a.lMax === b.lMax &&
    a.mobile === b.mobile &&
    a.dechire === b.dechire &&
    a.s === b.s &&
    a.p === b.p &&
    // Volets : position et largeur dessinées par React.
    (a.type !== 'volet' || (a.x === b.x && a.y === b.y)),
);

function memesSaufPosition(a, b) {
  for (const cle in a) if (cle !== 'x' && cle !== 'y' && a[cle] !== b[cle]) return false;
  for (const cle in b) if (!(cle in a)) return false;
  return true;
}

/** Objet suivi (colis, bonus, pot, pigeon) : dessin figé à l'origine, décalé en bloc. */
function objetVivant(Corps, cat) {
  return memo(function ObjetVivant({vue, id, x, y, ...reste}) {
    const o = useOrigine(x, y);
    return (
      <Suivi vue={vue} cat={cat} id={id} o={o} s={reste.s}>
        <Corps x={o.x} y={o.y} {...reste} />
      </Suivi>
    );
  }, memesSaufPosition);
}
export const ColisVivant = objetVivant(Colis, 'co');
export const BonusVivant = objetVivant(ObjetBonus, 'bo');
export const PotVivant = objetVivant(Pot, 'po');
export const PigeonVivant = objetVivant(Pigeon, 'pi');

/**
 * Livreur dont la position et l'inclinaison viennent de vue.value.j (même
 * dessin que Livreur, posé à x = 0, y = 0 puis déplacé). `dx` : copie décalée
 * d'une largeur de monde au passage d'un bord (visible seulement près de ce bord).
 */
export const LivreurVivant = memo(function LivreurVivant({vue, dx, s, casque, aimant}) {
  const style = useAnimatedStyle(() => {
    const j = vue.value.j;
    const visible = dx === 0 || (dx > 0 ? j.x < JOUEUR_L : j.x > MONDE_L - JOUEUR_L);
    return {opacity: visible ? 1 : 0, transform: [{translateX: (j.x + dx) * s}, {translateY: -j.y * s}]};
  });
  const penche = useAnimatedStyle(() => ({transform: [{rotate: `${vue.value.j.penche}deg`}]}));
  const l = JOUEUR_L * s;
  const h = JOUEUR_H * s;
  return (
    <Reanimated.View pointerEvents="none" style={[ORIGINE, style]}>
      {/* Pivot de l'inclinaison au centre du livreur, comme Livreur */}
      <Reanimated.View style={[{position: 'absolute', left: -l / 2, top: -h, width: l, height: h}, penche]}>
        <Livreur x={0} y={0} rot={0} vx={0} s={s} casque={casque} aimant={aimant} centre />
      </Reanimated.View>
    </Reanimated.View>
  );
});

/** Filet de sécurité actif, tendu en bas de la zone de jeu. */
export function Filet({s}) {
  const couleur = BONUS_VUE.filet.couleur;
  return (
    <View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: 0,
        height: 16 * s,
        flexDirection: 'row',
        borderTopWidth: 2,
        borderColor: couleur,
        backgroundColor: 'rgba(47, 128, 237, 0.12)',
      }}>
      {Array.from({length: 12}).map((_, i) => (
        <View key={i} style={{flex: 1, borderRightWidth: i < 11 ? 1.5 : 0, borderColor: couleur}} />
      ))}
    </View>
  );
}

// ---------------------------------------------------------------------------
// Ciel en bandes selon l'heure (heureCiel du moteur : jour, coucher, nuit
// indigo jamais noire, aube), fondu de `de` vers `vers` avec `k`.
// ---------------------------------------------------------------------------

export const CIELS_COULEURS = {
  jour: ['#6FBDEB', '#A9DBF5', '#EAF7FF'],
  coucher: ['#5E5AA8', '#E58A6B', '#FFD08A'],
  nuit: ['#2B1F66', '#4B2A88', '#8A3F9F'],
  aube: ['#8E9FDB', '#E9B3B7', '#FFE7C7'],
};

/** Mélange de deux couleurs #RRGGBB (k = 0 : a, k = 1 : b). */
export function melange(a, b, k) {
  const t = Math.max(0, Math.min(1, k || 0));
  const pa = parseInt(String(a).slice(1), 16);
  const pb = parseInt(String(b).slice(1), 16);
  const c = sh => Math.round(((pa >> sh) & 255) * (1 - t) + ((pb >> sh) & 255) * t);
  return `#${((1 << 24) | (c(16) << 16) | (c(8) << 8) | c(0)).toString(16).slice(1)}`;
}

const NB_BANDES = 7;
function couleurBande(nom, u) {
  const [a, b, c] = CIELS_COULEURS[nom] || CIELS_COULEURS.jour;
  return u < 0.5 ? melange(a, b, u / 0.5) : melange(b, c, (u - 0.5) / 0.5);
}

/** Ciel de la zone de jeu (visible sur les côtés de la façade). `k` arrondi : redessiné par crans. */
export const CielSommet = memo(function CielSommet({de, vers, k}) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({length: NB_BANDES}).map((_, i) => {
        const u = i / (NB_BANDES - 1);
        return <View key={i} style={{flex: 1, backgroundColor: melange(couleurBande(de, u), couleurBande(vers, u), k)}} />;
      })}
    </View>
  );
});

// ---------------------------------------------------------------------------
// @rendu rafale : traînées qui filent dans le sens du vent. Préavis : elles
// clignotent, légères ; pendant la rafale : nettes et nombreuses. Boucles
// natives (useNativeDriver), aucun calcul React par image.
// ---------------------------------------------------------------------------

const TRAINEES = [0.12, 0.27, 0.41, 0.55, 0.68, 0.82, 0.93];

function Trainee({y, dir, largeur, hauteur, delai, duree, nette}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const boucle = Animated.loop(
      Animated.sequence([
        Animated.delay(delai),
        Animated.timing(v, {toValue: 1, duration: duree, easing: Easing.linear, useNativeDriver: true}),
        Animated.timing(v, {toValue: 0, duration: 0, useNativeDriver: true}),
      ]),
    );
    boucle.start();
    return () => boucle.stop();
  }, [v, delai, duree]);
  const long = largeur * 0.32;
  const translateX = v.interpolate({
    inputRange: [0, 1],
    outputRange: dir > 0 ? [-long, largeur + long] : [largeur + long, -long],
  });
  return (
    <Animated.View
      style={{
        position: 'absolute',
        left: 0,
        top: y * hauteur,
        width: long,
        height: nette ? 3 : 2,
        borderRadius: 2,
        backgroundColor: BLANC,
        opacity: nette ? 0.85 : 0.5,
        borderWidth: 0.5,
        borderColor: 'rgba(47,128,237,0.5)',
        transform: [{translateX}],
      }}
    />
  );
}

/** Traînées d'une rafale (sens `dir`), clignotantes pendant le préavis. */
export const Rafale = memo(function Rafale({dir, annonce, largeur, hauteur}) {
  const clin = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    if (!annonce) {
      clin.setValue(1);
      return undefined;
    }
    const boucle = Animated.loop(
      Animated.sequence([
        Animated.timing(clin, {toValue: 0.25, duration: 220, useNativeDriver: true}),
        Animated.timing(clin, {toValue: 1, duration: 220, useNativeDriver: true}),
      ]),
    );
    boucle.start();
    return () => boucle.stop();
  }, [annonce, clin]);
  if (!largeur || !hauteur) return null;
  const liste = annonce ? TRAINEES.filter((_, i) => i % 2 === 0) : TRAINEES;
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, {opacity: clin}]}>
      {liste.map((y, i) => (
        <Trainee
          key={`${dir}-${annonce ? 'a' : 'r'}-${i}`}
          y={y}
          dir={dir}
          largeur={largeur}
          hauteur={hauteur}
          delai={(i * 137) % 400}
          duree={annonce ? 1100 : 650 + ((i * 53) % 200)}
          nette={!annonce}
        />
      ))}
    </Animated.View>
  );
});
