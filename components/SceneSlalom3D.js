/**
 * Rendu 3D du « Slalom urbain » : rue en perspective, vue de derrière le livreur.
 *
 * Aucune bibliothèque 3D : des View posées et déformées par Reanimated (fil
 * d'interface, 60 images par seconde). Projection « trou d'épingle » et
 * formes de base : voir slalom/projection.js. Décor (ciel, rue, rails, façades,
 * quartiers, brume) : slalom/Decor.js. Livreur et policier : slalom/Livreur.js.
 *
 * Objets du parcours : chaque véhicule est un volume (Volume) dessiné en
 * trois faces sous une lumière fixe (haut, un peu à droite) : face vers la
 * caméra, flanc visible (gauche ou droit selon la voie) et toit, plus son
 * ombre portée au sol. Tramways Pearl Streets (blanc et orange, plusieurs
 * voitures bout à bout), camionnettes de livraison Pearl Streets orange au
 * petit logo, voitures, rampes. Plots, barrières, échafaudages et piétons
 * restent des silhouettes plates, avec leur ombre. Les objets sont redessinés
 * par React seulement quand la liste change ; leur position est calculée à
 * chaque image depuis `monde`. Les passants, mamies et voitures qui
 * traversent se placent selon le temps de jeu `monde.tj` (voir xMobile dans
 * utils/jeux/slalom.js).
 *
 * `geo` (partagé) : {W, H, cx, hy, f, camH, recul}. `monde` (partagé) :
 * {d, tj, jx, jy, sol, acc, tilt, aim, inv, t, pol, treb, vit, cad, jxp, pris},
 * écrit par l'écran à chaque image.
 */
import React, {memo} from 'react';
import {View, Text, Image, StyleSheet} from 'react-native';
import Animated, {useAnimatedStyle} from 'react-native-reanimated';
import {Ionicons} from '@expo/vector-icons';
import {COULEURS_JEUX as C} from '../utils/jeux/commun';
import {LOGO_PEARL} from './jeux/FondJeu';
import {LARGEUR_VOIE, VOIES, PORTEE_AIMANT, zRelatif} from '../utils/jeux/slalom';
import {BASE, PLAN_PROCHE, clamp, echelle, visibilite, affine, projeter, quadVertical, quadHorizontal, para3, teintes} from './slalom/projection';
import {CACHE, U, poser} from './slalom/Decor';

export {Decor, Brume} from './slalom/Decor';
export {Coureur, Policier} from './slalom/Livreur';

export const RECUL = 7; // m entre la caméra et le coureur

/** Géométrie de la scène selon la taille de la zone de jeu. */
export function geometrie(W, H) {
  const s0 = (0.88 * W) / (VOIES * LARGEUR_VOIE); // px par m à hauteur du livreur
  const hy = Math.round(H * 0.3);
  const yJoueur = H * 0.82;
  return {W, H, cx: W / 2, hy, f: s0 * RECUL, camH: (yJoueur - hy) / s0, recul: RECUL};
}

/** Distance devant le livreur (version worklet de zRelatif). */
function zObjet(o, d) {
  'worklet';
  return (o.z - d) * (1 + (o.r || 0));
}

/**
 * Position latérale (m) d'un objet : voie fixe, ou position de l'obstacle qui
 * traverse la rue (selon le temps de jeu `tj`), plus le glissement d'un
 * obstacle écarté par un choc.
 */
function xMetres(o, m) {
  'worklet';
  let x = (o.voie - 1) * LARGEUR_VOIE;
  if (o.mobile) {
    const dt = m.tj - o.tau;
    const xv = o.x0 + o.vx * (dt > 0 ? dt : 0);
    const fin = 2 - o.x0;
    x = ((o.vx > 0 ? Math.min(xv, fin) : Math.max(xv, fin)) - 1) * LARGEUR_VOIE;
  }
  if (o.ej) x += o.ej.sens * Math.min(Math.max(0, m.t - o.ej.t0) * 6, 7);
  return x;
}

/** Inclinaison (degrés) et transparence d'un obstacle écarté par un choc. */
function chute(o, m) {
  'worklet';
  if (!o.ej) return {rot: 0, fondu: 1};
  const dt = Math.max(0, m.t - o.ej.t0);
  return {rot: o.ej.sens * Math.min(dt * 260, 75), fondu: clamp(1.6 - dt, 0, 1)};
}

function fondu(o, m) {
  'worklet';
  return o.ej ? clamp(1.6 - Math.max(0, m.t - o.ej.t0), 0, 1) : 1;
}

/** Comme poser, suivi d'une rotation. */
function poserTourne(px, py, kx, ky, bw, bh, rot) {
  'worklet';
  return [{translateX: px - bw / 2}, {translateY: py - bh / 2 - (ky * bh) / 2}, {scaleX: kx}, {scaleY: ky}, {rotate: `${rot}deg`}];
}

// Volumes ---------------------------------------------------------------

/**
 * Une face d'un volume (boîte alignée sur la rue) de l'objet `o`.
 * `sp` : {x: décalage latéral, hw: demi-largeur, y0, y1: bas et haut,
 * z0, z1: début et fin depuis l'avant de l'objet, pente: toit en rampe,
 * lod: au-delà de cette distance la face (un détail) n'est pas dessinée}.
 * `type` : avant (face vers la caméra, View de base de 2 hw x (y1 - y0) m,
 * avec ses détails en enfants), toitP / toitT, flancP / flancT
 * (parallélogramme et triangle), rampe (flanc triangulaire d'une rampe),
 * montant (trait vertical sur le flanc, en z0), ombre (au sol), sprite
 * (View posée debout en z0, de 2 hw x (y1 - y0) m).
 */
