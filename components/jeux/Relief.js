/**
 * Pièces de relief partagées par les mini-jeux (Pile de colis, Fruits
 * express, Mémoire) : repris d'AppUser (src/components/jeux/Relief.js).
 *
 * App livreur : ni react-native-svg ni module de dégradé natif (et une mise à
 * jour OTA ne peut pas en ajouter). Tout est dessiné en View : dégradés en
 * fines bandes (Degrade), faces en biais par skewX / skewY, ombres et reflets
 * radiaux en ellipses superposées. Même lumière en haut à gauche, même API
 * que dans AppUser.
 *
 *   <Degrade colors locations start end />  à la place de LinearGradient
 *   <Boite3D l h p papier />      colis en perspective cavalière : face avant,
 *                                 dessus et côté droit ombrés, ruban, reflet
 *   <Cube3D taille />             colis en carton vu de trois quarts (lancer)
 *   <OmbreSol largeur hauteur />  ombre portée douce (ellipses superposées)
 *   <Reflet taille />             reflet spéculaire (lumière en haut à gauche)
 *   <Gerbe x y n couleurs />      particules projetées, retombent et s'effacent
 *   <Onde x y n couleur taille /> anneau qui s'élargit (pose ou livraison réussie)
 *
 * Composants mémoïsés : aucun nouveau rendu pendant le mouvement (l'écran
 * bouge leur conteneur).
 */
import React, {memo, useEffect, useRef} from 'react';
import {Animated, Easing, View} from 'react-native';

/** Couleur '#RGB', '#RRGGBB', '#RRGGBBAA', 'rgb()' ou 'rgba()' vers [r, g, b, a]. */
export function rvba(c) {
  const s = String(c || '').trim();
  const m = s.match(/^rgba?\(([^)]+)\)$/i);
  if (m) {
    const p = m[1].split(',').map(x => parseFloat(x));
    return [p[0] || 0, p[1] || 0, p[2] || 0, p.length > 3 && Number.isFinite(p[3]) ? p[3] : 1];
  }
  let h = s.replace('#', '');
  if (h.length === 3 || h.length === 4) h = h.split('').map(x => x + x).join('');
  const v = i => parseInt(h.slice(i, i + 2), 16);
  return [v(0) || 0, v(2) || 0, v(4) || 0, h.length >= 8 ? (v(6) || 0) / 255 : 1];
}

/** Couleur du dégradé à la position u (0 à 1). */
function couleurA(cs, locs, u) {
  if (u <= locs[0]) return cs[0];
  for (let k = 1; k < cs.length; k += 1) {
    if (u <= locs[k]) {
      const f = locs[k] > locs[k - 1] ? (u - locs[k - 1]) / (locs[k] - locs[k - 1]) : 1;
      return cs[k - 1].map((x, j) => x + (cs[k][j] - x) * f);
    }
  }
  return cs[cs.length - 1];
}

/**
 * Dégradé en bandes, mêmes props que LinearGradient (colors, locations,
 * start, end, style, pointerEvents). Sens vertical par défaut ; horizontal
 * si start/end vont surtout de gauche à droite ; un sens diagonal est rendu
 * suivant son axe dominant (vertical à égalité).
 */
export const Degrade = memo(function Degrade({colors, locations, start, end, style, bandes = 16, pointerEvents = 'none', children}) {
  const cs = (colors || []).map(rvba);
  if (cs.length === 0) return <View pointerEvents={pointerEvents} style={style}>{children}</View>;
  if (cs.length === 1) cs.push(cs[0]);
  const locs = locations && locations.length === cs.length ? locations : cs.map((_, i) => i / (cs.length - 1));
  const sx = start?.x ?? 0.5;
  const sy = start?.y ?? 0;
  const ex = end?.x ?? 0.5;
  const ey = end?.y ?? 1;
  const horizontal = Math.abs(ex - sx) > Math.abs(ey - sy);
  const inverse = horizontal ? ex < sx : ey < sy;
  const n = Math.max(2, bandes);
  return (
    <View pointerEvents={pointerEvents} style={[style, {overflow: 'hidden'}]}>
      <View pointerEvents="none" style={{position: 'absolute', left: 0, right: 0, top: 0, bottom: 0, flexDirection: horizontal ? 'row' : 'column'}}>
        {Array.from({length: n}).map((_, i) => {
          const u0 = (i + 0.5) / n;
          const [r, g, b, a] = couleurA(cs, locs, inverse ? 1 - u0 : u0);
          return <View key={i} style={{flex: 1, backgroundColor: `rgba(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)}, ${a.toFixed(3)})`}} />;
        })}
      </View>
      {children}
    </View>
  );
});

/** Hauteur visible du dessus d'une boîte de profondeur p (perspective cavalière). */
export function hauteurDessus(p) {
  return Math.round(p * 0.7);
}

