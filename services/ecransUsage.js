// Compteurs d'écrans de Pearl Delivery (utils/compteurEcrans.js).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { API_BASE } from './api';
import { creerCompteurEcrans } from '../utils/compteurEcrans';

export const { noterEcran, noterEcranCourant, demarrerEcransUsage } = creerCompteurEcrans({
  app: 'delivery',
  url: `${API_BASE}/api/v1/users/app-usage/`,
  stockage: AsyncStorage,
});
