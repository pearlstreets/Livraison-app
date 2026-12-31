/* global Buffer, describe, test, expect, jest, beforeEach, afterEach */
/**
 * Un livreur n'est jamais déconnecté sans l'avoir demandé : seul un 401 du
 * point de rafraîchissement ferme la session, un jeton plus récent est essayé
 * avant, et un trousseau illisible n'efface rien.
 */
const REFRESH = /token\/refresh\/$/;
const b64 = (o) => Buffer.from(JSON.stringify(o)).toString('base64url');
const jeton = (compte, n) => `${b64({ alg: 'x' })}.${b64({ user_id: compte, n })}.s`;
const refus = (status, data) => Object.assign(new Error(String(status)), { response: { status, data } });
const REFUS_API = () => refus(401, { detail: 'Token is blacklisted', code: 'token_not_valid' });

let trousseau;
let stockage;
let repondreRefresh; // réponses du point de rafraîchissement
let repondreApi;
let appelsRefresh;
let ecouteursEtat;

function charger(os = 'ios') {
  jest.resetModules();
  jest.doMock('react-native', () => ({
    Platform: { OS: os },
    Alert: { alert: jest.fn() },
    AppState: { currentState: 'active', addEventListener: (_, f) => { ecouteursEtat.push(f); return { remove: () => {} }; } },
    DeviceEventEmitter: { emit: jest.fn(), addListener: jest.fn() },
  }), { virtual: true });
  jest.doMock('expo-constants', () => ({ __esModule: true, default: { expoConfig: { version: '1' } } }), { virtual: true });
  jest.doMock('expo-secure-store', () => trousseau, { virtual: true });
  jest.doMock('@react-native-async-storage/async-storage', () => ({ __esModule: true, default: stockage }), { virtual: true });
  jest.doMock('../provenanceInstall', () => ({ EN_TETE_PROVENANCE: 'X-P', provenanceInstallation: () => '' }));
  jest.doMock('../selfieCamera', () => ({ enteteSelfie: () => '0' }));
  jest.doMock('../pushDirect', () => ({ oublierAppareil: jest.fn(), retirerAppareil: jest.fn(async () => {}), enregistrerAppareil: jest.fn() }));
  jest.doMock('../positionLivreur', () => ({ arreterSuivi: jest.fn(async () => {}) }));
  // Petit axios : mêmes intercepteurs, sans réseau.
  jest.doMock('axios', () => {
    const post = async (url, corps) => {
      expect(url).toMatch(REFRESH);
      appelsRefresh.push(corps.refresh);
      return { data: await repondreRefresh(corps.refresh) };
    };
    const create = () => {
      let req; let ok; let ko;
      const api = (config) => (async () => {
        const c = await req({ ...config, headers: { ...config.headers } });
        try { return { data: await repondreApi(c) }; } catch (e) { e.config = c; throw e; }
      })().then(ok, ko);
      api.defaults = { timeout: 15000 };
      api.interceptors = { request: { use: (f) => { req = f; } }, response: { use: (a, b) => { ok = a; ko = b; } } };
      api.get = (url, c) => api({ ...c, url, method: 'get' });
      api.delete = (url, c) => api({ ...c, url, method: 'delete' });
      api.post = (url, data, c) => api({ ...c, url, data, method: 'post' });
      api.put = (url, data, c) => api({ ...c, url, data, method: 'put' });
      return api;
    };
    return { __esModule: true, default: { create, post } };
  }, { virtual: true });
  return {
    api: require('../api'),
    coffre: require('../secureStorage').default,
    authService: require('../authService').authService,
  };
}

const ANCIEN = jeton(7, 1);
const NEUF = jeton(7, 2);