const Face = memo(function Face({geo, monde, o, sp, type, style: base, children}) {
  const bw = sp.hw * 2 * U;
  const bh = (sp.y1 - sp.y0) * U;
  const anim = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const z0 = zObjet(o, m.d);
    const zn = z0 + sp.z0;
    const zf = z0 + sp.z1;
    const op = visibilite(zn, zf) * fondu(o, m);
    if (op <= 0) return CACHE;
    if (sp.lod && zn > sp.lod) return CACHE;
    const X = xMetres(o, m) + sp.x;
    const Xg = X - sp.hw;
    const Xd = X + sp.hw;
    let t = null;
    if (type === 'avant' || type === 'sprite') {
      if (zn < -g.recul + PLAN_PROCHE) return CACHE;
      const s = echelle(g, zn);
      if (!s) return CACHE;
      const k = s / U;
      t = poser(g.cx + X * s, g.hy + (g.camH - sp.y0) * s, k, k, bw, bh);
    } else if (type === 'toitP' || type === 'toitT') {
      const q = quadHorizontal(g, Xg, Xd, zn, zf, sp.pente ? sp.y0 : sp.y1, sp.y1);
      if (q) t = type === 'toitP' ? q.para : q.tri;
    } else if (type === 'ombre') {
      // Lumière en haut à droite : l'ombre part à gauche et vers l'avant.
      const dx = 0.12 + 0.18 * sp.y1;
      t = para3(g, Xg - dx, 0, zn - 0.15, Xd + 0.08, 0, zn - 0.15, Xg - dx, 0, zf + 0.3 * sp.y1);
    } else {
      // Flanc tourné vers l'axe : gauche si l'objet est à droite, et inversement.
      let Xs = 0;
      if (Xg > 0.02) Xs = Xg;
      else if (Xd < -0.02) Xs = Xd;
      else return CACHE;
      if (type === 'flancP' || type === 'flancT') {
        const q = quadVertical(g, Xs, zn, zf, sp.y0, sp.y1, sp.y0, sp.y1);
        if (q) t = type === 'flancP' ? q.para : q.tri;
      } else if (type === 'rampe') {
        const a = projeter(g, Xs, sp.y1, zf);
        const b = projeter(g, Xs, sp.y0, zf);
        const c = projeter(g, Xs, sp.y0, Math.max(zn, -g.recul + PLAN_PROCHE));
        if (a && b && c) t = affine(false, a[0], a[1], b[0], b[1], c[0], c[1]);
      } else if (type === 'montant') {
        if (zn < -g.recul + PLAN_PROCHE) return CACHE;
        const s = echelle(g, zn);
        if (!s) return CACHE;
        const k = s / U;
        t = poser(g.cx + Xs * s, g.hy + (g.camH - sp.y0) * s, k, k, MONTANT, bh);
      }
    }
    if (!t) return CACHE;
    return {opacity: op, transform: t};
  });
  if (type === 'avant' || type === 'sprite') {
    return (
      <Animated.View pointerEvents="none" style={[styles.avant, {width: bw, height: bh}, base, anim]}>
        {children}
      </Animated.View>
    );
  }
  if (type === 'montant') {
    return <Animated.View pointerEvents="none" style={[styles.montant, {height: bh}, base, anim]} />;
  }
  const tri = type === 'toitT' || type === 'flancT' || type === 'rampe';
  return (
    <Animated.View pointerEvents="none" style={[tri ? styles.triangle : styles.rectangle, base, anim]}>
      {tri ? null : children}
    </Animated.View>
  );
});

const MONTANT = 3; // px de large (dessin de base)

/** Couleur d'un triangle (bordure basse de la View vide). */
function coulTri(c) {
  return {borderBottomColor: c};
}

/** Côté visible du flanc selon la voie : lumière en haut à droite. */
function couleurFlanc(o, T) {
  return o.voie === 0 ? T.flancD : T.flancG;
}

/**
 * Boîte complète : ombre (si `ombre`), toit, flanc, face avant (et ses
 * enfants). Les détails du flanc (bandes, montants) se posent après.
 */
function Boite({geo, monde, o, sp, T, ombre, avant, styleAvant}) {
  const flanc = couleurFlanc(o, T);
  return (
    <>
      {ombre && <Face geo={geo} monde={monde} o={o} sp={sp} type="ombre" style={styles.ombreSol} />}
      <Face geo={geo} monde={monde} o={o} sp={sp} type="toitP" style={{backgroundColor: T.toit}} />
      <Face geo={geo} monde={monde} o={o} sp={sp} type="toitT" style={coulTri(T.toit)} />
      <Face geo={geo} monde={monde} o={o} sp={sp} type="flancP" style={{backgroundColor: flanc}} />
      <Face geo={geo} monde={monde} o={o} sp={sp} type="flancT" style={coulTri(flanc)} />
      <Face geo={geo} monde={monde} o={o} sp={sp} type="avant" style={[{backgroundColor: T.face}, styleAvant]}>
        {avant}
      </Face>
    </>
  );
}

/** Bande peinte le long du flanc (vitres, jupe orange, roues) : parallélogramme et triangle. */
function Bande({geo, monde, o, sp, couleur, seulPara, style}) {
  return (
    <>
      <Face geo={geo} monde={monde} o={o} sp={sp} type="flancP" style={[{backgroundColor: couleur}, style]} />
      {!seulPara && <Face geo={geo} monde={monde} o={o} sp={sp} type="flancT" style={coulTri(couleur)} />}
    </>
  );
}

const CARROSSERIES = ['#D63B2F', '#2F6FD6', '#E9B10C', '#7E5FD9', '#2E9E6F', '#3B3F55'];
const VITRE = '#22304A';
const ORANGE = '#FF6A13';

/** Voiture garée (vue de l'arrière) ou qui arrive en face (vue de l'avant). */
const Voiture = memo(function Voiture({geo, monde, o}) {
  const T = teintes(CARROSSERIES[o.variante % CARROSSERIES.length]);
  const enFace = o.r > 0;
  const caisse = {x: 0, hw: 0.88, y0: 0, y1: 0.82, z0: 0, z1: o.longueur};
  const habitacle = {x: 0, hw: 0.74, y0: 0.82, y1: 1.35, z0: enFace ? 1.3 : 1.1, z1: enFace ? 3.4 : 3.2};
  const flancCaisse = {...caisse, y0: 0.22};
  const roue1 = {x: 0, hw: 0.9, y0: 0, y1: 0.62, z0: 0.55, z1: 1.25, lod: 45};
  const roue2 = {...roue1, z0: 3.2, z1: 3.9};
  const feu = enFace ? styles.phare : styles.feuArriere;
  const flanc = couleurFlanc(o, T);
  return (
    <>
      <Face geo={geo} monde={monde} o={o} sp={caisse} type="ombre" style={styles.ombreSol} />
      <Face geo={geo} monde={monde} o={o} sp={caisse} type="toitP" style={{backgroundColor: T.toit}} />
      <Face geo={geo} monde={monde} o={o} sp={caisse} type="toitT" style={coulTri(T.toit)} />
      <Bande geo={geo} monde={monde} o={o} sp={flancCaisse} couleur={flanc} />
      <Bande geo={geo} monde={monde} o={o} sp={roue1} couleur="#1C1D26" seulPara style={styles.roueFlanc} />
      <Bande geo={geo} monde={monde} o={o} sp={roue2} couleur="#1C1D26" seulPara style={styles.roueFlanc} />
      <Face geo={geo} monde={monde} o={o} sp={caisse} type="avant" style={styles.transparent}>
        <View style={[styles.caisseArriere, {backgroundColor: T.face}]}>
          <View style={styles.reflet} />
          <View style={[feu, {left: 3}]} />
          <View style={[feu, {right: 3}]} />
          {enFace ? <View style={styles.calandre} /> : <View style={styles.plaque} />}
        </View>
        <View style={[styles.pneu, {left: 3}]} />
        <View style={[styles.pneu, {right: 3}]} />
        <View style={styles.dessous} />
      </Face>
      <Face geo={geo} monde={monde} o={o} sp={habitacle} type="toitP" style={{backgroundColor: T.toit}} />
      <Face geo={geo} monde={monde} o={o} sp={habitacle} type="toitT" style={coulTri(T.toit)} />
      <Bande geo={geo} monde={monde} o={o} sp={habitacle} couleur={VITRE} />
      <Face geo={geo} monde={monde} o={o} sp={habitacle} type="avant" style={{backgroundColor: T.face}}>
        <View style={[styles.lunette, enFace && styles.pareBrise]}>
          <View style={styles.refletVitre} />
        </View>
      </Face>
    </>
  );
});