/**
 * Parallélogramme du dessus : base de largeur l en bas à (x, y + hauteur),
 * bord haut décalé de `decalage` px vers la droite (skewX autour du centre).
 */
function Dessus({x, y, l, hauteur, decalage, children, style}) {
  if (hauteur <= 0) return null;
  const angle = Math.atan2(decalage, hauteur);
  return (
    <View
      pointerEvents="none"
      style={[
        {position: 'absolute', left: x + decalage / 2, top: y, width: l, height: hauteur, overflow: 'hidden', transform: [{skewX: `${-angle}rad`}]},
        style,
      ]}>
      {children}
    </View>
  );
}

/**
 * Parallélogramme du côté droit : largeur p, bord gauche de y + monte à
 * y + monte + h, bord droit relevé de `monte` px (skewY autour du centre).
 */
function Cote({x, y, p, h, monte, children}) {
  if (p <= 0) return null;
  const angle = Math.atan2(monte, p);
  return (
    <View
      pointerEvents="none"
      style={{position: 'absolute', left: x, top: y + monte / 2, width: p, height: h, overflow: 'hidden', transform: [{skewY: `${-angle}rad`}]}}>
      {children}
    </View>
  );
}

const PLEIN = {position: 'absolute', left: 0, top: 0, right: 0, bottom: 0};

/**
 * Colis en perspective : face avant l x h (bord bas gauche au coin bas gauche
 * de la vue), dessus et côté droit en retrait de p. La vue mesure
 * (l + p) x (h + hauteurDessus(p)). papier : {fond, clair, ombre, ruban}.
 * motif : 0 uni, 1 pois, 2 rayures. dore : reflets dorés en plus.
 */
export const Boite3D = memo(function Boite3D({l, h, p = 8, papier, motif = 0, dore = false}) {
  const L = Math.max(2, l);
  const py = hauteurDessus(p);
  const W = L + p;
  const H = h + py;
  const ruban = L > 14;
  const xr = L / 2 - 4.5; // ruban de 9 px au milieu de la face avant
  return (
    <View pointerEvents="none" style={{width: W, height: H}}>
      {/* Côté droit (ombre) puis dessus (lumière), enfin la face avant */}
      <Cote x={L} y={0} p={p} h={h} monte={py}>
        <Degrade colors={[papier.ombre, 'rgba(58,42,74,0.85)']} start={{x: 0, y: 0}} end={{x: 1, y: 0}} bandes={4} style={[PLEIN, {backgroundColor: papier.ombre}]} />
      </Cote>
      <Dessus x={0} y={0} l={L} hauteur={py} decalage={p} style={{backgroundColor: papier.clair}}>
        <Degrade colors={['rgba(255,255,255,0.55)', 'rgba(255,255,255,0)']} start={{x: 0, y: 0}} end={{x: 1, y: 0}} bandes={6} style={PLEIN} />
        {ruban && <View style={{position: 'absolute', left: xr, top: 0, bottom: 0, width: 9, backgroundColor: papier.ruban, opacity: 0.9}} />}
      </Dessus>
      <View style={{position: 'absolute', left: 0, top: py, width: L, height: h, overflow: 'hidden'}}>
        <Degrade colors={[papier.clair, papier.fond, papier.ombre]} locations={[0, 0.45, 1]} bandes={10} style={PLEIN} />
        {motif === 1 && L > 40 && (
          <>
            <View style={[pois(2.5), {left: L * 0.16 - 2.5, top: h * 0.55 - 2.5}]} />
            <View style={[pois(2), {left: L * 0.28 - 2, top: h * 0.78 - 2}]} />
            <View style={[pois(2.5), {left: L * 0.84 - 2.5, top: h * 0.5 - 2.5}]} />
            <View style={[pois(2), {left: L * 0.72 - 2, top: h * 0.75 - 2}]} />
          </>
        )}
        {motif === 2 && L > 40 && (
          <>
            <View style={{position: 'absolute', left: L * 0.22, top: 3, width: 3, height: h - 3, backgroundColor: '#FFFFFF', opacity: 0.25}} />
            <View style={{position: 'absolute', left: L * 0.78 - 3, top: 3, width: 3, height: h - 3, backgroundColor: '#FFFFFF', opacity: 0.25}} />
          </>
        )}
        {ruban && (
          <View style={{position: 'absolute', left: xr, top: 0, width: 9, height: h, backgroundColor: papier.ruban, opacity: 0.95}}>
            <Degrade
              colors={['rgba(0,0,0,0.12)', 'rgba(255,255,255,0.35)', 'rgba(255,255,255,0)']}
              locations={[0, 0.35, 1]}
              start={{x: 0, y: 0}}
              end={{x: 1, y: 0}}
              bandes={5}
              style={PLEIN}
            />
          </View>
        )}
        {dore && (
          <>
            <View style={[reflet(L * 0.1, h), {left: L * 0.09, opacity: 0.35}]} />
            <View style={[reflet(L * 0.04, h), {left: L * 0.38, opacity: 0.25}]} />
          </>
        )}
        {/* Arête haute éclairée, arête droite et bas dans l'ombre */}
        <View style={{position: 'absolute', left: 0, top: 0, width: L, height: 1, backgroundColor: 'rgba(255,255,255,0.7)'}} />
        <View style={{position: 'absolute', right: 0, top: 0, width: 1, height: h, backgroundColor: 'rgba(0,0,0,0.12)'}} />
        <View style={{position: 'absolute', left: 0, bottom: 0, width: L, height: 2, backgroundColor: 'rgba(0,0,0,0.14)'}} />
      </View>
    </View>
  );
});

