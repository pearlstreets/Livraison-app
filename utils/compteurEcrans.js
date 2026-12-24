// Mesure d'usage anonyme : écrans ouverts et dernier écran avant de quitter.
// Le nom de l'écran, rien d'autre : ni compte, ni jeton, ni identifiant
// d'appareil, ni paramètre, ni contenu.
// Serveur : Marketplace, UserApp/ecrans_apps_vue.py.

export const ECRANS_KEY = 'ECRANS_USAGE';
const MAX = 50; // aussi le maximum accepté par le serveur en un envoi
const DELAI_ENVOI_MS = 30000;
const DELAI_ECRAN_MS = 250;
const TIMEOUT_MS = 8000;
const NOM = /^[A-Za-z][A-Za-z0-9_ ]{0,59}$/;
const GENRES = ['ecran', 'sortie'];

const valide = x =>
  !!x && GENRES.includes(x.g) && typeof x.n === 'string' && NOM.test(x.n);

export const creerCompteurEcrans = ({app, url, stockage}) => {
  let file = Promise.resolve();
  let minuteurEnvoi = null;
  let minuteurEcran = null;
  let envoi = null;
  let abonnement = null;
  let cle = null;
  let affiche = null;

  // Une écriture à la fois : deux évènements proches ne s'écrasent pas.
  const enFile = fn => {
    const p = file.then(fn);
    file = p.catch(() => {});
    return p.catch(() => null);
  };
  const lire = async () => {
    try {
      const brut = JSON.parse(await stockage.getItem(ECRANS_KEY));
      return Array.isArray(brut) ? brut.filter(valide).slice(-MAX) : [];
    } catch (_) {
      return [];
    }
  };
  const ecrire = q => stockage.setItem(ECRANS_KEY, JSON.stringify(q));

  const arreterEnvoi = () => {
    clearTimeout(minuteurEnvoi);
    minuteurEnvoi = null;
  };
  const programmer = () => {
    if (minuteurEnvoi) return;
    minuteurEnvoi = setTimeout(() => {
      minuteurEnvoi = null;
      envoyer();
    }, DELAI_ENVOI_MS);
  };
  let enVol = 0; // évènements en cours d'envoi, en tête de file
  const noter = (g, n) => {
    if (!valide({g, n})) return Promise.resolve();
    return enFile(async () => {
      const q = [...(await lire()), {g, n}];
      // File pleine : ce qui sort par la tête n'est plus à retirer après l'envoi.
      enVol = Math.max(0, enVol - Math.max(0, q.length - MAX));
      await ecrire(q.slice(-MAX));
      programmer();
    });
  };

  const poster = async events => {
    const ctrl = new AbortController();
    const garde = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
    try {
      const res = await fetch(url, {
        method: 'POST',
        credentials: 'omit',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({app, events}),
        signal: ctrl.signal,
      });
      return res.status;
    } catch (_) {
      return 0;
    } finally {
      clearTimeout(garde);
    }
  };

  // Un essai par passage : ce qui n'est pas parti attend le suivant.
  const envoyer = () => {
    if (envoi) return envoi;
    envoi = (async () => {
      try {
        const lot = await enFile(async () => {
          const q = await lire();
          enVol = q.length;
          return q;
        });
        if (!lot || !lot.length) return;
        const code = await poster(lot);
        // 400 et 413 : renvoyer le même lot ne servirait à rien.
        if (!((code >= 200 && code < 300) || code === 400 || code === 413)) {
          return;
        }
        await enFile(async () => ecrire((await lire()).slice(enVol)));
      } catch (_) {
        // Jamais d'erreur visible.
      } finally {
        envoi = null;
      }
    })();
    return envoi;
  };

  const compter = (nom, nouvelleCle) => {
    if (!nom || nouvelleCle === cle) return;
    cle = nouvelleCle;
    affiche = nom;
    noter('ecran', nom);
  };
  const releverRoute = navigationRef => {
    clearTimeout(minuteurEcran);
    minuteurEcran = null;
    try {
      const route = navigationRef?.getCurrentRoute?.();
      if (route) compter(route.name, route.key);
    } catch (_) {
      // Jamais d'erreur visible.
    }
  };

  return {
    // Écran hors navigation (nom fixe).
    noterEcran: nom => compter(nom, nom),
    // onReady et onStateChange : un court délai, le temps que l'onglet
    // intérieur soit posé (sinon son conteneur serait compté aussi).
    noterEcranCourant: navigationRef => {
      clearTimeout(minuteurEcran);
      minuteurEcran = setTimeout(
        () => releverRoute(navigationRef),
        DELAI_ECRAN_MS,
      );
    },
    envoyerEcrans: envoyer,
    // Au démarrage. App quittée : dernier écran noté, puis envoi.
    demarrerEcransUsage: (appState, navigationRef) => {
      programmer();
      if (abonnement) return;
      let parti = false;
      abonnement = appState.addEventListener('change', etat => {
        if (etat === 'active') parti = false;
        if (etat !== 'background' || parti) return;
        parti = true;
        if (minuteurEcran) releverRoute(navigationRef);
        (affiche ? noter('sortie', affiche) : Promise.resolve()).then(() => {
          arreterEnvoi();
          return envoyer();
        });
      });
    },
  };
};