const T_CAMION = teintes(ORANGE);

/** Camionnette de livraison Pearl Streets orange, petit logo sur les portes arrière. */
const Camionnette = memo(function Camionnette({geo, monde, o}) {
  const enFace = o.r > 0;
  const cabine = {x: 0, hw: 0.97, y0: 0, y1: 2.05, z0: 0, z1: 1.9};
  const caisse = {x: 0, hw: 1.0, y0: 0, y1: o.h, z0: enFace ? 1.9 : 0, z1: o.longueur};
  const bandeBlanche = {...caisse, y0: 1.25, y1: 1.45, lod: 55};
  const jupe = {...caisse, y0: 0, y1: 0.42, lod: 55};
  const roue1 = {x: 0, hw: 1.02, y0: 0, y1: 0.7, z0: enFace ? 0.6 : 1.1, z1: enFace ? 1.4 : 1.9, lod: 45};
  const roue2 = {...roue1, z0: 6.0, z1: 6.8};
  return (
    <>
      <Face geo={geo} monde={monde} o={o} sp={{...caisse, z0: 0}} type="ombre" style={styles.ombreSol} />
      <Boite
        geo={geo}
        monde={monde}
        o={o}
        sp={caisse}
        T={T_CAMION}
        avant={
          enFace ? null : (
            <>
              <View style={styles.portesCamion}>
                <View style={styles.porteCamion} />
                <View style={styles.porteCamion} />
              </View>
              <View style={styles.plaqueLogo}>
                <Image source={LOGO_PEARL} style={styles.logoCamion} resizeMode="contain" />
              </View>
              <View style={[styles.feuCamion, {left: 2}]} />
              <View style={[styles.feuCamion, {right: 2}]} />
              <View style={styles.parechocs} />
              <View style={styles.dessous} />
              <View style={[styles.pneu, styles.pneuCamion, {left: 6}]} />
              <View style={[styles.pneu, styles.pneuCamion, {right: 6}]} />
            </>
          )
        }
      />
      <Bande geo={geo} monde={monde} o={o} sp={bandeBlanche} couleur="#FFFFFF" />
      <Bande geo={geo} monde={monde} o={o} sp={jupe} couleur="#2A2B36" />
      <Bande geo={geo} monde={monde} o={o} sp={roue1} couleur="#16171F" seulPara style={styles.roueFlanc} />
      <Bande geo={geo} monde={monde} o={o} sp={roue2} couleur="#16171F" seulPara style={styles.roueFlanc} />
      {enFace && (
        <Boite
          geo={geo}
          monde={monde}
          o={o}
          sp={cabine}
          T={T_CAMION}
          avant={
            <>
              <View style={styles.pareBriseCamion}>
                <View style={styles.refletVitre} />
              </View>
              <View style={[styles.phare, styles.phareCamion, {left: 4}]} />
              <View style={[styles.phare, styles.phareCamion, {right: 4}]} />
              <View style={styles.calandreCamion} />
              <View style={[styles.pneu, styles.pneuCamion, {left: 6}]} />
              <View style={[styles.pneu, styles.pneuCamion, {right: 6}]} />
            </>
          }
        />
      )}
    </>
  );
});

const T_TRAM = {toit: '#E6E9F0', face: '#F5F6F9', flancG: '#BEC3CF', flancD: '#D8DBE3'};

/**
 * Voiture de tramway Pearl Streets : caisse blanche, vitres sombres sur le
 * flanc, jupe orange, grande vitre frontale. Les voitures d'une rame sont
 * bout à bout (wagon 0 : la plus proche) ; une rame qui arrive en face a
 * ses phares allumés et son pantographe levé.
 */
const Tram = memo(function Tram({geo, monde, o}) {
  const enFace = o.r > 0;
  const L = o.longueur;
  const caisse = {x: 0, hw: 1.06, y0: 0.1, y1: o.h, z0: 0, z1: L};
  const vitres = {...caisse, y0: 1.25, y1: 2.4, z0: 0.6, z1: L - 0.6, lod: 60};
  const jupe = {...caisse, y0: 0.1, y1: 0.72, lod: 60};
  const bandeau = {...caisse, y0: 2.55, y1: 2.68, lod: 50};
  const porte1 = {...caisse, y0: 0.2, y1: 2.45, z0: L * 0.3, lod: 40};
  const porte2 = {...porte1, z0: L * 0.7};
  const soufflet = {...caisse, y0: 0.3, y1: 2.7, z0: 0.12, lod: 40};
  const panto = {x: 0, hw: 0.6, y0: o.h, y1: o.h + 0.75, z0: L * 0.5, z1: L * 0.5 + 0.3, lod: 60};
  const tete = o.wagon === 0;
  return (
    <>
      <Boite
        geo={geo}
        monde={monde}
        o={o}
        sp={caisse}
        T={T_TRAM}
        ombre
        avant={
          <>
            <View style={styles.tramGirouette}>
              <Image source={LOGO_PEARL} style={styles.logoTram} resizeMode="contain" />
            </View>
            <View style={[styles.tramVitre, !tete && styles.tramIntercirculation]}>
              <View style={styles.refletVitre} />
            </View>
            <View style={styles.tramBas} />
            <View style={[enFace ? styles.phare : styles.feuArriere, styles.feuTram, {left: 5}]} />
            <View style={[enFace ? styles.phare : styles.feuArriere, styles.feuTram, {right: 5}]} />
            <View style={styles.attelage} />
          </>
        }
      />
      <Bande geo={geo} monde={monde} o={o} sp={vitres} couleur={VITRE} />
      <Bande geo={geo} monde={monde} o={o} sp={jupe} couleur={ORANGE} />
      <Bande geo={geo} monde={monde} o={o} sp={bandeau} couleur={ORANGE} />
      <Face geo={geo} monde={monde} o={o} sp={porte1} type="montant" style={styles.montantPorte} />
      <Face geo={geo} monde={monde} o={o} sp={porte2} type="montant" style={styles.montantPorte} />
      {!tete && <Face geo={geo} monde={monde} o={o} sp={soufflet} type="montant" style={styles.montantSoufflet} />}
      {enFace && tete && (
        <Face geo={geo} monde={monde} o={o} sp={panto} type="sprite" style={styles.transparent}>
          <View style={styles.pantoBras} />
          <View style={[styles.pantoBras, styles.pantoBras2]} />
          <View style={styles.pantoArchet} />
        </Face>
      )}
    </>
  );
});