beforeEach(() => {
  global.__DEV__ = false;
  global.FormData = global.FormData || class {};
  const cles = { accessToken: 'a1', refreshToken: ANCIEN };
  trousseau = {
    cles,
    AFTER_FIRST_UNLOCK: 0,
    getItemAsync: jest.fn(async (k) => (k in cles ? cles[k] : null)),
    setItemAsync: jest.fn(async (k, v) => { cles[k] = v; }),
    deleteItemAsync: jest.fn(async (k) => { delete cles[k]; }),
  };
  const m = { userData: '{"id":7,"first_name":"A"}', trousseauApresPremierDeverrouillage: '1' };
  stockage = {
    m,
    getItem: jest.fn(async (k) => (k in m ? m[k] : null)),
    setItem: jest.fn(async (k, v) => { m[k] = v; }),
    removeItem: jest.fn(async (k) => { delete m[k]; }),
    getAllKeys: jest.fn(async () => Object.keys(m)),
    multiRemove: jest.fn(async (l) => { l.forEach((k) => { delete m[k]; }); }),
  };
  appelsRefresh = [];
  ecouteursEtat = [];
  repondreRefresh = async () => ({ access: 'a2', refresh: NEUF });
  repondreApi = async (c) => {
    if (c.headers.Authorization === 'Bearer a2') return { id: 7 };
    throw refus(401, { detail: 'expiré', code: 'token_not_valid' });
  };
});
afterEach(() => { jest.useRealTimers(); });

describe('règle 1 : seul un 401 du rafraîchissement ferme la session', () => {
  const cas = [
    ['réseau coupé', () => { throw new Error('Network Error'); }],
    ['délai dépassé', () => { throw Object.assign(new Error('timeout'), { code: 'ECONNABORTED' }); }],
    ...[400, 403, 408, 429, 500, 502, 503].map((s) => [`statut ${s}`, () => { throw refus(s, { detail: 'x' }); }]),
    ['401 en page HTML', () => { throw refus(401, '<html></html>'); }],
    ['réponse sans jeton', () => ({})],
    ['page HTML en 200', () => '<html></html>'],
  ];
  test.each(cas)('%s : session gardée, requête rejetée', async (_, reponse) => {
    const { api } = charger();
    const purge = jest.fn();
    api.setOnSessionPurgee(purge);
    repondreRefresh = async () => reponse();
    await expect(api.default.get('/x/')).rejects.toBeInstanceOf(Error);
    expect(trousseau.cles).toEqual({ accessToken: 'a1', refreshToken: ANCIEN });
    expect(stockage.m.userData).toBeTruthy();
    expect(purge).not.toHaveBeenCalled();
    // Nouvel essai plus tard : la session repart.
    repondreRefresh = async () => ({ access: 'a2', refresh: NEUF });
    await expect(api.default.get('/x/')).resolves.toEqual({ data: { id: 7 } });
  });

  test('401 JSON du rafraîchissement : session fermée', async () => {
    const { api } = charger();
    const purge = jest.fn();
    api.setOnSessionPurgee(purge);
    repondreRefresh = async () => { throw REFUS_API(); };
    await expect(api.default.get('/x/')).rejects.toThrow('Session expired');
    expect(trousseau.cles).toEqual({});
    expect(purge).toHaveBeenCalledTimes(1);
  });

  test('401 persistant d\'un point d\'API après renouvellement : session gardée', async () => {
    const { api } = charger();
    repondreApi = async () => { throw refus(401, { detail: 'non' }); };
    await expect(api.default.get('/x/')).rejects.toMatchObject({ status: 401 });
    expect(trousseau.cles.refreshToken).toBe(NEUF);
  });

  test('visiteur sans compte : un 401 ne ferme rien', async () => {
    trousseau.cles = {};
    trousseau.getItemAsync = async () => null;
    const { api } = charger();
    const purge = jest.fn();
    api.setOnSessionPurgee(purge);
    await expect(api.default.get('/x/')).rejects.toMatchObject({ status: 401 });
    expect(purge).not.toHaveBeenCalled();
    expect(appelsRefresh).toEqual([]);
  });

  test('« Rester connecté » décoché : aucune minuterie d\'inactivité', async () => {
    jest.useFakeTimers();
    const { authService } = charger();
    await authService.definirResterConnecte(false);
    repondreApi = async () => ({ id: 7 });
    await authService.getProfile();
    expect(jest.getTimerCount()).toBe(0);
  });
});