function pois(r) {
  return {position: 'absolute', width: r * 2, height: r * 2, borderRadius: r, backgroundColor: '#FFFFFF', opacity: 0.45};
}

/** Bande de reflet doré inclinée (du bas à gauche vers le haut à droite). */
function reflet(largeur, h) {
  const angle = Math.atan2(largeur * 1.2, Math.max(1, h));
  return {position: 'absolute', top: 0, width: largeur, height: h, backgroundColor: '#FFFFFF', transform: [{skewX: `${angle}rad`}]};
}

/** Colis en carton vu de trois quarts : face avant, dessus, côté, scotch et étiquette orange Pearl Streets. */
export const Cube3D = memo(function Cube3D({taille}) {
  const t = Math.max(8, taille);
  const p = t * 0.22;
  const py = p * 0.75;
  const f = t - p; // côté de la face avant
  const trait = Math.max(1, t * 0.025);
  return (
    <View pointerEvents="none" style={{width: t, height: t}}>
      <Cote x={f} y={0} p={p} h={t - py} monte={py}>
        <Degrade colors={['#A9733C', '#8A5A2B']} start={{x: 0, y: 0}} end={{x: 1, y: 0}} bandes={3} style={PLEIN} />
      </Cote>
      <Dessus x={0} y={0} l={f} hauteur={py} decalage={p}>
        <Degrade colors={['#F6D9AE', '#E7C08A']} start={{x: 0, y: 0}} end={{x: 1, y: 0}} bandes={4} style={PLEIN} />
        <View style={{position: 'absolute', left: f * 0.42, top: 0, bottom: 0, width: f * 0.16, backgroundColor: '#F7E6C4', opacity: 0.95}} />
      </Dessus>
      <View style={{position: 'absolute', left: 0, top: py, width: f, height: t - py, overflow: 'hidden'}}>
        <Degrade colors={['#E9BE85', '#C38A4C']} start={{x: 0, y: 0}} end={{x: 1, y: 1}} bandes={8} style={PLEIN} />
        {/* Scotch sur la face avant */}
        <View style={{position: 'absolute', left: f * 0.42, top: 0, width: f * 0.16, bottom: 0, backgroundColor: '#F7E6C4', opacity: 0.9}} />
        {/* Étiquette orange Pearl Streets */}
        <View style={{position: 'absolute', left: f * 0.62, top: t * 0.66 - py, width: f * 0.32, height: t * 0.2, borderRadius: t * 0.03, backgroundColor: '#FF6A13'}} />
        <View style={{position: 'absolute', left: f * 0.66, top: t * 0.71 - py, width: f * 0.2, height: trait, backgroundColor: '#FFFFFF'}} />
        <View style={{position: 'absolute', left: f * 0.66, top: t * 0.77 - py, width: f * 0.13, height: trait, backgroundColor: '#FFFFFF'}} />
        <View style={{position: 'absolute', left: 0, top: 0, width: f, height: 1, backgroundColor: 'rgba(255,255,255,0.6)'}} />
        <View style={{...PLEIN, borderWidth: Math.max(1, t * 0.03), borderColor: 'rgba(138,90,43,0.5)'}} />
      </View>
    </View>
  );
});

// Ellipses superposées (échelle, part de l'opacité) : bord transparent, cœur plus sombre.
const COUCHES_OMBRE = [
  [1, 0.22],
  [0.82, 0.24],
  [0.62, 0.26],
  [0.4, 0.28],
];

/** Ombre portée douce : ellipses noires superposées, plus claires vers les bords. */
export const OmbreSol = memo(function OmbreSol({largeur, hauteur, opacite = 0.32, style}) {
  const l = Math.max(2, largeur);
  const h = Math.max(2, hauteur);
  return (
    <View pointerEvents="none" style={[{width: l, height: h}, style]}>
      {COUCHES_OMBRE.map(([e, part], i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: (l * (1 - e)) / 2,
            top: (h * (1 - e)) / 2,
            width: l * e,
            height: h * e,
            borderRadius: (l * e) / 2,
            backgroundColor: '#1B1530',
            opacity: opacite * part * 1.25,
          }}
        />
      ))}
    </View>
  );
});