/** Rampe de chargement jaune : monter sur le toit de la camionnette ou du tram. */
const Rampe = memo(function Rampe({geo, monde, o}) {
  const sp = {x: 0, hw: o.type === 'rampeTram' ? 1.02 : 0.95, y0: 0, y1: o.h, z0: 0, z1: o.longueur, pente: true};
  const flanc = o.voie === 0 ? '#B88A00' : '#9C7500';
  return (
    <>
      <Face geo={geo} monde={monde} o={o} sp={sp} type="ombre" style={styles.ombreSol} />
      <Face geo={geo} monde={monde} o={o} sp={sp} type="rampe" style={coulTri(flanc)} />
      <Face geo={geo} monde={monde} o={o} sp={sp} type="toitP" style={styles.rampeDessus}>
        <View style={styles.rampeBord} />
        <View style={[styles.rampeBord, styles.rampeBordD]} />
      </Face>
      <Face geo={geo} monde={monde} o={o} sp={sp} type="toitT" style={coulTri('#F2B705')} />
    </>
  );
});

/** Voiture qui traverse la rue : vue de côté, caisse et habitacle en volume. */
const VoitureTravers = memo(function VoitureTravers({geo, monde, o}) {
  const T = teintes(CARROSSERIES[o.variante % CARROSSERIES.length]);
  const avantDroite = o.sens > 0;
  const caisse = {x: 0, hw: 2.25, y0: 0, y1: 0.85, z0: 0, z1: o.longueur};
  const habitacle = {x: avantDroite ? -0.2 : 0.2, hw: 1.2, y0: 0.85, y1: 1.35, z0: 0.3, z1: o.longueur - 0.3};
  return (
    <>
      <Boite
        geo={geo}
        monde={monde}
        o={o}
        sp={caisse}
        T={T}
        ombre
        styleAvant={styles.transparent}
        avant={
          <>
            <View style={[styles.caisseCote, {backgroundColor: T.face}]}>
              <View style={styles.reflet} />
              <View style={[styles.phareCote, avantDroite ? {right: 3} : {left: 3}]} />
              <View style={[styles.phareCote, styles.feuCote, avantDroite ? {left: 3} : {right: 3}]} />
              <View style={styles.poignee} />
              <View style={[styles.poignee, {left: '58%'}]} />
            </View>
            <View style={[styles.roueCote, {left: '14%'}]} />
            <View style={[styles.roueCote, {right: '14%'}]} />
          </>
        }
      />
      <Boite
        geo={geo}
        monde={monde}
        o={o}
        sp={habitacle}
        T={T}
        avant={
          <View style={styles.vitresCote}>
            <View style={styles.vitreCote} />
            <View style={styles.vitreCote} />
          </View>
        }
      />
    </>
  );
});

// Silhouettes plates ----------------------------------------------------

/** Ombre ronde au sol sous un objet plat (plot, barrière, piéton). */
const OmbreRonde = memo(function OmbreRonde({geo, monde, o, large, decal = 0}) {
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = zObjet(o, m.d) + decal;
    const op = visibilite(zr) * fondu(o, m);
    if (op <= 0 || zr > 55) return CACHE;
    const s = echelle(g, zr);
    if (!s) return CACHE;
    const X = xMetres(o, m) - 0.12;
    return {
      opacity: op,
      transform: poser(g.cx + X * s, g.hy + g.camH * s + 0.18 * s, (s * large) / 40, (s * 0.36) / 12, 40, 12),
    };
  });
  return <Animated.View pointerEvents="none" style={[styles.ombreRonde, style]} />;
});

/**
 * Tranche plate d'un objet : face verticale (largeur x hauteur, en m) à
 * `decal` m derrière l'avant de l'objet.
 */
const Tranche = memo(function Tranche({geo, monde, o, decal, largeur, hauteur, style: styleBase, children}) {
  const bw = largeur * U;
  const bh = hauteur * U;
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = zObjet(o, m.d) + decal;
    const ch = chute(o, m);
    const op = visibilite(zr) * ch.fondu;
    if (op <= 0) return CACHE;
    const s = echelle(g, zr);
    if (!s) return CACHE;
    const X = xMetres(o, m);
    const k = s / U;
    return {
      opacity: op,
      transform: poserTourne(g.cx + X * s, g.hy + g.camH * s, k, k, bw, bh, ch.rot),
    };
  });
  return (
    <Animated.View pointerEvents="none" style={[styles.tranche, {width: bw, height: bh}, styleBase, style]}>
      {children}
    </Animated.View>
  );
});

const MANTEAUX = ['#B55D86', '#6BA7C9', '#C9A34E', '#8E6CEF'];
const VESTES = ['#E74C3C', '#2F80ED', '#F2B705', '#30334F'];
const CHEVEUX = ['#3A2A1E', '#C98B4B', '#1E1E24', '#7B4B2A'];
const PEAU = '#F1C7A0';
const JEAN = '#3A3D6B';
const IMMOBILE = {transform: [{rotate: '0deg'}]};

/** Vrai si le personnage est dessiné (mêmes conditions que son style). */
function persoVisible(o, g, m) {
  'worklet';
  const zr = zObjet(o, m.d);
  return visibilite(zr) * chute(o, m).fondu > 0 && echelle(g, zr) > 0;
}

