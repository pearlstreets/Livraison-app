/**
 * Projection et formes de base du rendu 3D du « Slalom urbain » (fonctions
 * worklet, fil d'interface ; pures, donc testées dans utils/__tests__/jeuSlalomProjection.test.mjs).
 *
 * Projection « trou d'épingle » : un point (X latéral, Y hauteur, zr distance
 * devant le livreur) tombe à l'écran en x = cx + X * s, y = hy + (camH - Y) * s,
 * avec s = f / (zr + recul). La caméra est fixe, derrière et au-dessus du livreur.
 *
 * Toute face plane se dessine avec deux formes de base de BASE x BASE px,
 * déformées par une transformation affine (translate, rotate, skewX, scale :
 * rien d'autre n'est nécessaire, et tout passe sur le fil d'interface) :
 * - un rectangle (View pleine) devient un parallélogramme ;
 * - un triangle (bordure d'une View vide) devient n'importe quel triangle.
 * Un quadrilatère en perspective (flanc, toit, rampe) = un parallélogramme
 * plus un triangle, qui se chevauchent d'un pixel pour ne laisser aucune
 * ligne claire entre eux.
 */
import {VUE} from '../../utils/jeux/slalom';

export const BASE = 100; // px : côté des formes de base
const DEMI = BASE / 2;
export const PLAN_PROCHE = 0.8; // m devant la caméra : plus près, une face est coupée

export function clamp(x, a, b) {
  'worklet';
  return x < a ? a : x > b ? b : x;
}

/** Échelle (px par m) à la distance zr, ou 0 si derrière la caméra. */
export function echelle(g, zr) {
  'worklet';
  const zc = zr + g.recul;
  return zc < 0.6 ? 0 : g.f / zc;
}

/** Apparition au loin (zr de l'avant) et effacement derrière le livreur (zr de l'arrière). */
export function visibilite(zr, zFin = zr) {
  'worklet';
  return clamp((VUE + 6 - zr) / 14, 0, 1) * clamp((zFin + 6.5) / 3, 0, 1);
}

/**
 * Transformations qui envoient une forme de base posée en (0, 0) sur trois
 * points de l'écran. `rect` : coins haut-gauche, haut-droit, bas-gauche du
 * rectangle vers (x0, y0), (x1, y1), (x2, y2). Sinon, triangle de base
 * (0, 0), (0, BASE), (BASE, BASE) vers les trois points. Renvoie null pour
 * une forme écrasée (rien à dessiner). `bh` : hauteur (px) d'un rectangle
 * de base moins haut que BASE (bande de façade), largeur toujours BASE.
 */
export function affine(rect, x0, y0, x1, y1, x2, y2, bh) {
  'worklet';
  // Pas de valeur par défaut dans la signature : dans un worklet, BASE n'est
  // connu qu'une fois le corps commencé (sinon ReferenceError, app fermée).
  const hb = bh > 0 ? bh : BASE;
  const w1x = x1 - x0;
  const w1y = y1 - y0;
  const w2x = x2 - x0;
  const w2y = y2 - y0;
  let a;
  let b;
  let c;
  let d;
  if (rect) {
    a = w1x / BASE;
    b = w1y / BASE;
    c = w2x / hb;
    d = w2y / hb;
  } else {
    a = (w2x - w1x) / BASE;
    b = (w2y - w1y) / BASE;
    c = w1x / BASE;
    d = w1y / BASE;
  }
  const det = a * d - b * c;
  const sx = Math.sqrt(a * a + b * b);
  if (sx < 1e-4 || Math.abs(det) < 1e-5) return null;
  // M = rotate(th) . skewX(phi) . scale(sx, sy), autour du centre de la forme.
  const th = Math.atan2(b, a);
  const sy = det / sx;
  const phi = Math.atan((a * c + b * d) / det);
  const dv = rect ? hb / 2 : DEMI;
  return [
    {translateX: x0 - DEMI + a * DEMI + c * dv},
    {translateY: y0 - dv + b * DEMI + d * dv},
    {rotate: `${th}rad`},
    {skewX: `${phi}rad`},
    {scaleX: sx},
    {scaleY: sy},
  ];
}

/**
 * Point projeté : renvoie [x, y] ou null si derrière la caméra. Un objet
 * proche est coupé au plan PLAN_PROCHE.
 */
export function projeter(g, X, Y, zr) {
  'worklet';
  const s = echelle(g, zr);
  if (!s) return null;
  return [g.cx + X * s, g.hy + (g.camH - Y) * s];
}

/**
 * Quadrilatère à bords verticaux (flanc d'un véhicule, façade) : X fixe,
 * de zn (près) à zf (loin), hauteurs [yb, yh] à chaque bout. Renvoie
 * {para, tri} (transformations) ou null.
 */