// Reflet : ellipses blanches centrées à 34 % / 30 % (rayons 26 % / 22 % de la taille).
const COUCHES_REFLET = [
  [1, 0.12],
  [0.7, 0.2],
  [0.42, 0.36],
];

/** Reflet spéculaire d'un objet rond de diamètre `taille` (lumière en haut à gauche). */
export const Reflet = memo(function Reflet({taille, style, force = 0.75}) {
  const d = Math.max(4, taille);
  const cx = d * 0.34;
  const cy = d * 0.3;
  const rx = d * 0.26;
  const ry = d * 0.22;
  return (
    <View pointerEvents="none" style={[{position: 'absolute', width: d, height: d}, style]}>
      {COUCHES_REFLET.map(([e, part], i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: cx - rx * e,
            top: cy - ry * e,
            width: rx * e * 2,
            height: ry * e * 2,
            borderRadius: rx * e,
            backgroundColor: '#FFFFFF',
            opacity: force * part,
          }}
        />
      ))}
    </View>
  );
});

// Particules précalculées : direction, portée et taille stables (aucun hasard au rendu).
const PARTICULES = Array.from({length: 16}, (_, i) => {
  const a = (i / 16) * Math.PI * 2 + ((i * 7) % 5) * 0.09;
  return {dx: Math.cos(a), dy: Math.sin(a) - 0.35, loin: 0.6 + ((i * 13) % 7) / 10, taille: 0.7 + ((i * 5) % 4) * 0.2, carre: i % 3 === 0};
});

/**
 * Gerbe de particules autour de (x, y), rejouée à chaque nouveau `n` :
 * projetées, retombent (gravité) et s'effacent. Animation native seulement.
 */
export const Gerbe = memo(function Gerbe({x, y, n, couleurs = ['#FF6A13', '#F2B705'], nombre = 12, portee = 60, taille = 7, duree = 760}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    const anim = Animated.timing(v, {toValue: 1, duration: duree, easing: Easing.out(Easing.quad), useNativeDriver: true});
    anim.start();
    return () => anim.stop();
  }, [n, v, duree]);
  const opacite = v.interpolate({inputRange: [0, 0.1, 0.7, 1], outputRange: [0, 1, 0.9, 0]});
  return (
    <View pointerEvents="none" style={{position: 'absolute', left: x, top: y, width: 0, height: 0}}>
      {PARTICULES.slice(0, Math.min(16, nombre)).map((q, i) => {
        const s = taille * q.taille;
        return (
          <Animated.View
            key={i}
            style={{
              position: 'absolute',
              left: -s / 2,
              top: -s / 2,
              width: s,
              height: q.carre ? s * 0.6 : s,
              borderRadius: q.carre ? 1 : s / 2,
              backgroundColor: couleurs[i % couleurs.length],
              opacity: opacite,
              transform: [
                {translateX: v.interpolate({inputRange: [0, 1], outputRange: [0, q.dx * portee * q.loin]})},
                {
                  translateY: v.interpolate({
                    inputRange: [0, 0.5, 1],
                    outputRange: [0, q.dy * portee * q.loin * 0.85, q.dy * portee * q.loin + portee * 0.55],
                  }),
                },
                {rotate: v.interpolate({inputRange: [0, 1], outputRange: ['0deg', `${(i % 2 ? 1 : -1) * 220}deg`]})},
              ],
            }}
          />
        );
      })}
    </View>
  );
});

/** Anneau qui s'élargit et s'efface autour de (x, y), rejoué à chaque nouveau `n`. */
export const Onde = memo(function Onde({x, y, n, couleur = '#FF6A13', taille = 80, aplati = 1}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    v.setValue(0);
    const anim = Animated.timing(v, {toValue: 1, duration: 520, easing: Easing.out(Easing.cubic), useNativeDriver: true});
    anim.start();
    return () => anim.stop();
  }, [n, v]);
  return (
    <Animated.View
      pointerEvents="none"
      style={{
        position: 'absolute',
        left: x - taille / 2,
        top: y - taille / 2,
        width: taille,
        height: taille,
        borderRadius: taille / 2,
        borderWidth: 3,
        borderColor: couleur,
        opacity: v.interpolate({inputRange: [0, 0.2, 1], outputRange: [0, 0.9, 0]}),
        transform: [{scaleY: aplati}, {scale: v.interpolate({inputRange: [0, 1], outputRange: [0.3, 1.25]})}],
      }}
    />
  );
});