/** Mamie, passant ou ouvrier de chantier : un petit personnage qui marche. */
const Personnage = memo(function Personnage({geo, monde, o}) {
  const bw = 28;
  const bh = o.h * U;
  const mam = o.type === 'mamie';
  const ouv = o.type === 'ouvrier';
  const v = o.variante % 4;
  const haut = ouv ? '#FF6A13' : mam ? MANTEAUX[v] : VESTES[v];
  const cheveux = mam ? '#E8E8EE' : CHEVEUX[v];
  const jambe = bh * 0.46;
  const cadence = mam ? 4 : 7;
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    const zr = zObjet(o, m.d);
    const ch = chute(o, m);
    const op = visibilite(zr) * ch.fondu;
    if (op <= 0) return CACHE;
    const s = echelle(g, zr);
    if (!s) return CACHE;
    const X = xMetres(o, m);
    const k = s / U;
    const bond = ouv ? 0 : 0.05 * Math.abs(Math.sin(m.t * cadence + o.id));
    return {
      opacity: op,
      transform: poserTourne(g.cx + X * s, g.hy + (g.camH - bond) * s, k, k, bw, bh, ch.rot),
    };
  });
  const jambeG = useAnimatedStyle(() => {
    if (ouv || !persoVisible(o, geo.value, monde.value)) return IMMOBILE;
    const a = Math.sin(monde.value.t * cadence + o.id) * (mam ? 14 : 28);
    return {transform: [{translateY: -jambe / 2}, {rotate: `${a}deg`}, {translateY: jambe / 2}]};
  });
  const jambeD = useAnimatedStyle(() => {
    if (ouv || !persoVisible(o, geo.value, monde.value)) return IMMOBILE;
    const a = -Math.sin(monde.value.t * cadence + o.id) * (mam ? 14 : 28);
    return {transform: [{translateY: -jambe / 2}, {rotate: `${a}deg`}, {translateY: jambe / 2}]};
  });
  return (
    <>
      <OmbreRonde geo={geo} monde={monde} o={o} large={0.8} />
      <Animated.View pointerEvents="none" style={[styles.perso, {width: bw, height: bh}, style]}>
        <Animated.View style={[styles.jambe, {left: 6, top: bh * 0.52, height: jambe, backgroundColor: mam ? '#D9C9B6' : JEAN}, jambeG]}>
          <View style={styles.chaussure} />
        </Animated.View>
        <Animated.View style={[styles.jambe, {left: 14, top: bh * 0.52, height: jambe, backgroundColor: mam ? '#D9C9B6' : JEAN}, jambeD]}>
          <View style={styles.chaussure} />
        </Animated.View>
        <View
          style={[
            styles.torse,
            {
              top: 12,
              height: bh * (mam ? 0.46 : 0.36),
              backgroundColor: haut,
              borderBottomLeftRadius: mam ? 2 : 6,
              borderBottomRightRadius: mam ? 2 : 6,
              left: mam ? 3 : 4,
              right: mam ? 3 : 4,
            },
          ]}>
          <View style={styles.torseOmbre} />
          {ouv && (
            <>
              <View style={styles.bandeGilet} />
              <View style={[styles.bandeGilet, {top: 16}]} />
            </>
          )}
        </View>
        <View style={[styles.bras, {left: 0, top: 14, height: bh * 0.3, backgroundColor: haut}]} />
        <View style={[styles.bras, {left: 23, top: 14, height: bh * 0.3, backgroundColor: haut}]} />
        <View style={styles.tete} />
        <View
          style={[
            styles.cheveux,
            {backgroundColor: ouv ? '#F2B705' : cheveux, height: ouv ? 8 : 6, top: ouv ? -1 : 0, left: ouv ? 6 : 7.5, width: ouv ? 16 : 13},
          ]}
        />
        {mam && <View style={styles.chignon} />}
        {mam && <View style={styles.canne} />}
        {mam && <View style={styles.sacMain} />}
        {ouv && <View style={styles.pelle} />}
      </Animated.View>
    </>
  );
});

// Mémorisé : quand la liste d'objets change, les obstacles déjà là ne sont
// pas redessinés (leurs faces et leurs styles animés restent en place).
const Obstacle = memo(function Obstacle({geo, monde, o}) {
  if (o.type === 'mamie' || o.type === 'passant' || o.type === 'ouvrier') return <Personnage geo={geo} monde={monde} o={o} />;
  if (o.type === 'voitureTraverse') return <VoitureTravers geo={geo} monde={monde} o={o} />;
  if (o.type === 'voiture') return <Voiture geo={geo} monde={monde} o={o} />;
  if (o.type === 'camionnette') return <Camionnette geo={geo} monde={monde} o={o} />;
  if (o.type === 'tram') return <Tram geo={geo} monde={monde} o={o} />;
  if (o.type === 'rampe' || o.type === 'rampeTram') return <Rampe geo={geo} monde={monde} o={o} />;
  if (o.type === 'plot') {
    return (
      <>
        <OmbreRonde geo={geo} monde={monde} o={o} large={0.75} decal={0.25} />
        <Tranche geo={geo} monde={monde} o={o} decal={0.25} largeur={0.7} hauteur={o.h}>
          <View style={styles.plot} />
          <View style={styles.plotOmbre} />
          <View style={styles.plotBande} />
          <View style={styles.plotSocle} />
        </Tranche>
      </>
    );
  }
  if (o.type === 'barriere') {
    return (
      <>
        <OmbreRonde geo={geo} monde={monde} o={o} large={2.0} decal={0.2} />
        <Tranche geo={geo} monde={monde} o={o} decal={0.2} largeur={1.9} hauteur={o.h}>
          <View style={[styles.barreHaut, styles.rayures]}>
            {[0, 1, 2, 3, 4].map(k => (
              <View key={k} style={[styles.rayure, k % 2 === 0 && styles.rayureRouge]} />
            ))}
          </View>
          <View style={[styles.barreHaut, styles.barreBas, styles.rayures]}>
            {[0, 1, 2, 3, 4].map(k => (
              <View key={k} style={[styles.rayure, k % 2 === 1 && styles.rayureRouge]} />
            ))}
          </View>
          <View style={[styles.pied, {left: 6}]} />
          <View style={[styles.pied, {right: 6}]} />
        </Tranche>
      </>
    );
  }
  if (o.type === 'barrierePied') {
    // Barre suspendue : on passe dessous en se baissant (ou par-dessus).
    return (
      <>
        <OmbreRonde geo={geo} monde={monde} o={o} large={2.1} decal={0.2} />
        <Tranche geo={geo} monde={monde} o={o} decal={0.2} largeur={2.05} hauteur={o.haut}>
          <View style={[styles.barreSuspendue, {height: (o.haut - o.bas) * U}]}>
            {[0, 1, 2, 3, 4, 5].map(k => (
              <View key={k} style={[styles.rayure, {backgroundColor: k % 2 ? C.texte : C.or}]} />
            ))}
          </View>
          <View style={[styles.poteau, {left: 0}]} />
          <View style={[styles.poteau, {right: 0}]} />
        </Tranche>
      </>
    );
  }
  // Échafaudage : plancher et tubes au-dessus, passage libre en bas.
  return (
    <>
      <OmbreRonde geo={geo} monde={monde} o={o} large={2.3} decal={0.6} />
      <Tranche geo={geo} monde={monde} o={o} decal={o.longueur} largeur={2.1} hauteur={o.haut}>
        <View style={[styles.poteau, styles.tube, {left: 0}]} />
        <View style={[styles.poteau, styles.tube, {right: 0}]} />
      </Tranche>
      <Tranche geo={geo} monde={monde} o={o} decal={0} largeur={2.1} hauteur={o.haut}>
        <View style={[styles.echafaudage, {height: (o.haut - o.bas) * U}]}>
          <View style={styles.planche} />
          <View style={styles.croix} />
          <View style={[styles.croix, styles.croixInverse]} />
          <View style={[styles.planche, styles.plancheBas]} />
        </View>
        <View style={[styles.poteau, styles.tube, {left: 0}]} />
        <View style={[styles.poteau, styles.tube, {right: 0}]} />
      </Tranche>
    </>
  );
});