describe('règles 2 et 3 : jeton le plus récent', () => {
  test('jeton plus récent du même compte : un seul nouvel essai, session gardée', async () => {
    const { api, coffre } = charger();
    repondreRefresh = async (r) => {
      if (r === ANCIEN) { await coffre.setSecure('refreshToken', jeton(7, 9)); throw REFUS_API(); }
      return { access: 'a2', refresh: NEUF };
    };
    await expect(api.default.get('/x/')).resolves.toBeTruthy();
    expect(appelsRefresh).toEqual([ANCIEN, jeton(7, 9)]);
    expect(trousseau.cles).toEqual({ accessToken: 'a2', refreshToken: NEUF });
  });

  test('second refus : fermeture, sans troisième essai', async () => {
    const { api, coffre } = charger();
    repondreRefresh = async (r) => {
      if (r === ANCIEN) await coffre.setSecure('refreshToken', jeton(7, 9));
      throw REFUS_API();
    };
    await expect(api.default.get('/x/')).rejects.toThrow('Session expired');
    expect(appelsRefresh).toHaveLength(2);
    expect(trousseau.cles).toEqual({});
  });

  test('autre compte connecté entre-temps : ni essayé ni effacé', async () => {
    const { api, coffre } = charger();
    const autre = jeton(8, 1);
    repondreRefresh = async () => { await coffre.setSecure('refreshToken', autre); throw REFUS_API(); };
    await expect(api.default.get('/x/')).rejects.toBeInstanceOf(Error);
    expect(appelsRefresh).toEqual([ANCIEN]);
    expect(trousseau.cles.refreshToken).toBe(autre);
  });

  test('deux 401 ensemble et authService.refreshToken : un seul échange', async () => {
    const { api, authService } = charger();
    await Promise.all([api.default.get('/x/'), api.default.get('/y/'), authService.refreshToken()]);
    expect(appelsRefresh).toEqual([ANCIEN]);
  });

  test('déconnexion pendant l\'échange : la session ne se rouvre pas', async () => {
    const { api, coffre } = charger();
    repondreRefresh = async () => { await coffre.clearAll(); return { access: 'a2', refresh: NEUF }; };
    await expect(api.default.get('/x/')).rejects.toBeInstanceOf(Error);
    expect(trousseau.cles).toEqual({});
    expect(await coffre.getSecure('refreshToken')).toBeNull();
  });

  test('écriture refusée (iPhone verrouillé) : le nouveau jeton sert, puis est réécrit', async () => {
    const { api, coffre } = charger();
    const ecrire = trousseau.setItemAsync;
    trousseau.setItemAsync = jest.fn(async () => { throw new Error('verrouillé'); });
    await expect(api.default.get('/x/')).resolves.toBeTruthy();
    expect(trousseau.cles.refreshToken).toBe(ANCIEN);
    trousseau.setItemAsync = ecrire;
    expect(await coffre.getSecure('refreshToken')).toBe(NEUF);
    expect(trousseau.cles.refreshToken).toBe(NEUF);
  });
});

describe('règle 4 : lecture en échec', () => {
  test.each(['ios', 'android'])('%s : trousseau illisible, rien n\'est effacé', async (os) => {
    const { api } = charger(os);
    const lire = trousseau.getItemAsync;
    trousseau.getItemAsync = jest.fn(async () => { throw new Error('illisible'); });
    await expect(api.default.get('/x/')).rejects.toMatchObject({ isNetworkError: true });
    expect(trousseau.deleteItemAsync).not.toHaveBeenCalled();
    trousseau.getItemAsync = lire;
    await expect(api.default.get('/x/')).resolves.toBeTruthy();
  });
});