export function quadVertical(g, X, zn, zf, ybn, yhn, ybf, yhf) {
  'worklet';
  const z1 = Math.max(zn, -g.recul + PLAN_PROCHE);
  if (zf <= z1) return null;
  const sn = g.f / (z1 + g.recul);
  const sf = g.f / (zf + g.recul);
  // Hauteurs coupées au plan proche : interpolées le long du flanc.
  const k = zf - zn > 1e-6 ? (z1 - zn) / (zf - zn) : 0;
  const ybN = ybn + (ybf - ybn) * k;
  const yhN = yhn + (yhf - yhn) * k;
  const xn = g.cx + X * sn;
  const xf = g.cx + X * sf;
  const tn = g.hy + (g.camH - yhN) * sn;
  const bn = g.hy + (g.camH - ybN) * sn;
  const tf = g.hy + (g.camH - yhf) * sf;
  const bf = g.hy + (g.camH - ybf) * sf;
  const hf = bf - tf;
  const hn = bn - tn;
  if (hn < 0.5 && hf < 0.5) return null;
  // Parallélogramme : bord haut exact, hauteur du bout le plus court.
  if (hf <= hn) {
    const para = affine(true, xf, tf, xn, tn, xf, bf);
    const tri = hn - hf > 0.5 ? affine(false, xn, tn + hf - 1, xn, bn, xf, bf - 0.6) : null;
    return {para, tri};
  }
  const para = affine(true, xf, tf, xn, tn, xf, tf + hn);
  const tri = affine(false, xf, tf + hn - 1, xf, bf, xn, bn - 0.6);
  return {para, tri};
}

/**
 * Quadrilatère à bords horizontaux (toit, rampe, ombre au sol) : de Xg à Xd,
 * hauteur yn au bord proche (zn) et yf au bord lointain (zf).
 */
export function quadHorizontal(g, Xg, Xd, zn, zf, yn, yf) {
  'worklet';
  const z1 = Math.max(zn, -g.recul + PLAN_PROCHE);
  if (zf <= z1) return null;
  const k = zf - zn > 1e-6 ? (z1 - zn) / (zf - zn) : 0;
  const yN = yn + (yf - yn) * k;
  const sn = g.f / (z1 + g.recul);
  const sf = g.f / (zf + g.recul);
  const yNe = g.hy + (g.camH - yN) * sn;
  const yFe = g.hy + (g.camH - yf) * sf;
  const xng = g.cx + Xg * sn;
  const xnd = g.cx + Xd * sn;
  const xfg = g.cx + Xg * sf;
  const xfd = g.cx + Xd * sf;
  if (Math.abs(yNe - yFe) < 0.5) return null;
  const wf = xfd - xfg;
  // Parallélogramme sur la largeur lointaine (la plus étroite), triangle à droite.
  const para = affine(true, xfg, yFe, xfd, yFe, xng, yNe);
  const tri = xnd - (xng + wf) > 0.5 ? affine(false, xfd, yFe, xng + wf - 1, yNe, xnd, yNe) : null;
  return {para, tri};
}

/**
 * Parallélogramme sur un mur vertical parallèle à la route (vitrine, auvent,
 * fenêtres d'un flanc) : X fixe de zn à zf, de yb à yh. La ligne du milieu
 * est exacte, les deux bords prennent la hauteur moyenne (petit élément :
 * l'écart ne se voit pas ; une façade haute se pose en plusieurs bandes,
 * chacune avec sa propre pente vers le point de fuite). `bh` : hauteur (px)
 * de la View de base (largeur BASE).
 */
export function paraMur(g, X, zn, zf, yb, yh, bh) {
  'worklet';
  const z1 = Math.max(zn, -g.recul + PLAN_PROCHE);
  if (zf <= z1) return null;
  const sn = g.f / (z1 + g.recul);
  const sf = g.f / (zf + g.recul);
  const ym = (yb + yh) / 2;
  const h = ((yh - yb) * (sn + sf)) / 4;
  const xn = g.cx + X * sn;
  const xf = g.cx + X * sf;
  const mn = g.hy + (g.camH - ym) * sn;
  const mf = g.hy + (g.camH - ym) * sf;
  return affine(true, xf, mf - h, xn, mn - h, xf, mf + h, bh);
}

/**
 * Parallélogramme quelconque par trois points 3D (coin de départ, coin le
 * long du premier bord, coin le long du second) : auvents, ombres.
 */
export function para3(g, X0, Y0, Z0, X1, Y1, Z1, X2, Y2, Z2) {
  'worklet';
  const p0 = projeter(g, X0, Y0, Math.max(Z0, -g.recul + PLAN_PROCHE));
  const p1 = projeter(g, X1, Y1, Math.max(Z1, -g.recul + PLAN_PROCHE));
  const p2 = projeter(g, X2, Y2, Math.max(Z2, -g.recul + PLAN_PROCHE));
  if (!p0 || !p1 || !p2) return null;
  return affine(true, p0[0], p0[1], p1[0], p1[1], p2[0], p2[1]);
}

// Quartiers -------------------------------------------------------------