// Sacs, étoiles, boosters ----------------------------------------------

const COULEURS_BONUS = {turbo: '#FF6A13', superSaut: '#2F80ED', double: '#8E6CEF', aimant: C.danger, casque: C.marque};
const ICONES_BONUS = {turbo: 'flash', superSaut: 'arrow-up', aimant: 'magnet', casque: 'shield-checkmark'};
const SACS = ['#09D7AA', '#FF6A13', '#8E6CEF', '#2F80ED'];
const HAUT_SUPPORT = 0.55; // m entre un objet et le sol (ou le toit) sous lui

/** Position (x, y, z) d'un objet à ramasser, aimanté vers le coureur. */
function posObjet(o, m, X, taille, bonus) {
  'worklet';
  const zr = o.z - m.d;
  let x = X;
  let y = o.y - taille / 2 + 0.08 * Math.sin(m.t * 4 + o.id);
  let z = zr;
  if (m.aim && !bonus && zr < PORTEE_AIMANT && zr > -1) {
    const a = clamp(1 - zr / PORTEE_AIMANT, 0, 1);
    x += (m.jx - x) * a;
    y += (m.jy + 0.7 - y) * a;
    z = zr * (1 - a * 0.6);
  }
  return [x, y, z];
}

/** Sac d'achat, étoile ou booster flottant (il tourne sur lui-même, attiré par l'aimant). */
const Objet = memo(function Objet({geo, monde, o}) {
  const X = (o.voie - 1) * LARGEUR_VOIE;
  const bonus = o.genre === 'bonus';
  const etoile = o.genre === 'etoile';
  const taille = bonus ? 0.8 : etoile ? 0.7 : 0.6;
  const bw = taille * U;
  const style = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    if (m.pris && m.pris.indexOf(o.id) >= 0) return CACHE;
    const [x, y, z] = posObjet(o, m, X, taille, bonus);
    const vis = visibilite(z);
    if (vis <= 0) return CACHE;
    const s = echelle(g, z);
    if (!s) return CACHE;
    const k = s / U;
    // Rotation sur lui-même : la largeur apparente varie.
    const tour = bonus ? 1 : 0.35 + 0.65 * Math.abs(Math.cos(m.t * 3.2 + o.id));
    return {
      opacity: vis,
      transform: poser(g.cx + x * s, g.hy + (g.camH - y) * s, k * tour, k, bw, bw),
    };
  });
  const ombre = useAnimatedStyle(() => {
    const g = geo.value;
    const m = monde.value;
    if (m.pris && m.pris.indexOf(o.id) >= 0) return CACHE;
    const [x, y, z] = posObjet(o, m, X, taille, bonus);
    if (z > 45) return CACHE;
    const vis = visibilite(z);
    if (vis <= 0) return CACHE;
    const s = echelle(g, z);
    if (!s) return CACHE;
    const sol = Math.max(0, o.y - HAUT_SUPPORT);
    const loin = clamp(1 - (y - sol) / 3, 0.3, 1);
    return {
      opacity: vis * 0.3 * loin,
      transform: poser(g.cx + x * s, g.hy + (g.camH - sol) * s + 0.06 * s, (s * taille * 0.8 * loin) / 40, (s * 0.2) / 12, 40, 12),
    };
  });
  let corps;
  if (bonus) {
    const fond = COULEURS_BONUS[o.type];
    corps = (
      <Animated.View pointerEvents="none" style={[styles.bonus, {width: bw, height: bw, backgroundColor: fond}, style]}>
        <View style={styles.bonusReflet} />
        {o.type === 'double' ? (
          <Text style={[styles.bonusTexte, {fontSize: bw * 0.46}]}>x2</Text>
        ) : (
          <Ionicons name={ICONES_BONUS[o.type]} size={bw * 0.6} color={C.blanc} />
        )}
      </Animated.View>
    );
  } else if (etoile) {
    corps = (
      <Animated.View pointerEvents="none" style={[styles.etoile, {width: bw, height: bw}, style]}>
        <Ionicons name="star" size={bw * 1.05} color={C.or} />
      </Animated.View>
    );
  } else {
    const couleur = SACS[o.id % SACS.length];
    corps = (
      <Animated.View pointerEvents="none" style={[styles.sac, {width: bw, height: bw}, style]}>
        <View style={[styles.sacAnse, {borderColor: couleur}]} />
        <View style={[styles.sacCorps, {backgroundColor: couleur}]}>
          <View style={styles.sacSoufflet} />
          <View style={styles.sacLogo} />
        </View>
      </Animated.View>
    );
  }
  return (
    <>
      <Animated.View pointerEvents="none" style={[styles.ombreRonde, ombre]} />
      {corps}
    </>
  );
});