// Démarrage de AuthProvider, avec un mini moteur de hooks (pas de moteur de
// rendu React dans le projet).
describe('démarrage de l\'app', () => {
  function demarrer(os) {
    const modules = charger(os);
    const slots = []; let i = 0; let valeur = null; let effets = [];
    const memes = (a, b) => a && b && a.length === b.length && a.every((x, k) => Object.is(x, b[k]));
    const memo = (f, deps) => { const k = i++; if (!slots[k] || !memes(slots[k].deps, deps)) slots[k] = { deps, v: f() }; return slots[k].v; };
    const react = {
      createContext: () => ({ Provider: 'P' }),
      useContext: () => null,
      useState: (init) => {
        const k = i++;
        if (!slots[k]) slots[k] = { v: typeof init === 'function' ? init() : init };
        return [slots[k].v, slots[k].set || (slots[k].set = (v) => { slots[k].v = typeof v === 'function' ? v(slots[k].v) : v; })];
      },
      useRef: (init) => { const k = i++; if (!slots[k]) slots[k] = { current: init }; return slots[k]; },
      useMemo: memo,
      useCallback: (f, deps) => memo(() => f, deps),
      useEffect: (f, deps) => { const k = i++; if (!slots[k] || !memes(slots[k].deps, deps)) { slots[k] = { deps }; effets.push(f); } },
    };
    jest.doMock('react', () => ({ __esModule: true, default: react, ...react }), { virtual: true });
    const jsx = () => ({ jsx: (type, props) => ({ type, props }), jsxs: (type, props) => ({ type, props }), jsxDEV: (type, props) => ({ type, props }) });
    jest.doMock('react/jsx-runtime', jsx, { virtual: true });
    jest.doMock('react/jsx-dev-runtime', jsx, { virtual: true });
    jest.doMock('../../contexts/LanguageContext', () => ({ useLanguage: () => ({ t: (c) => c }) }));
    const service = () => new Proxy({}, { get: () => async () => ({}) });
    jest.doMock('../deliveryService', () => ({ deliveryService: service() }));
    jest.doMock('../earningsService', () => ({ earningsService: service() }));
    jest.doMock('../ticketService', () => ({ ticketService: { getAllTickets: async () => [] } }));
    jest.doMock('../identiteService', () => ({ ouvrirVerification: jest.fn() }));
    jest.doMock('../documentsSeuil', () => ({}));
    jest.doMock('../versementsIncomplets', () => ({}));
    jest.doMock('../coursierRemise', () => ({}));
    jest.doMock('../../lib/i18nFormat', () => ({ formatDayMonth: String, formatTime: String, formatKm: String }));
    const { AuthProvider } = require('../../contexts/AuthContext');
    const rendre = () => {
      i = 0; effets = [];
      valeur = AuthProvider({ children: null }).props.value;
      effets.forEach((f) => f());
      return valeur;
    };
    rendre();
    return { ...modules, rendre };
  }
  const avancer = (ms) => jest.advanceTimersByTimeAsync(ms);
  beforeEach(() => { jest.useFakeTimers(); repondreApi = async () => ({ id: 7, userName: 'A' }); });

  test.each(['ios', 'android'])('%s : trousseau illisible puis lisible au premier plan : session retrouvée', async (os) => {
    const lire = trousseau.getItemAsync;
    trousseau.getItemAsync = jest.fn(async () => { throw new Error('verrouillé'); });
    const { rendre } = demarrer(os);
    await avancer(4000);
    let v = rendre();
    expect(v.bootstrapping).toBe(false);
    expect(v.user).toMatchObject({ id: 7 });
    expect(trousseau.deleteItemAsync).not.toHaveBeenCalled();
    trousseau.getItemAsync = lire;
    ecouteursEtat.forEach((f) => f('active'));
    await avancer(100);
    v = rendre();
    expect(v.user).toMatchObject({ id: 7, userName: 'A' });
  });

  test.each([403, 429, 500, 503])('profil en %s au démarrage : session gardée', async (s) => {
    repondreApi = async () => { throw refus(s, '<html>'); };
    const { rendre } = demarrer();
    await avancer(100);
    expect(rendre()).toMatchObject({ bootstrapping: false, user: { id: 7 } });
    repondreApi = async () => ({ id: 7, userName: 'A' });
    await avancer(16000);
    expect(rendre().user.userName).toBe('A');
  });

  test('refus 401 du rafraîchissement au démarrage : écran de connexion', async () => {
    repondreApi = async () => { throw refus(401, { detail: 'x' }); };
    repondreRefresh = async () => { throw REFUS_API(); };
    const { rendre } = demarrer();
    await avancer(100);
    expect(rendre()).toMatchObject({ bootstrapping: false, user: null });
    expect(trousseau.cles).toEqual({});
  });

  test('« Rester connecté » décoché : session fermée au lancement suivant', async () => {
    stockage.m.resterConnecte = '0';
    const { rendre } = demarrer();
    await avancer(100);
    expect(rendre().user).toBeNull();
    expect(trousseau.cles).toEqual({});
  });

  test('déconnexion choisie : ni relecture ni retour au premier plan ne rouvrent', async () => {
    repondreApi = async () => { throw new Error('Network Error'); };
    const { rendre } = demarrer();
    await avancer(100);
    await rendre().logout();
    repondreApi = async () => ({ id: 7, userName: 'A' });
    ecouteursEtat.forEach((f) => f('active'));
    await avancer(120000);
    expect(rendre().user).toBeNull();
    expect(trousseau.cles).toEqual({});
  });
});