/**
 * Opacité de la couche fixe du quartier k à la distance d : le nouveau
 * quartier apparaît en fondu sur FONDU_QUARTIER mètres.
 */
export const FONDU_QUARTIER = 70;
export function opaciteQuartier(k, d, longueur, nb) {
  'worklet';
  const n = Math.floor(Math.max(0, d) / longueur);
  const i = n % nb;
  const a = clamp((d - n * longueur) / FONDU_QUARTIER, 0, 1);
  const prec = n > 0 ? (n - 1) % nb : i;
  if (a >= 1 || prec === i) return k === i ? 1 : 0;
  if (k === i) return i > prec ? a : 1;
  if (k === prec) return i > prec ? 1 : 1 - a;
  return 0;
}

/** Index du quartier au point du monde (distance absolue) dz. */
export function quartierA(dz, longueur, nb) {
  'worklet';
  return Math.floor(Math.max(0, dz) / longueur) % nb;
}

// Couleurs --------------------------------------------------------------

/** Couleur #RRGGBB éclaircie (f > 0, vers le blanc) ou assombrie (f < 0, vers le noir). */
export function nuance(hex, f) {
  const n = parseInt(hex.slice(1, 7), 16);
  const canal = v => {
    const x = f >= 0 ? v + (255 - v) * f : v * (1 + f);
    return Math.max(0, Math.min(255, Math.round(x)));
  };
  const r = canal((n >> 16) & 255);
  const gg = canal((n >> 8) & 255);
  const b = canal(n & 255);
  return `#${((1 << 24) | (r << 16) | (gg << 8) | b).toString(16).slice(1)}`;
}

/**
 * Trois faces d'un volume sous une lumière fixe (haut, un peu à droite) :
 * toit le plus clair, face arrière à la couleur, flanc gauche plus sombre que
 * le flanc droit.
 */
export function teintes(hex) {
  return {
    toit: nuance(hex, 0.28),
    face: hex,
    flancG: nuance(hex, -0.32),
    flancD: nuance(hex, -0.14),
  };
}

// Feuilles en perspective -------------------------------------------------

/**
 * Transformation RN (`matrix`, ordre CATransform3D, appliquée autour du
 * centre de la vue) qui envoie le point (px, py) d'une vue ww x hh posée en
 * (0, 0) de son parent sur ((a1 px + b1 py + c1) / D, (a2 px + b2 py + c2) / D),
 * avec D = gx px + gy py + k (strictement positif sur toute la vue).
 */
export function matriceHomographie(ww, hh, a1, b1, c1, a2, b2, c2, gx, gy, k) {
  const ox = ww / 2;
  const oy = hh / 2;
  const w0 = gx * ox + gy * oy + k;
  const m = [
    a1 - ox * gx,
    a2 - oy * gx,
    0,
    gx,
    b1 - ox * gy,
    b2 - oy * gy,
    0,
    gy,
    0,
    0,
    w0,
    0,
    a1 * ox + b1 * oy + c1 - ox * w0,
    a2 * ox + b2 * oy + c2 - oy * w0,
    0,
    w0,
  ];
  return [{matrix: m.map(v => v / w0)}];
}

/**
 * Feuille d'un mur de baies (côté `cote`) : décalage des baies (m), bornes
 * (zMin, zMax, m devant le livreur quand d = 0), largeur ww (px) et période
 * du motif (m). `p` : {periode (entre deux baies), nb, long (d'une baie),
 * derriere (m de recyclage derrière le livreur), kz (px de feuille par m)}.
 */
export function murDe(cote, p) {
  const off = cote > 0 ? 0 : 1.5;
  const periode = p.periode * p.nb;
  const zMin = -p.derriere + off;
  const zMax = periode - p.derriere + off + p.long;
  return {off, zMin, zMax, ww: (zMax - zMin) * p.kz, kz: p.kz, periode};
}

/**
 * Projection d'un mur vertical à X (m de l'axe) : le point (px, py) de sa
 * feuille (BASE px de haut) est le point z = zMax - px / kz, y = yHaut - py / ky.
 */
export function matriceMur(g, X, yHaut, mur, ky) {
  const {zMax, ww, kz} = mur;
  const k = zMax + g.recul;
  return matriceHomographie(ww, BASE, -g.cx / kz, 0, g.cx * k + X * g.f, -g.hy / kz, g.f / ky, g.hy * k + (g.camH - yHaut) * g.f, -1 / kz, 0, k);
}

/**
 * Projection de la chaussée : (px, py) de la feuille `sol` ({ww, hh, kx, kz,
 * x, loin}) est le point X = px / kx - x, y = 0, z = loin - py / kz.
 */
export function matriceSol(g, sol) {
  const k = sol.loin + g.recul;
  return matriceHomographie(sol.ww, sol.hh, g.f / sol.kx, -g.cx / sol.kz, g.cx * k - sol.x * g.f, 0, -g.hy / sol.kz, g.hy * k + g.camH * g.f, 0, -1 / sol.kz, k);
}