/** Objets du parcours, du plus loin au plus près (redessinés quand la liste change). */
export const Objets = memo(function Objets({objets, d, geo, monde}) {
  // Clé de tri calculée une fois par objet.
  const cles = new Map();
  for (let i = 0; i < objets.length; i += 1) {
    const o = objets[i];
    cles.set(o, zRelatif(o, d) + (o.longueur || 0) * 0.5);
  }
  const tries = objets.slice().sort((a, b) => cles.get(b) - cles.get(a));
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {tries.map(o =>
        o.genre === 'obstacle' ? <Obstacle key={o.id} geo={geo} monde={monde} o={o} /> : <Objet key={o.id} geo={geo} monde={monde} o={o} />,
      )}
    </View>
  );
});

const styles = StyleSheet.create({
  transparent: {backgroundColor: 'transparent'},
  avant: {position: 'absolute', left: 0, top: 0, overflow: 'hidden'},
  rectangle: {position: 'absolute', left: 0, top: 0, width: BASE, height: BASE, overflow: 'hidden'},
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
  montant: {position: 'absolute', left: 0, top: 0, width: MONTANT},
  montantPorte: {backgroundColor: 'rgba(40,44,60,0.55)'},
  montantSoufflet: {width: MONTANT, backgroundColor: '#2A2D3A'},
  ombreSol: {backgroundColor: 'rgba(14,16,34,0.30)', borderRadius: 18},
  ombreRonde: {position: 'absolute', left: 0, top: 0, width: 40, height: 12, borderRadius: 6, backgroundColor: '#1A1C30'},
  roueFlanc: {borderRadius: 40},
  // Voiture
  caisseArriere: {position: 'absolute', left: 0, right: 0, top: 0, bottom: 0.22 * U, borderTopLeftRadius: 6, borderTopRightRadius: 6, borderBottomLeftRadius: 3, borderBottomRightRadius: 3, overflow: 'hidden'},
  reflet: {position: 'absolute', left: 0, right: 0, top: 0, height: 5, backgroundColor: 'rgba(255,255,255,0.3)'},
  feuArriere: {position: 'absolute', top: 8, width: 13, height: 7, borderRadius: 2, backgroundColor: '#FF3B30', borderWidth: 1, borderColor: '#B0211A'},
  phare: {position: 'absolute', top: 8, width: 13, height: 7, borderRadius: 3, backgroundColor: '#FFF7D1', borderWidth: 1, borderColor: '#D9CF9A'},
  plaque: {position: 'absolute', left: '34%', right: '34%', top: 13, height: 6, borderRadius: 1, backgroundColor: '#FFFFFF'},
  calandre: {position: 'absolute', left: '28%', right: '28%', top: 10, height: 8, borderRadius: 2, backgroundColor: '#23252F'},
  pneu: {position: 'absolute', bottom: 0, width: 13, height: 0.3 * U, borderRadius: 3, backgroundColor: '#15161D'},
  dessous: {position: 'absolute', left: 16, right: 16, bottom: 0, height: 0.18 * U, backgroundColor: 'rgba(10,10,18,0.55)'},
  lunette: {position: 'absolute', left: 5, right: 5, top: 3, bottom: 2, borderTopLeftRadius: 8, borderTopRightRadius: 8, backgroundColor: VITRE, overflow: 'hidden'},
  pareBrise: {backgroundColor: '#3A5577'},
  refletVitre: {position: 'absolute', left: '12%', top: 0, bottom: 0, width: '22%', backgroundColor: 'rgba(255,255,255,0.16)', transform: [{skewX: '-20deg'}]},
  // Camionnette Pearl Streets
  portesCamion: {position: 'absolute', left: 6, right: 6, top: 6, bottom: 0.42 * U, flexDirection: 'row'},
  porteCamion: {flex: 1, borderWidth: 1, borderColor: 'rgba(120,40,0,0.45)', borderRadius: 2},
  plaqueLogo: {
    position: 'absolute',
    left: '30%',
    right: '30%',
    top: '30%',
    height: 0.36 * U,
    borderRadius: 4,
    backgroundColor: 'rgba(255,255,255,0.9)',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoCamion: {width: '86%', height: '80%'},
  feuCamion: {position: 'absolute', top: '42%', width: 6, height: 22, borderRadius: 2, backgroundColor: '#FF3B30'},
  parechocs: {position: 'absolute', left: 0, right: 0, bottom: 0.18 * U, height: 0.24 * U, backgroundColor: '#2A2B36'},
  pneuCamion: {width: 16, height: 0.38 * U},
  pareBriseCamion: {position: 'absolute', left: 6, right: 6, top: 8, height: '38%', borderRadius: 5, backgroundColor: '#3A5577', overflow: 'hidden'},
  phareCamion: {top: undefined, bottom: 0.62 * U},
  calandreCamion: {position: 'absolute', left: '30%', right: '30%', bottom: 0.58 * U, height: 10, borderRadius: 2, backgroundColor: '#23252F'},
  // Tram Pearl Streets
  tramGirouette: {
    position: 'absolute',
    left: '24%',
    right: '24%',
    top: 5,
    height: 0.3 * U,
    borderRadius: 3,
    backgroundColor: '#1B1E2B',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  logoTram: {width: '80%', height: '78%', opacity: 0.85},
  tramVitre: {position: 'absolute', left: 6, right: 6, top: 0.5 * U, height: 1.15 * U, borderRadius: 7, backgroundColor: VITRE, overflow: 'hidden'},
  tramIntercirculation: {left: '30%', right: '30%', backgroundColor: '#2A2D3A'},
  tramBas: {position: 'absolute', left: 0, right: 0, bottom: 0, height: 0.62 * U, backgroundColor: ORANGE},
  feuTram: {top: undefined, bottom: 0.72 * U},
  attelage: {position: 'absolute', left: '40%', right: '40%', bottom: 0, height: 0.22 * U, borderTopLeftRadius: 3, borderTopRightRadius: 3, backgroundColor: '#2A2D3A'},
  pantoBras: {position: 'absolute', left: '22%', top: '50%', width: '56%', height: 3, backgroundColor: '#3A3E52', transform: [{rotate: '-28deg'}]},
  pantoBras2: {transform: [{rotate: '28deg'}]},
  pantoArchet: {position: 'absolute', left: 0, right: 0, top: 0, height: 4, borderRadius: 2, backgroundColor: '#3A3E52'},
  // Rampe
  rampeDessus: {backgroundColor: '#F2B705'},
  rampeBord: {position: 'absolute', left: 0, top: 0, bottom: 0, width: 8, backgroundColor: '#2A2B36'},
  rampeBordD: {left: undefined, right: 0},
  // Voiture qui traverse
  caisseCote: {position: 'absolute', left: 0, right: 0, top: 0, bottom: 0.22 * U, borderRadius: 6, overflow: 'hidden'},
  phareCote: {position: 'absolute', top: 6, width: 8, height: 7, borderRadius: 2, backgroundColor: '#FFF6C2'},
  feuCote: {backgroundColor: '#FF4D3D'},
  poignee: {position: 'absolute', left: '34%', top: 9, width: 12, height: 3, borderRadius: 1, backgroundColor: 'rgba(255,255,255,0.7)'},
  roueCote: {position: 'absolute', bottom: 0, width: 0.62 * U, height: 0.62 * U, borderRadius: 0.31 * U, backgroundColor: '#15161D', borderWidth: 4, borderColor: '#2A2B36'},
  vitresCote: {position: 'absolute', left: 6, right: 6, top: 3, bottom: 2, flexDirection: 'row'},
  vitreCote: {flex: 1, marginHorizontal: 2, borderRadius: 4, backgroundColor: VITRE},
  // Silhouettes plates
  tranche: {position: 'absolute', left: 0, top: 0, borderRadius: 6, overflow: 'hidden'},
  plot: {
    position: 'absolute',
    left: 4,
    bottom: 4,
    width: 0,
    height: 0,
    borderLeftWidth: 10,
    borderRightWidth: 10,
    borderBottomWidth: 26,
    borderLeftColor: 'transparent',
    borderRightColor: 'transparent',
    borderBottomColor: ORANGE,
  },
  plotOmbre: {
    position: 'absolute',
    left: 14,
    bottom: 4,
    width: 0,
    height: 0,
    borderRightWidth: 10,
    borderBottomWidth: 26,
    borderRightColor: 'transparent',
    borderBottomColor: 'rgba(0,0,0,0.18)',
  },
  plotBande: {position: 'absolute', left: 10, bottom: 13, width: 8, height: 4, backgroundColor: '#FFFFFF'},
  plotSocle: {position: 'absolute', left: 3, right: 3, bottom: 0, height: 5, borderRadius: 2, backgroundColor: '#D9560B'},
  barreHaut: {position: 'absolute', left: 0, right: 0, top: 0, height: 12},
  barreBas: {top: 16, height: 8},
  rayures: {flexDirection: 'row', borderRadius: 3, overflow: 'hidden', borderWidth: 1, borderColor: '#FFFFFF'},
  rayure: {flex: 1, backgroundColor: '#FFFFFF'},
  rayureRouge: {backgroundColor: '#E74C3C'},
  pied: {position: 'absolute', top: 10, bottom: 0, width: 6, backgroundColor: '#8A90A6'},
  barreSuspendue: {position: 'absolute', left: 4, right: 4, top: 0, flexDirection: 'row', borderRadius: 3, overflow: 'hidden'},
  poteau: {position: 'absolute', top: 0, bottom: 0, width: 6, backgroundColor: '#8A90A6'},
  tube: {width: 7},
  echafaudage: {position: 'absolute', left: 0, right: 0, top: 0, backgroundColor: 'rgba(169,175,194,0.25)'},
  planche: {position: 'absolute', left: 0, right: 0, top: 0, height: 10, backgroundColor: '#C98B4B'},
  plancheBas: {top: undefined, bottom: 0, height: 12},
  croix: {
    position: 'absolute',
    left: '50%',
    top: '10%',
    width: 5,
    height: '80%',
    marginLeft: -2,
    backgroundColor: '#8A90A6',
    transform: [{rotate: '40deg'}],
  },
  croixInverse: {transform: [{rotate: '-40deg'}]},
  perso: {position: 'absolute', left: 0, top: 0},
  jambe: {position: 'absolute', width: 8, borderRadius: 3},
  chaussure: {position: 'absolute', left: -1, right: -1, bottom: -1, height: 5, borderRadius: 2, backgroundColor: '#30334F'},
  torse: {position: 'absolute', borderTopLeftRadius: 7, borderTopRightRadius: 7, overflow: 'hidden'},
  torseOmbre: {position: 'absolute', right: 0, top: 0, bottom: 0, width: '35%', backgroundColor: 'rgba(0,0,0,0.15)'},
  bandeGilet: {position: 'absolute', left: 0, right: 0, top: 6, height: 3, backgroundColor: '#FFFFFF'},
  bras: {position: 'absolute', width: 5, borderRadius: 3},
  tete: {position: 'absolute', left: 7.5, top: 0, width: 13, height: 13, borderRadius: 7, backgroundColor: PEAU},
  cheveux: {position: 'absolute', borderTopLeftRadius: 8, borderTopRightRadius: 8},
  chignon: {position: 'absolute', left: 3, top: -4, width: 8, height: 8, borderRadius: 4, backgroundColor: '#E8E8EE'},
  canne: {position: 'absolute', left: 25, top: 28, width: 2, height: 30, borderRadius: 1, backgroundColor: '#8A5A2B'},
  sacMain: {position: 'absolute', left: 21, top: 30, width: 8, height: 9, borderRadius: 2, backgroundColor: '#7B4B2A'},
  pelle: {position: 'absolute', left: 25, top: 4, width: 3, height: 52, borderRadius: 1, backgroundColor: '#8A5A2B'},
  // Objets à ramasser
  bonus: {
    position: 'absolute',
    left: 0,
    top: 0,
    borderRadius: 999,
    borderWidth: 2,
    borderColor: '#FFFFFF',
    alignItems: 'center',
    justifyContent: 'center',
    overflow: 'hidden',
  },
  bonusReflet: {position: 'absolute', left: '15%', top: '8%', width: '45%', height: '30%', borderRadius: 999, backgroundColor: 'rgba(255,255,255,0.35)'},
  bonusTexte: {color: '#FFFFFF', fontWeight: '900'},
  etoile: {position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'center'},
  sac: {position: 'absolute', left: 0, top: 0, alignItems: 'center', justifyContent: 'flex-end'},
  sacAnse: {
    position: 'absolute',
    top: 0,
    width: '46%',
    height: '38%',
    borderWidth: 2.5,
    borderBottomWidth: 0,
    borderTopLeftRadius: 99,
    borderTopRightRadius: 99,
  },
  sacCorps: {width: '100%', height: '76%', borderRadius: 4, borderWidth: 1.5, borderColor: '#FFFFFF', alignItems: 'center', justifyContent: 'center', overflow: 'hidden'},
  sacSoufflet: {position: 'absolute', right: 0, top: 0, bottom: 0, width: '26%', backgroundColor: 'rgba(0,0,0,0.2)'},
  sacLogo: {width: '34%', height: '34%', borderRadius: 99, backgroundColor: 'rgba(255,255,255,0.85)'},
});
