import React, { useState, useRef, useCallback, useEffect, useMemo } from 'react';
import { View, Text, TextInput, Pressable, TouchableOpacity, StyleSheet, KeyboardAvoidingView, Platform, Alert, ScrollView, Modal, FlatList, SafeAreaView, ActivityIndicator, InputAccessoryView, BackHandler, Linking, Image, AppState } from 'react-native';
import { Ionicons } from '@expo/vector-icons';
import { dirIcon } from '../lib/rtl';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { ecranDeplie, largeurMoitie } from '../utils/deuxEcrans';
import { useAuth } from '../contexts/AuthContext';
import { useLanguage } from '../contexts/LanguageContext';
import { useTheme } from '../contexts/ThemeContext';
import { isValidEmail, sanitizeInput, isStrongPassword, lireDateFinValidite } from '../utils/validation';
import * as ImagePicker from 'expo-image-picker';
import * as DocumentPicker from 'expo-document-picker';
import { uploadService } from '../services/uploadService';
import { requireOptionalNativeModule } from 'expo-modules-core';
import useSecureScreen from '../hooks/useSecureScreen';
import { noterBrouillonConnexion, lireBrouillonConnexion, effacerBrouillonConnexion, sansRechargement } from '../utils/repliEcran';
import { ecrireBrouillonInscription, lireBrouillonInscription, effacerBrouillonInscription } from '../utils/brouillonInscription';

import { countryName } from '../data/countryNames';
import { authService } from '../services/authService';
import TrajetsEditeur, { CaseCgu } from '../components/TrajetsEditeur';
import { CGU_VERSION, PAYS_ASSURANCE_PARTICULIER, PAYS_PARTICULIER, geocoderAdresse, trajetComplet, trajetsPourServeur, urlCgu } from '../services/cotransport';
import { contratStripe, CONFIDENTIALITE_LIVREUR, creerJetonCompte, creerJetonPersonne, creerJetonSociete, dateIso, dateValide, formaterDate, numeroFiscalValide } from '../utils/stripeCompte';
import { estPaysSiret, numeroActiviteNormalise } from '../lib/numeroActivite';
import BoutonRetour from '../components/BoutonRetour';
import { cleRefusConnexion } from '../lib/refusConnexion';

// Sélecteurs natifs présents dans le binaire installé ? (OTA sur d'anciens
// binaires : un choix dont le module manque est masqué au lieu de planter.)
const PHOTOS_DISPO = !!requireOptionalNativeModule('ExponentImagePicker');
const FICHIERS_DISPO = !!requireOptionalNativeModule('ExpoDocumentPicker');
// Nom lisible d'une pièce sans nom (brouillon ancien) : jamais d'erreur sur
// un « % » mal formé dans l'URI.
function nomDepuisUri(uri) {
  const brut = String(uri || '').split('/').pop() || '';
  try { return decodeURIComponent(brut); } catch { return brut; }
}
const BRAND = '#FF6A13'; // orange du logo de l'app (essai 04/11)
const LOGO = require('../assets/icon.png');
const MAX_LOGIN_FAILS = 3;
const LOGIN_COOLDOWN_MS = 30000; // 30s cooldown after 3 fails

// Pliage / depliage : l'ecran est demonte puis remonte. Sans rechargement du
// JS (activite Android recreee), la saisie reste ici ; avec rechargement,
// utils/repliEcran.js la sauve avant et la rend au demarrage.
const VALIDITE_BROUILLON = 60 * 1000;
let brouillonMemoire = null;

const COUNTRIES = [
  { code: 'FR', flag: '🇫🇷', name: 'France', phoneCode: '+33' },
  { code: 'BE', flag: '🇧🇪', name: 'Belgique', phoneCode: '+32' },
  { code: 'GB', flag: '🇬🇧', name: 'Royaume-Uni', phoneCode: '+44' },
  { code: 'DE', flag: '🇩🇪', name: 'Allemagne', phoneCode: '+49' },
  { code: 'IT', flag: '🇮🇹', name: 'Italie', phoneCode: '+39' },
  { code: 'ES', flag: '🇪🇸', name: 'Espagne', phoneCode: '+34' },
  { code: 'PT', flag: '🇵🇹', name: 'Portugal', phoneCode: '+351' },
  { code: 'NL', flag: '🇳🇱', name: 'Pays-Bas', phoneCode: '+31' },
  { code: 'CH', flag: '🇨🇭', name: 'Suisse', phoneCode: '+41' },
  { code: 'LU', flag: '🇱🇺', name: 'Luxembourg', phoneCode: '+352' },
  { code: 'AT', flag: '🇦🇹', name: 'Autriche', phoneCode: '+43' },
  { code: 'IE', flag: '🇮🇪', name: 'Irlande', phoneCode: '+353' },
  { code: 'SE', flag: '🇸🇪', name: 'Suède', phoneCode: '+46' },
  { code: 'DK', flag: '🇩🇰', name: 'Danemark', phoneCode: '+45' },
  { code: 'NO', flag: '🇳🇴', name: 'Norvège', phoneCode: '+47' },
  { code: 'FI', flag: '🇫🇮', name: 'Finlande', phoneCode: '+358' },
  { code: 'PL', flag: '🇵🇱', name: 'Pologne', phoneCode: '+48' },
  { code: 'MA', flag: '🇲🇦', name: 'Maroc', phoneCode: '+212' },
  { code: 'TN', flag: '🇹🇳', name: 'Tunisie', phoneCode: '+216' },
  { code: 'DZ', flag: '🇩🇿', name: 'Algérie', phoneCode: '+213' },
  { code: 'SN', flag: '🇸🇳', name: 'Sénégal', phoneCode: '+221' },
  { code: 'CI', flag: '🇨🇮', name: "Côte d'Ivoire", phoneCode: '+225' },
  { code: 'CM', flag: '🇨🇲', name: 'Cameroun', phoneCode: '+237' },
  { code: 'CD', flag: '🇨🇩', name: 'RD Congo', phoneCode: '+243' },
  { code: 'EG', flag: '🇪🇬', name: 'Égypte', phoneCode: '+20' },
  { code: 'LB', flag: '🇱🇧', name: 'Liban', phoneCode: '+961' },
  { code: 'AE', flag: '🇦🇪', name: 'Émirats arabes unis', phoneCode: '+971' },
  { code: 'SA', flag: '🇸🇦', name: 'Arabie saoudite', phoneCode: '+966' },
  { code: 'TR', flag: '🇹🇷', name: 'Turquie', phoneCode: '+90' },
  { code: 'US', flag: '🇺🇸', name: 'États-Unis', phoneCode: '+1' },
  { code: 'CA', flag: '🇨🇦', name: 'Canada', phoneCode: '+1' },
  { code: 'MX', flag: '🇲🇽', name: 'Mexique', phoneCode: '+52' },
  { code: 'BR', flag: '🇧🇷', name: 'Brésil', phoneCode: '+55' },
  { code: 'AU', flag: '🇦🇺', name: 'Australie', phoneCode: '+61' },
  { code: 'JP', flag: '🇯🇵', name: 'Japon', phoneCode: '+81' },
  { code: 'IN', flag: '🇮🇳', name: 'Inde', phoneCode: '+91' },
  { code: 'RU', flag: '🇷🇺', name: 'Russie', phoneCode: '+7' },
  { code: 'ZA', flag: '🇿🇦', name: 'Afrique du Sud', phoneCode: '+27' },
  { code: 'NG', flag: '🇳🇬', name: 'Nigeria', phoneCode: '+234' },
  { code: 'KE', flag: '🇰🇪', name: 'Kenya', phoneCode: '+254' },
  { code: 'GP', flag: '🇬🇵', name: 'Guadeloupe', phoneCode: '+590' },
  { code: 'MQ', flag: '🇲🇶', name: 'Martinique', phoneCode: '+596' },
  { code: 'RE', flag: '🇷🇪', name: 'La Réunion', phoneCode: '+262' },
  { code: 'GF', flag: '🇬🇫', name: 'Guyane française', phoneCode: '+594' },
  { code: 'HT', flag: '🇭🇹', name: 'Haïti', phoneCode: '+509' },
];

// National phone format per country: len = national digit count, groups = spacing.
const PHONE_FMT = {
  FR:{len:9,groups:[1,2,2,2,2]}, BE:{len:9,groups:[3,2,2,2]}, GB:{len:10,groups:[4,3,3]},
  DE:{len:11,groups:[4,7]}, IT:{len:10,groups:[3,3,4]}, ES:{len:9,groups:[3,3,3]},
  PT:{len:9,groups:[3,3,3]}, NL:{len:9,groups:[1,4,4]}, CH:{len:9,groups:[2,3,2,2]},
  LU:{len:9,groups:[3,2,2,2]}, AT:{len:10,groups:[3,3,4]}, IE:{len:9,groups:[2,3,4]},
  SE:{len:9,groups:[2,3,2,2]}, DK:{len:8,groups:[2,2,2,2]}, NO:{len:8,groups:[3,2,3]},
  FI:{len:9,groups:[2,3,4]}, PL:{len:9,groups:[3,3,3]}, MA:{len:9,groups:[3,3,3]},
  TN:{len:8,groups:[2,3,3]}, DZ:{len:9,groups:[3,2,2,2]}, SN:{len:9,groups:[2,3,2,2]},
  CI:{len:10,groups:[2,2,2,2,2]}, CM:{len:9,groups:[3,3,3]}, CD:{len:9,groups:[3,3,3]},
  EG:{len:10,groups:[3,3,4]}, LB:{len:8,groups:[2,3,3]}, AE:{len:9,groups:[2,3,4]},
  SA:{len:9,groups:[2,3,4]}, TR:{len:10,groups:[3,3,4]}, US:{len:10,groups:[3,3,4]},
  CA:{len:10,groups:[3,3,4]}, MX:{len:10,groups:[2,4,4]}, BR:{len:11,groups:[2,5,4]},
  AU:{len:9,groups:[3,3,3]}, JP:{len:10,groups:[2,4,4]}, IN:{len:10,groups:[5,5]},
  RU:{len:10,groups:[3,3,2,2]}, ZA:{len:9,groups:[2,3,4]}, NG:{len:10,groups:[3,3,4]},
  KE:{len:9,groups:[3,3,3]}, GP:{len:9,groups:[3,2,2,2]}, MQ:{len:9,groups:[3,2,2,2]},
  RE:{len:9,groups:[3,2,2,2]}, GF:{len:9,groups:[3,2,2,2]}, HT:{len:8,groups:[2,2,2,2]},
};
const DEFAULT_PHONE_FMT = { len: 10, groups: [3, 3, 4] };
const phoneFmtFor = (code) => PHONE_FMT[code] || DEFAULT_PHONE_FMT;

// Véhicules proposés à l'inscription — valeurs backend bicycle/car/walk
// (mêmes que l'écran Vehicle du profil ; miroir de SIGNUP_VEHICLE_CHOICES côté
// backend, qui refuse toute autre valeur).
const SIGNUP_VEHICLES = [
  { id: 'bicycle', icon: 'bicycle', labelKey: 'bike' },
  { id: 'car', icon: 'car-outline', labelKey: 'car' },
  { id: 'walk', icon: 'walk-outline', labelKey: 'walk' },
];

// Véhicules qui exigent un permis de conduire. Miroir de
// VEHICLES_REQUIRING_LICENSE côté backend (DeliveryApp/registration_constants.py),
// qui refuse le dossier si le permis manque.
const VEHICLES_REQUIRING_LICENSE = new Set(['car']);

// Group raw digits with spaces following the selected country's pattern.
function formatPhone(value, fmt) {
  const digits = String(value || '').replace(/\D/g, '').slice(0, fmt.len);
  const parts = [];
  let i = 0;
  for (const g of fmt.groups) {
    if (i >= digits.length) break;
    parts.push(digits.slice(i, i + g));
    i += g;
  }
  if (i < digits.length) parts.push(digits.slice(i));
  return parts.join(' ');
}

// Placeholder showing the country shape, e.g. FR -> "6 12 34 56 78".
function phonePlaceholder(fmt) {
  return formatPhone('6123456789012345'.slice(0, fmt.len), fmt);
}

export default function LoginScreen() {
  // ⛔ Le SafeAreaView importe de 'react-native' ne fait RIEN sur Android : la
  // fleche de retour se superposait a l'heure de la barre de statut (constate
  // sur emulateur Android 15 le 10/09/2026, apres le passage en targetSdk 36 ou
  // l'edge-to-edge devient obligatoire). On lit donc l'inset reel, comme le
  // reste du projet (cf. VehicleScreen).
  const insets = useSafeAreaInsets();
  const { dark, colors } = useTheme();
  const s = useMemo(() => makeS(dark, colors), [dark, colors]);
  const p = useMemo(() => makeP(dark, colors), [dark, colors]);
  const { t, lang, setLang, LANGUAGES } = useLanguage();
  const { login, register } = useAuth();

  // Mode: 'login' | 'choose' | 'signup'
  const [mode, setMode] = useState('login');
  const [isPro, setIsPro] = useState(null); // null=choose, true=pro, false=particulier
  const [step, setStep] = useState(1); // 1=email/pwd, 2=tout le reste sur une page
  const [pendingValidation, setPendingValidation] = useState(false);

  // Fields (connexion : etats a part, la saisie de l'inscription n'y passe pas)
  const [loginEmail, setLoginEmail] = useState('');
  const [loginPassword, setLoginPassword] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [showPwd, setShowPwd] = useState(false);
  // « Rester connecté » : coché par défaut, dernier choix relu au montage.
  const [resterConnecte, setResterConnecte] = useState(true);
  useEffect(() => { authService.chargerResterConnecte().then(setResterConnecte).catch(() => {}); }, []);
  const [showConfirmPwd, setShowConfirmPwd] = useState(false);
  // Écran capturable (choix pro ou particulier, formulaire) : seules les infos
  // sensibles restent cachées. Mots de passe en points ; capture bloquée
  // seulement quand un mot de passe est affiché en clair (bouton œil).
  useSecureScreen('Login', showPwd || showConfirmPwd);
  // IBAN et numéro fiscal : en points dès qu'on quitte la case.
  const [champActif, setChampActif] = useState(null);
  const [nom, setNom] = useState('');
  const [prenom, setPrenom] = useState('');
  const [pseudo, setPseudo] = useState('');
  const [companyName, setCompanyName] = useState('');
  const [phone, setPhone] = useState('');
  const [address, setAddress] = useState('');
  const [addrSuggestions, setAddrSuggestions] = useState([]);
  const [addrSearching, setAddrSearching] = useState(false);
  const addrDebounceRef = useRef(null);
  const [country, setCountry] = useState('FR');
  const [phoneCountry, setPhoneCountry] = useState('FR');
  // Véhicule choisi à l'inscription (valeurs backend : bicycle/car/walk).
  const [vehicle, setVehicle] = useState('bicycle');
  // Inscription en une page (26/10/2026) : statut, déclaration des revenus
  // et compte de virement Stripe.
  const [proStatus, setProStatus] = useState('auto_entrepreneur'); // pro : auto_entrepreneur | societe_unique | societe
  const [dob, setDob] = useState('');
  const [postalCode, setPostalCode] = useState('');
  const [city, setCity] = useState('');
  // Zone de livraison : ville ou le livreur veut livrer (pas forcement la sienne).
  const [taxId, setTaxId] = useState('');
  // Erreur du numéro fiscal (format ou refus du serveur), affichée sous le champ.
  const [taxIdErreur, setTaxIdErreur] = useState('');
  const [siret, setSiret] = useState('');
  // Fiche du registre lue depuis le SIRET (France) : remplit le nom,
  // l'adresse, le code postal et la ville. null | 'recherche' | 'ok' | 'introuvable' | 'ferme'
  const [siretEtat, setSiretEtat] = useState(null);
  const [siretNom, setSiretNom] = useState('');
  // Dernier SIRET déjà recopié : une nouvelle lecture du même numéro ne
  // réécrase pas ce que le pro a corrigé à la main.
  const siretRecopieRef = useRef('');
  const [iban, setIban] = useState('');
  // Société (25/11/2026) : fonction du représentant et associés de 25 % ou
  // plus, envoyés à Stripe avec l'inscription (plus de page Stripe à part).
  const [fonction, setFonction] = useState('');
  const [proprietaires, setProprietaires] = useState(''); // moiSeul | moiEtAutres | autres | aucun
  const [associes, setAssocies] = useState([]);
  const [stripeAccepte, setStripeAccepte] = useState(false);
  const [stripeInfo, setStripeInfo] = useState(null); // { publishable_key, country, stripe_form }
  // Trajets habituels (particulier seulement) et CGU des livreurs Pearl Delivery (tous les statuts).
  const [trajets, setTrajets] = useState([{}]);
  const [cguParticulier, setCguParticulier] = useState(false);

  // Documents
  const [docIdFront, setDocIdFront] = useState(null);
  const [docIdBack, setDocIdBack] = useState(null);
  const [docIban, setDocIban] = useState(null);
  const [docKbiss, setDocKbiss] = useState(null);
  const [docLicense, setDocLicense] = useState(null);
  const [docPhoto, setDocPhoto] = useState(null);
  const [docProofAddress, setDocProofAddress] = useState(null);
  const [docRcPro, setDocRcPro] = useState(null);
  // Fins de validité de l'assurance et du permis (JJ/MM/AAAA), facultatives.
  const [finRcPro, setFinRcPro] = useState('');
  const [finPermis, setFinPermis] = useState('');
  const [docUrssaf, setDocUrssaf] = useState(null);

  // Modals
  const [countryPickerVisible, setCountryPickerVisible] = useState(false);
  const [phonePickerVisible, setPhonePickerVisible] = useState(false);
  const [langPickerVisible, setLangPickerVisible] = useState(false);
  // Aperçu en grand d'une pièce image déposée (uri), null = fermé.
  const [apercuDoc, setApercuDoc] = useState(null);
  // Feuille du bas d'une pièce : { slot, vue: 'source' (d'où ajouter) |
  // 'menu' (pièce déposée : voir, remplacer, supprimer) }, null = fermée.
  const [feuilleDoc, setFeuilleDoc] = useState(null);
  // Action à lancer une fois la feuille partie (sélecteur, alerte, aperçu).
  const actionApresFeuille = useRef(null);

  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  // Rate limiting for login
  const loginFailsRef = useRef(0);
  const [loginDisabled, setLoginDisabled] = useState(false);
  const cooldownTimerRef = useRef(null);
  useEffect(() => () => { if (cooldownTimerRef.current) clearTimeout(cooldownTimerRef.current); }, []);

  // Mot de passe oublié : 1 = adresse e-mail, 2 = code reçu et nouveau mot de passe.
  const [forgotStep, setForgotStep] = useState(1);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotCode, setForgotCode] = useState('');
  const [forgotPwd, setForgotPwd] = useState('');
  const [forgotConfirm, setForgotConfirm] = useState('');
  const [forgotInfo, setForgotInfo] = useState('');

  // Saisie complete, pour la retrouver apres un pliage ou un depliage.
  const brouillonRef = useRef(null);
  brouillonRef.current = {
    mode, isPro, step, loginEmail, loginPassword, email, password, confirmPwd,
    nom, prenom, pseudo, companyName, phone, address, country, phoneCountry, vehicle,
    proStatus, dob, postalCode, city, taxId, siret, iban, fonction, proprietaires, associes,
    docIdFront, docIdBack, docIban, docKbiss, docLicense, docPhoto, docProofAddress, docRcPro, docUrssaf,
  };
  // Connecte ou dossier envoye : rien a garder.
  const termineRef = useRef(false);
  // Brouillon d'inscription relu : avant, la saisie vide ne l'ecrase pas.
  const inscriptionPreteRef = useRef(false);
  const minuterieInscriptionRef = useRef(null);

  useEffect(() => {
    const appliquer = (b) => {
      if (!b) return;
      const fixe = (v, set) => { if (v !== undefined) set(v); };
      // Ancienne étape 3 (documents) : désormais sur la page 2.
      fixe(b.mode, setMode); fixe(b.isPro, setIsPro);
      // Brouillon sans mot de passe (repli hors coffre chiffre) : retour à la
      // page 1 pour le ressaisir, la page 2 ne le redemande pas.
      const etape = b.step === 3 ? 2 : b.step;
      fixe(etape === 2 && !b.password ? 1 : etape, setStep);
      fixe(b.loginEmail, setLoginEmail); fixe(b.loginPassword, setLoginPassword);
      fixe(b.email, setEmail); fixe(b.password, setPassword); fixe(b.confirmPwd, setConfirmPwd);
      fixe(b.nom, setNom); fixe(b.prenom, setPrenom); fixe(b.pseudo, setPseudo);
      fixe(b.companyName, setCompanyName); fixe(b.phone, setPhone); fixe(b.address, setAddress);
      fixe(b.country, setCountry); fixe(b.phoneCountry, setPhoneCountry); fixe(b.vehicle, setVehicle);
      fixe(b.proStatus, setProStatus); fixe(b.dob, setDob); fixe(b.postalCode, setPostalCode);
      fixe(b.city, setCity); fixe(b.taxId, setTaxId); fixe(b.siret, setSiret);
      // La case du contrat Stripe n'est jamais rendue cochée.
      fixe(b.iban, setIban);
      fixe(b.fonction, setFonction); fixe(b.proprietaires, setProprietaires);
      if (Array.isArray(b.associes)) setAssocies(b.associes);
      fixe(b.docIdFront, setDocIdFront); fixe(b.docIdBack, setDocIdBack); fixe(b.docIban, setDocIban);
      fixe(b.docKbiss, setDocKbiss); fixe(b.docLicense, setDocLicense); fixe(b.docPhoto, setDocPhoto);
      fixe(b.docProofAddress, setDocProofAddress); fixe(b.docRcPro, setDocRcPro); fixe(b.docUrssaf, setDocUrssaf);
    };
    const memoire = brouillonMemoire;
    brouillonMemoire = null;
    if (memoire && Date.now() - memoire.demonte < VALIDITE_BROUILLON) {
      appliquer(memoire.brouillon);
      inscriptionPreteRef.current = true;
    } else {
      // Pas de pliage juste avant : l'inscription laissee en cours (refus,
      // reseau, app fermee) est rendue, sans etre effacee.
      lireBrouillonConnexion()
        .then((b) => b || lireBrouillonInscription())
        .then(appliquer)
        .catch(() => {})
        .finally(() => { inscriptionPreteRef.current = true; });
    }
    const retirer = noterBrouillonConnexion(() => (termineRef.current ? null : brouillonRef.current));
    return () => {
      retirer();
      brouillonMemoire = termineRef.current ? null : { brouillon: brouillonRef.current, demonte: Date.now() };
    };
  }, []);

  // Brouillon d'inscription : ecrit apres chaque changement (anti-rebond) et
  // aussitot a la mise en arriere-plan (utils/brouillonInscription.js).
  const sauverInscription = useCallback(() => {
    if (minuterieInscriptionRef.current) { clearTimeout(minuterieInscriptionRef.current); minuterieInscriptionRef.current = null; }
    if (!inscriptionPreteRef.current || termineRef.current) return;
    ecrireBrouillonInscription(brouillonRef.current);
  }, []);
  useEffect(() => {
    if (!inscriptionPreteRef.current || termineRef.current) return;
    if (minuterieInscriptionRef.current) clearTimeout(minuterieInscriptionRef.current);
    minuterieInscriptionRef.current = setTimeout(sauverInscription, 500);
  }, [sauverInscription, mode, isPro, step, email, password, confirmPwd, nom, prenom, pseudo, companyName, phone, address,
    country, phoneCountry, vehicle, proStatus, dob, postalCode, city, taxId, siret, iban, fonction, proprietaires, associes,
    docIdFront, docIdBack, docIban, docKbiss, docLicense, docPhoto, docProofAddress, docRcPro, docUrssaf]);
  useEffect(() => {
    const abonnement = AppState.addEventListener('change', (etat) => { if (etat !== 'active') sauverInscription(); });
    return () => {
      abonnement.remove();
      // Ecran quitte avec une ecriture en attente : faite tout de suite.
      if (minuterieInscriptionRef.current) sauverInscription();
    };
  }, [sauverInscription]);

  const selectedCountry = COUNTRIES.find(c => c.code === country) || COUNTRIES[0];
  // SIRET (14 chiffres, fiche du registre) seulement en France et outre-mer.
  const paysSiret = estPaysSiret(country);
  const selectedPhoneCountry = COUNTRIES.find(c => c.code === phoneCountry) || COUNTRIES[0];
  const phoneFmt = phoneFmtFor(phoneCountry);
  // SASU, EURL : une société dont le livreur est l'associé unique. Pour le
  // serveur et Stripe c'est une société ; la question des 25 % est réglée.
  const associeUnique = isPro && proStatus === 'societe_unique';
  const legalStatus = isPro ? (associeUnique ? 'societe' : proStatus) : 'particulier';
  // Numéro fiscal personnel (DAC7) : particulier et auto-entrepreneur, pas les sociétés.
  const demandeFiscal = legalStatus === 'particulier' || legalStatus === 'auto_entrepreneur';
  // Particulier : pays ouverts seulement, voiture seulement (le serveur refuse
  // aussi les autres cas, son message s'affiche tel quel).
  const particulierPaysOk = isPro !== false || PAYS_PARTICULIER.includes(country);
  const assuranceParticulier = isPro === false && PAYS_ASSURANCE_PARTICULIER.includes(country);
  useEffect(() => {
    if (isPro === false && vehicle !== 'car') setVehicle('car');
  }, [isPro, vehicle]);
  const passerAutoEntrepreneur = () => {
    setIsPro(true);
    setProStatus('auto_entrepreneur');
    setError('');
  };

  // Page 2 : le pays de résidence dit si le compte de virement Stripe est
  // créé dès l'inscription (société : compte entreprise, représentant et associés).
  useEffect(() => {
    if (mode !== 'signup' || step !== 2) return undefined;
    let actif = true;
    authService.getStripeInscription(country)
      .then((d) => { if (actif) setStripeInfo(d && d.publishable_key ? d : null); })
      .catch(() => { if (actif) setStripeInfo(null); });
    return () => { actif = false; };
  }, [mode, step, country]);
  const stripeActif = !!stripeInfo?.stripe_form;
  const societeStripe = stripeActif && legalStatus === 'societe';
  // Associés : 3 au plus avec le représentant, 4 sans lui (4 personnes en tout).
  const proprio = associeUnique ? 'moiSeul' : proprietaires;
  const maxAssocies = proprio === 'moiEtAutres' ? 3 : 4;
  const associesVisibles = proprio === 'moiEtAutres' || proprio === 'autres';
  const majAssocie = (i, champ, v) => setAssocies((l) => l.map((a, j) => (j === i ? { ...a, [champ]: v } : a)));
  const choisirProprietaires = (id) => {
    setProprietaires(id);
    if (id === 'moiEtAutres' || id === 'autres') {
      setAssocies((l) => (l.length ? l.slice(0, id === 'moiEtAutres' ? 3 : 4) : [{}]));
    }
  };

  // SIRET complet (France) : la fiche du registre public remplit le nom,
  // l'adresse, le code postal et la ville, toujours modifiables. Registre
  // muet ou en panne : rien n'est bloqué, le pro saisit à la main.
  const siretChiffres = siret.replace(/\D/g, '');
  useEffect(() => {
    if (mode !== 'signup' || step !== 2 || !isPro || country !== 'FR' || siretChiffres.length !== 14) {
      setSiretEtat(null);
      return undefined;
    }
    let actif = true;
    setSiretEtat('recherche');
    authService.verifierSiret(siretChiffres)
      .then((r) => {
        if (!actif) return;
        const d = (r && r.data) || r || {};
        if (r?.valid === false) { setSiretEtat('introuvable'); return; }
        if (!r || r.valid !== true) { setSiretEtat(null); return; }
        if (r.active === false || d.active === false) { setSiretEtat('ferme'); return; }
        const adr = d.registered_address || {};
        setSiretNom(d.name || '');
        if (siretRecopieRef.current !== siretChiffres) {
          siretRecopieRef.current = siretChiffres;
          if (d.name) setCompanyName(d.name);
          if (adr.line1) setAddress(adr.line1);
          if (adr.postal_code) setPostalCode(adr.postal_code);
          if (adr.city) setCity(adr.city);
          setAddrSuggestions([]);
        }
        setSiretEtat('ok');
      })
      .catch(() => { if (actif) setSiretEtat(null); });
    return () => { actif = false; };
  }, [mode, step, isPro, country, siretChiffres]);

  // Source choisie dans la feuille du bas : appareil photo, photothèque, ou
  // fichier (images, plus PDF pour la paperasse : KBIS, justificatif, RC Pro…).
  const pickDocument = async (setter, allowPdf, source) => {
    // Erreur du sélecteur : message au lieu d'une promesse rejetée sans suite.
    try {
      if (source === 'file') {
        const result = await sansRechargement(() => DocumentPicker.getDocumentAsync({
          type: allowPdf ? ['image/*', 'application/pdf'] : ['image/*'],
          copyToCacheDirectory: true,
        }));
        if (!result.canceled && result.assets?.length > 0) {
          const asset = result.assets[0];
          setter({ uri: asset.uri, size: asset.size ?? null, type: asset.mimeType ?? 'application/octet-stream', name: asset.name ?? null });
        }
        return;
      }
      if (source === 'camera') {
        const perm = await ImagePicker.requestCameraPermissionsAsync();
        if (!perm.granted) { Alert.alert(t('cameraDeniedTitle'), t('cameraDeniedMsg')); return; }
      }
      const options = { mediaTypes: ['images'], quality: 0.7 };
      const result = await sansRechargement(() => (source === 'camera' ? ImagePicker.launchCameraAsync(options) : ImagePicker.launchImageLibraryAsync(options)));
      if (!result.canceled && result.assets?.length > 0) {
        const asset = result.assets[0];
        setter({ uri: asset.uri, size: asset.fileSize ?? null, type: asset.mimeType ?? 'image/jpeg', name: asset.fileName ?? null });
      }
    } catch {
      Alert.alert(t('docUploadError') || "Impossible d'ajouter le document. Veuillez réessayer.");
    }
  };

  // Mandatory registration documents. Same base set for every driver;
  // pros also provide their company paperwork. `pdf: true` → the file
  // picker also accepts a PDF; photos (selfie, ID card) stay image-only.
  const docFields = [
    { slot: 'profile_photo', url: 'profile_photo_url', label: t('docProfilePhoto'), aide: t('docHelpPhoto'), value: docPhoto, setter: setDocPhoto, icon: 'person-circle-outline', pdf: false },
    { slot: 'id_front', url: 'id_card_front_url', label: t('idCardFront'), aide: t('docHelpId'), value: docIdFront, setter: setDocIdFront, icon: 'card-outline', pdf: false },
    { slot: 'id_back', url: 'id_card_back_url', label: t('idCardBack'), aide: t('docHelpId'), value: docIdBack, setter: setDocIdBack, icon: 'card-outline', pdf: false },
    // Réclamé dès que le livreur déclare une voiture : sans lui, un livreur
    // motorisé arrivait à la validation admin sans qu'aucun permis n'ait été
    // demandé. Le backend l'exige aussi, la liste ci-dessous étant tout ce que
    // l'écran envoie.
    ...(VEHICLES_REQUIRING_LICENSE.has(vehicle) ? [
      { slot: 'driver_license', url: 'driver_license_url', label: t('driverLicense'), aide: t('docHelpLicense'), value: docLicense, setter: setDocLicense, icon: 'car-outline', pdf: true,
        fin: { champ: 'driver_license_expiry_date', valeur: finPermis, setter: setFinPermis, passee: 'docFinPermisPassee' } },
    ] : []),
    { slot: 'proof_of_address', url: 'proof_of_address_url', label: t('docProofOfAddress'), aide: t('docHelpAddress'), value: docProofAddress, setter: setDocProofAddress, icon: 'home-outline', pdf: true },
    // Particulier au Royaume-Uni ou en Irlande : attestation d'assurance
    // « hire and reward », envoyée dans le champ de la RC Pro.
    ...(assuranceParticulier ? [
      { slot: 'rc_pro', url: 'rc_pro_url', label: t('docInsuranceHireReward'), aide: t('docHelpInsuranceHireReward'), value: docRcPro, setter: setDocRcPro, icon: 'shield-checkmark-outline', pdf: true,
        fin: { champ: 'rc_pro_expiry_date', valeur: finRcPro, setter: setFinRcPro, passee: 'docFinRcProPassee' } },
    ] : []),
    ...(isPro ? [
      { slot: 'rc_pro', url: 'rc_pro_url', label: t('docRcPro'), aide: t('docHelpRcPro'), value: docRcPro, setter: setDocRcPro, icon: 'shield-checkmark-outline', pdf: true,
        fin: { champ: 'rc_pro_expiry_date', valeur: finRcPro, setter: setFinRcPro, passee: 'docFinRcProPassee' } },
      ...(legalStatus === 'societe' ? [{ slot: 'kbis', url: 'kbis_doc_url', label: t('docKbiss'), aide: t('docHelpKbis'), value: docKbiss, setter: setDocKbiss, icon: 'document-text-outline', pdf: true }] : []),
    ] : []),
  ];

  // Back navigation
  const handleBack = () => {
    setError('');
    if (mode === 'login') return;
    if (mode === 'forgot') {
      if (forgotStep === 2) { setForgotStep(1); setForgotInfo(''); return; }
      setMode('login'); return;
    }
    if (mode === 'choose') { setMode('login'); return; }
    if (step === 2) { setStep(1); return; }
    if (isPro !== null) { setIsPro(null); setMode('choose'); return; }
    setMode('login');
  };

  // Touche retour Android : etape precedente, puis la connexion. Sur la
  // connexion, comportement normal (quitter l'app).
  useEffect(() => {
    const sub = BackHandler.addEventListener('hardwareBackPress', () => {
      if (pendingValidation) {
        setPendingValidation(false); setMode('login'); setIsPro(null); setStep(1); setError('');
        return true;
      }
      if (mode === 'login') return false;
      handleBack();
      return true;
    });
    return () => sub.remove();
  });

  // Nouvelle etape : la page repart du haut.
  const scrollRef = useRef(null);
  useEffect(() => {
    scrollRef.current?.scrollTo({ y: 0, animated: false });
  }, [mode, step]);

  // Login with rate limiting and validation
  const handleLogin = async () => {
    setError('');
    if (loginDisabled) {
      setError(t('loginCooldown') || 'Trop de tentatives. Veuillez patienter 30 secondes.');
      return;
    }
    if (!loginEmail.trim() && !loginPassword.trim()) { setError(t('errorBothEmpty') || 'Veuillez saisir votre email et mot de passe'); return; }
    if (!loginEmail.trim()) { setError(t('errorNoEmail') || 'Veuillez saisir votre email'); return; }
    if (!isValidEmail(loginEmail.trim())) { setError(t('errorInvalidEmail') || 'Format email invalide'); return; }
    if (!loginPassword.trim()) { setError(t('errorNoPassword') || 'Veuillez saisir votre mot de passe'); return; }
    if (loading) return;
    setLoading(true);
    // Choix « Rester connecté » posé avant la connexion : il règle la fin de session.
    await authService.definirResterConnecte(resterConnecte);
    // Exception imprévue : traitée comme une coupure réseau, le bouton ne reste jamais bloqué.
    let result;
    try { result = await login(loginEmail.trim(), loginPassword); } catch { result = { network: true }; }
    setLoading(false);
    if (result && result.ok) { termineRef.current = true; effacerBrouillonConnexion(); return; } // AuthContext sets the user -> navigation happens
    if (result && result.pending) { setPendingValidation(true); return; }
    // Seul un refus des identifiants (401) compte comme une tentative ratée :
    // une coupure réseau ou un refus temporaire du serveur n'accuse jamais
    // le mot de passe.
    if (result && result.network) { setError(t('errorNetwork')); return; }
    if (result && result.status === 429) { setError(t('errorTooManyRequests')); return; }
    // Compte refusé ou suspendu (code du serveur) : message dédié ; sans code, message habituel.
    if (result && result.status === 403) { setError(t(cleRefusConnexion(result.code) || 'loginNoDriverAccount')); return; }
    if (result && result.status !== 401) { setError(t('genericError')); return; }
    loginFailsRef.current += 1;
    if (loginFailsRef.current >= MAX_LOGIN_FAILS) {
      setLoginDisabled(true);
      setError(t('loginCooldown') || 'Trop de tentatives. Veuillez patienter 30 secondes.');
      cooldownTimerRef.current = setTimeout(() => {
        setLoginDisabled(false);
        loginFailsRef.current = 0;
      }, LOGIN_COOLDOWN_MS);
    } else {
      setError(t('loginErrorCredentials') || 'Email ou mot de passe incorrect');
    }
  };

  // Mot de passe oublié, étape 1 : un code est envoyé à l'adresse du compte.
  // Le serveur répond pareil que le compte existe ou non.
  const ouvrirMotDePasseOublie = () => {
    setError(''); setForgotInfo(''); setForgotStep(1);
    setForgotEmail(loginEmail.trim()); setForgotCode(''); setForgotPwd(''); setForgotConfirm('');
    setMode('forgot');
  };
  const erreurMotDePasseOublie = (e) => {
    if (e?.isNetworkError) return t('errorNetwork');
    if (e?.status === 429) return t('errorTooManyRequests');
    const m = e?.serverMessage || '';
    if (/invalid otp/i.test(m)) return t('forgotCodeInvalid');
    if (/at least 10 characters/i.test(m)) return t('errorPasswordWeak');
    if (/invalid email/i.test(m)) return t('errorInvalidEmail');
    return m || t('genericError');
  };
  const envoyerCodeOublie = async () => {
    setError(''); setForgotInfo('');
    const adresse = forgotEmail.trim();
    if (!adresse) { setError(t('errorNoEmail')); return; }
    if (!isValidEmail(adresse)) { setError(t('errorInvalidEmail')); return; }
    if (loading) return;
    setLoading(true);
    try {
      await authService.forgotPassword(adresse);
      setForgotStep(2);
      setForgotInfo(t('forgotCodeSent'));
    } catch (e) {
      setError(erreurMotDePasseOublie(e));
    } finally {
      setLoading(false);
    }
  };
  // Étape 2 : code et nouveau mot de passe, puis retour à la connexion.
  const enregistrerMotDePasseOublie = async () => {
    setError('');
    const code = forgotCode.replace(/\s+/g, '');
    if (!code || !forgotPwd || !forgotConfirm) { setError(t('errorEmpty')); return; }
    if (!isStrongPassword(forgotPwd)) { setError(t('errorPasswordWeak')); return; }
    if (forgotPwd !== forgotConfirm) { setError(t('errorPasswordMismatch')); return; }
    if (loading) return;
    setLoading(true);
    try {
      await authService.resetPassword({ email: forgotEmail.trim(), otp: code, new_password: forgotPwd });
      setLoginEmail(forgotEmail.trim());
      setLoginPassword('');
      loginFailsRef.current = 0;
      setForgotStep(1); setForgotCode(''); setForgotPwd(''); setForgotConfirm(''); setForgotInfo('');
      setMode('login');
      Alert.alert(t('success'), t('forgotDone'));
    } catch (e) {
      setError(erreurMotDePasseOublie(e));
    } finally {
      setLoading(false);
    }
  };

  // Suggestions d'adresse — Photon (OpenStreetMap), le meme geocodeur que
  // l'inscription user et pro. Gratuit et sans cle : la facturation Google
  // est coupee en prod, ne PAS basculer sur Places.
  const fetchAddressSuggestions = useCallback((q, iso) => {
    if (addrDebounceRef.current) clearTimeout(addrDebounceRef.current);
    if (!q || q.trim().length < 3) { setAddrSuggestions([]); return; }
    addrDebounceRef.current = setTimeout(async () => {
      try {
        setAddrSearching(true);
        const res = await fetch(
          `https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=8&lang=fr`
        );
        const json = await res.json();
        const cible = String(iso || 'FR').toUpperCase();
        const vus = new Set();
        const items = (json.features || [])
          // On restreint au pays de residence choisi : sans ce filtre, une rue
          // homonyme a l'etranger remonte avant la bonne.
          .filter((f) => (f.properties?.countrycode || '').toUpperCase() === cible)
          .map((f) => {
            const pr = f.properties || {};
            const rue = [pr.housenumber, pr.street || pr.name].filter(Boolean).join(' ');
            const ville = [pr.postcode, pr.city || pr.district].filter(Boolean).join(' ');
            return { label: [rue, ville].filter(Boolean).join(', '), rue, cp: pr.postcode || '', ville: pr.city || pr.district || '' };
          })
          .filter((sg) => sg.label && !vus.has(sg.label) && vus.add(sg.label));
        setAddrSuggestions(items.slice(0, 5));
      } catch (e) {
        // Reseau ou geocodeur indisponible : on laisse la saisie libre,
        // l'inscription ne doit jamais etre bloquee par une suggestion.
        setAddrSuggestions([]);
      } finally {
        setAddrSearching(false);
      }
    }, 300);
  }, []);

  // Signup
  const handleSignup = async () => {
    setError('');
    // Step 1: email + password
    if (step === 1) {
      if (!email.trim() || !password.trim() || !confirmPwd.trim()) { setError(t('errorEmpty') || 'Veuillez remplir tous les champs'); return; }
      if (!isValidEmail(email.trim())) { setError(t('errorInvalidEmail') || 'Format email invalide'); return; }
      if (!isStrongPassword(password)) { setError(t('errorPasswordWeak') || 'Le mot de passe doit contenir au moins 10 caractères, une majuscule, une minuscule et un chiffre'); return; }
      if (password !== confirmPwd) { setError(t('errorPasswordMismatch') || 'Les mots de passe ne correspondent pas'); return; }
      setStep(2);
      return;
    }
    // Page 2 : tout le reste, puis envoi de la demande.
    const ibanPropre = iban.replace(/\s+/g, '').toUpperCase();
    // Numéro d'activité selon le pays : SIRET en France et outre-mer, numéro
    // d'immatriculation de l'entreprise ailleurs (mêmes règles que le serveur).
    const numeroActivite = isPro ? numeroActiviteNormalise(siret, country) : null;
    const siretPropre = numeroActivite || siret.replace(/\s+/g, '');
    if (!prenom.trim() || !nom.trim() || !phone.trim() || !address.trim() || !postalCode.trim() || !city.trim() || (demandeFiscal && !taxId.trim())) { setError(t('errorEmpty') || 'Veuillez remplir tous les champs'); return; }
    if (legalStatus === 'auto_entrepreneur' && !numeroFiscalValide(country, taxId)) { setTaxIdErreur(t('errorTaxId')); setError(t('errorTaxId')); return; }
    if (isPro && legalStatus !== 'auto_entrepreneur' && !companyName.trim()) { setError(t('errorEmpty') || 'Veuillez remplir tous les champs'); return; }
    if (!dateValide(dob)) { setError(t('payoutSetupInvalidDob')); return; }
    if (isPro && !numeroActivite) { setError(t(paysSiret ? 'errorSiret' : 'errorNumeroEntreprise')); return; }
    if (isPro && paysSiret && siretEtat === 'introuvable') { setError(t('siretNotFound')); return; }
    if (isPro && paysSiret && siretEtat === 'ferme') { setError(t('siretClosed')); return; }
    if (ibanPropre.length < 15) { setError(t('errorIban')); return; }
    if (docFields.some(f => !f.value?.uri)) { setError(t('errorDocsRequired') || 'Tous les documents sont obligatoires.'); return; }
    // Fins de validité saisies : date réelle, pas déjà passée.
    const finsValidite = {};
    for (const f of docFields) {
      if (!f.fin) continue;
      const lue = lireDateFinValidite(f.fin.valeur);
      if (lue.erreur) { setError(t(lue.erreur === 'passee' ? f.fin.passee : 'docFinInvalide')); return; }
      if (lue.iso) finsValidite[f.fin.champ] = lue.iso;
    }
    const liste = associesVisibles ? associes : [];
    if (societeStripe) {
      const associeIncomplet = (a) => !a.firstName?.trim() || !a.lastName?.trim() || !a.email?.trim()
        || !a.line1?.trim() || !a.postalCode?.trim() || !a.city?.trim();
      if (!fonction.trim() || !proprio || (associesVisibles && !liste.length) || liste.some(associeIncomplet)) {
        setError(t('errorOwners')); return;
      }
      if (liste.some((a) => !dateValide(a.dob || ''))) { setError(t('payoutSetupInvalidDob')); return; }
      if (liste.some((a) => !isValidEmail(a.email.trim()))) { setError(t('errorInvalidEmail') || 'Format email invalide'); return; }
    }
    if (!isPro && !particulierPaysOk) { setError(t('particulierCountryClosed')); return; }
    if (!isPro && vehicle !== 'car') { setError(t('particulierCarOnly')); return; }
    if (!isPro && !(trajets.length > 0 && trajets.every(trajetComplet))) { setError(t('cotransportRoutesRequired')); return; }
    if (!cguParticulier) { setError(t('cotransportCguRequired')); return; }
    if (stripeActif && !stripeAccepte) { setError(t('errorStripeTerms')); return; }
    setLoading(true);
    let docUrls;
    try {
      const urls = await Promise.all(docFields.map(f =>
        uploadService.uploadDriverDoc({ fileUri: f.value.uri, slot: f.slot, size: f.value.size, contentType: f.value.type })
      ));
      docUrls = {};
      docFields.forEach((f, i) => { docUrls[f.url] = urls[i]; });
    } catch (uploadErr) {
      setLoading(false);
      setError(t('errorUploadFailed') || "Échec de l'envoi des documents. Veuillez réessayer.");
      return;
    }
    // Compte de virement Stripe : jeton fabriqué ici, compte créé par le
    // serveur avec l'inscription (annulée entière si Stripe refuse).
    let accountToken;
    let personTokens;
    if (stripeActif) {
      try {
        const cle = stripeInfo.publishable_key;
        const paysStripe = stripeInfo.country || country;
        let jeton;
        if (societeStripe) {
          // Société : compte entreprise, puis le représentant (en premier) et
          // chaque associé de 25 % ou plus, chacun par son jeton de personne.
          const tel = `${selectedPhoneCountry.phoneCode}${phone.replace(/\D/g, '').replace(/^0/, '')}`;
          jeton = await creerJetonSociete(cle, {
            companyName, siret: siretPropre, line1: address, postalCode, city, phone: tel,
            // Représentant (dirigeant) toujours envoyé ; associés seulement
            // si la question des propriétaires a reçu une réponse.
            dirigeantsFournis: true, proprietairesFournis: !!proprio,
          }, paysStripe);
          if (!jeton.id) { setLoading(false); setError(jeton.erreur || t('stripeSetupError')); return; }
          const personnes = [
            {
              firstName: prenom, lastName: nom, dob, email: email.trim(), phone: tel,
              line1: address, postalCode, city, representant: true, titre: fonction,
              proprietaire: proprio === 'moiSeul' || proprio === 'moiEtAutres',
            },
            ...liste.map((a) => ({ ...a, proprietaire: true })),
          ];
          personTokens = [];
          for (const pers of personnes) {
            const jp = await creerJetonPersonne(cle, pers, paysStripe);
            if (!jp.id) { setLoading(false); setError(jp.erreur || t('stripeSetupError')); return; }
            personTokens.push(jp.id);
          }
        } else {
          jeton = await creerJetonCompte(cle, {
            firstName: prenom, lastName: nom, dob, line1: address, postalCode, city, email: email.trim(),
          }, paysStripe);
          if (!jeton.id) { setLoading(false); setError(jeton.erreur || t('stripeSetupError')); return; }
        }
        accountToken = jeton.id;
      } catch {
        setLoading(false); setError(t('errorNetwork') || t('genericError')); return;
      }
    }
    // Domicile du particulier : adresse saisie géocodée en silence ; échec =
    // inscription sans domicile.
    const domicile = isPro ? null : await geocoderAdresse(`${address.trim()}, ${postalCode.trim()} ${city.trim()}`);
    let result;
    // Exception imprévue : le chargement s'arrête et l'erreur s'affiche.
    try { result = await register({
      email: email.trim(), password, nom: nom.trim(), prenom: prenom.trim(), pseudo: pseudo.trim(),
      phone: phone.trim(), phoneCode: selectedPhoneCountry.phoneCode, country, companyName: companyName.trim(),
      legal_status: legalStatus,
      legal_address: `${address.trim()}, ${postalCode.trim()} ${city.trim()}`,
      postal_code: postalCode.trim(), city: city.trim(), birth_date: dateIso(dob), tax_id: demandeFiscal ? taxId.trim() : '',
      siret: isPro ? siretPropre : '',
      iban: ibanPropre, iban_holder_name: legalStatus === 'societe' ? companyName.trim() : `${prenom.trim()} ${nom.trim()}`,
      account_token: accountToken, person_tokens: personTokens,
      vehicle_type: vehicle, role: isPro ? 'professionaluser' : 'user', documents: docUrls,
      ...finsValidite,
      // CGU des livreurs Pearl Delivery : acceptées par tous les statuts.
      cgu_acceptees: true, cgu_version: CGU_VERSION,
      ...(isPro ? {} : {
        trajets: trajetsPourServeur(trajets),
        ...(domicile ? { domicile_lat: domicile.lat, domicile_lng: domicile.lng } : {}),
      }),
    }); } catch { result = null; }
    setLoading(false);
    if (result && result.ok) { termineRef.current = true; effacerBrouillonConnexion(); effacerBrouillonInscription(); setPendingValidation(true); return; }
    // Fin de validité refusée (date passée) : message traduit.
    const champFin = result?.champs && ['rc_pro_expiry_date', 'driver_license_expiry_date'].find((c) => result.champs[c]);
    if (champFin) { setError(t(champFin === 'rc_pro_expiry_date' ? 'docFinRcProPassee' : 'docFinPermisPassee')); return; }
    // Numéro fiscal refusé : message traduit sous le champ (jamais le texte brut).
    const erreurFiscale = !!result?.champs?.tax_id;
    if (erreurFiscale) setTaxIdErreur(t('errorTaxId'));
    const messageGenerique = !result?.error || result.error === t('genericError');
    setError((erreurFiscale && messageGenerique ? t('errorTaxId') : '') || (result && result.error) || t('genericError'));
  };

  // Demande envoyée, compte en attente de validation : une pastille, un
  // titre, une ligne grise, les étapes à venir, un seul bouton en bas (14/12/2026).
  if (pendingValidation) {
    return (
      <SafeAreaView style={{flex:1, backgroundColor: dark ? colors.bg : '#fff'}}>
        <ScrollView contentContainerStyle={{flexGrow:1, justifyContent:'center', alignItems:'center', paddingHorizontal:32, paddingBottom:40}}>
          <View style={s.attenteIcone}>
            <Ionicons name="time-outline" size={36} color={BRAND} />
          </View>
          <Text style={s.attenteTitre}>{t('pendingTitle') || 'En attente de validation'}</Text>
          <Text style={s.attenteTexte}>{t('pendingMsg')}</Text>
          <View style={s.attenteEtapes}>
            {[
              { icon: 'mail-outline', text: t('pendingEmail') },
              { icon: 'shield-checkmark-outline', text: t('pendingReview') || 'Vérification sous 24-48h ouvrées' },
              { icon: 'notifications-outline', text: t('pendingNotif') || 'Vous serez notifié du résultat' },
            ].map((item, i) => (
              <View key={item.icon} style={[s.attenteEtape, i > 0 && { marginTop: 14 }]}>
                <Ionicons name={item.icon} size={20} color={BRAND} />
                <Text style={s.attenteEtapeTxt}>{item.text}</Text>
              </View>
            ))}
          </View>
        </ScrollView>
        <View style={{paddingHorizontal:24, paddingTop:8, paddingBottom: 20 + (Platform.OS === 'android' ? insets.bottom : 0)}}>
          <Pressable onPress={() => { setPendingValidation(false); setMode('login'); setIsPro(null); setStep(1); setError(''); }}
            style={s.attenteBouton} accessibilityRole="button">
            <Text style={s.btnTxt}>{t('pendingBackLogin') || 'Retour à la connexion'}</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    );
  }

  const isSignup = mode === 'signup' || mode === 'choose';

  const errorBox = error ? (
    <View style={{backgroundColor: dark ? '#3a1d1d' : '#FEE2E2', borderRadius:10, padding:12, marginBottom:16, flexDirection:'row', alignItems:'center'}}>
      <Ionicons name="alert-circle" size={18} color="#EF4444" />
      <Text style={{color: dark ? '#ff8a80' : '#EF4444', fontSize:13, marginLeft:8, flex:1}}>{error}</Text>
    </View>
  ) : null;
  // Titre de section de la page 2 (icône + libellé, filet au-dessus).
  const section = (icone, titre, premier = false) => (
    <View style={[p.section, premier && p.sectionPremier]}>
      <Ionicons name={icone} size={18} color={dark ? colors.text : '#111'} />
      <Text style={p.sectionTxt}>{titre}</Text>
    </View>
  );

  // Voile des fenetres sur tout l'ecran, barres systeme comprises.
  const voile = { flex:1, backgroundColor: colors.overlay, justifyContent:'flex-end' };
  const basFeuille = Math.max(40, insets.bottom + 16);
  // Deplie : feuille a la largeur d'un telephone, centree (plie : inchange).
  const largeurFeuille = ecranDeplie() ? { width: largeurMoitie(), alignSelf:'center' } : null;

  return (
    <KeyboardAvoidingView style={{flex:1, backgroundColor: dark ? colors.bg : '#fff'}} behavior="padding">
      <SafeAreaView style={{flex:1}}>
        {/* Back arrow */}
        {(mode !== 'login') && (
          // iOS : le SafeAreaView pose deja la marge du haut, l'ajouter encore
          // doublait le blanc. Android : ce SafeAreaView ne fait rien, inset lu.
          <View style={{paddingHorizontal:12, paddingTop: (Platform.OS === 'android' ? insets.top : 0) + 8}}>
            <BoutonRetour onPress={handleBack} />
          </View>
        )}

        {/* Logo — fixed top (inscription/choix). En mode login il est rendu
            DANS le contenu centré du ScrollView pour être centré avec le form. */}
        {mode === 'signup' && step === 1 && (
          <View style={{alignItems:'center', paddingTop:12, paddingBottom:4}}>
            <View style={[s.logoTuile, s.logoTuilePetite]}>
              <Image source={LOGO} style={s.logoImg} />
            </View>
            <Text style={{fontSize:22, fontWeight:'900', color: dark ? colors.text : '#111', marginTop:10}}>Pearl Delivery</Text>
          </View>
        )}

        <ScrollView ref={scrollRef} contentContainerStyle={{flexGrow:1, justifyContent:'center', paddingHorizontal:24, paddingVertical:20}} keyboardShouldPersistTaps="handled">

          {/* Step title on form pages */}
          {mode === 'signup' && isPro !== null && (
            <Text style={{fontSize:18, fontWeight:'800', color: dark ? colors.text : '#111', marginBottom:16}}>
              {step === 1 ? (t('stepEmail') || 'Identifiants') : (t('stepInfo') || 'Informations')}
            </Text>
          )}

          {/* Error (connexion : sous le logo, contre le formulaire) */}
          {mode !== 'login' && mode !== 'forgot' && errorBox}

          {/* === LOGIN === */}
          {mode === 'login' && (
            <>
              {/* Logo centré avec le formulaire (le ScrollView centre verticalement) */}
              <View style={{alignItems:'center', marginBottom:32}}>
                <View style={s.logoTuile}>
                  <Image source={LOGO} style={s.logoImg} />
                </View>
                <Text style={{fontSize:28, fontWeight:'900', color: dark ? colors.text : '#111', marginTop:16}}>Pearl Delivery</Text>
                <Text style={{fontSize:15, color: dark ? colors.textMuted : '#6B7280', marginTop:4}}>{t('loginTitle')}</Text>
              </View>
              {errorBox}
              <Text style={s.label}>{t('emailLabel')}</Text>
              <View style={s.champ}>
                <Ionicons name="mail-outline" size={20} color="#9CA3AF" />
                <TextInput style={s.champInput} value={loginEmail} onChangeText={setLoginEmail} placeholder={t('loginEmail') || 'email@exemple.com'} placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} autoComplete="email" textContentType="username" importantForAutofill="yes" />
              </View>
              <Text style={s.label}>{t('password') || 'Mot de passe'}</Text>
              <View style={s.champ}>
                <Ionicons name="lock-closed-outline" size={20} color="#9CA3AF" />
                <TextInput style={s.champInput} value={loginPassword} onChangeText={setLoginPassword} placeholder="••••••••" placeholderTextColor={dark ? colors.textFaint : '#aaa'} secureTextEntry={!showPwd} autoCapitalize="none" autoCorrect={false} autoComplete="password" textContentType="password" importantForAutofill="yes" />
                <Pressable onPress={() => setShowPwd(v => !v)} hitSlop={10} style={{padding:4}}>
                  <Ionicons name={showPwd ? 'eye-off-outline' : 'eye-outline'} size={22} color="#9CA3AF" />
                </Pressable>
              </View>
              <Pressable onPress={() => setResterConnecte(v => !v)} hitSlop={8} style={s.resterLigne} accessibilityRole="checkbox" accessibilityState={{ checked: resterConnecte }}>
                <View style={[s.resterCase, resterConnecte && s.resterCaseCochee]}>
                  {resterConnecte && <Ionicons name="checkmark" size={15} color="#fff" />}
                </View>
                <Text style={[s.resterTxt, dark && { color: colors.textSoft }]}>{t('resterConnecte') || 'Rester connecté'}</Text>
              </Pressable>
              <Pressable style={[s.btn, loginDisabled && { opacity: 0.5 }]} onPress={handleLogin} disabled={loginDisabled || loading}>
                {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{t('loginButton') || 'Se connecter'}</Text>}
              </Pressable>
              <TouchableOpacity onPress={ouvrirMotDePasseOublie} style={{alignItems:'center', paddingTop:16}}>
                <Text style={{color:BRAND, fontSize:15, fontWeight:'700'}}>{t('forgotPasswordLink')}</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={() => { setMode('choose'); setIsPro(null); setStep(1); setError(''); }} style={{alignItems:'center', paddingVertical:20}}>
                <Text style={{color: dark ? colors.textMuted : '#6B7280', fontSize:15}}>
                  {t('noAccount') || 'Pas de compte ?'} <Text style={{color:BRAND, fontWeight:'800'}}>{t('signUp') || "S'inscrire"}</Text>
                </Text>
              </TouchableOpacity>
            </>
          )}

          {/* === MOT DE PASSE OUBLIÉ === */}
          {mode === 'forgot' && (
            <>
              <Text style={{fontSize:22, fontWeight:'900', color: dark ? colors.text : '#111', marginBottom:8}}>{t('forgotTitle')}</Text>
              <Text style={{fontSize:15, color: dark ? colors.textMuted : '#6B7280', marginBottom:20, lineHeight:21}}>
                {forgotStep === 1 ? t('forgotIntro') : forgotInfo}
              </Text>
              {errorBox}
              {forgotStep === 1 ? (
                <>
                  <Text style={s.label}>{t('emailLabel')}</Text>
                  <View style={s.champ}>
                    <Ionicons name="mail-outline" size={20} color="#9CA3AF" />
                    <TextInput style={s.champInput} value={forgotEmail} onChangeText={setForgotEmail} placeholder={t('loginEmail') || 'email@exemple.com'} placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="email-address" autoCapitalize="none" autoComplete="off" textContentType="oneTimeCode" inputAccessoryViewID="noSuggest" />
                  </View>
                  <Pressable style={s.btn} onPress={envoyerCodeOublie} disabled={loading}>
                    {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{t('forgotSendCode')}</Text>}
                  </Pressable>
                </>
              ) : (
                <>
                  <Text style={s.label}>{t('forgotCodeLabel')}</Text>
                  <View style={s.champ}>
                    <Ionicons name="keypad-outline" size={20} color="#9CA3AF" />
                    <TextInput style={s.champInput} value={forgotCode} onChangeText={(v) => setForgotCode(v.replace(/\D/g, '').slice(0, 6))} placeholder="123456" placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="number-pad" maxLength={6} autoComplete="one-time-code" textContentType="oneTimeCode" inputAccessoryViewID="noSuggest" />
                  </View>
                  <Text style={s.label}>{t('newPassword')}</Text>
                  <View style={s.champ}>
                    <Ionicons name="lock-closed-outline" size={20} color="#9CA3AF" />
                    <TextInput style={s.champInput} value={forgotPwd} onChangeText={setForgotPwd} placeholder="••••••••" placeholderTextColor={dark ? colors.textFaint : '#aaa'} secureTextEntry={!showPwd} autoComplete="off" textContentType="oneTimeCode" inputAccessoryViewID="noSuggest" />
                    <Pressable onPress={() => setShowPwd(v => !v)} hitSlop={10} style={{padding:4}}>
                      <Ionicons name={showPwd ? 'eye-off-outline' : 'eye-outline'} size={22} color="#9CA3AF" />
                    </Pressable>
                  </View>
                  <Text style={s.label}>{t('confirmPassword')}</Text>
                  <View style={s.champ}>
                    <Ionicons name="lock-closed-outline" size={20} color="#9CA3AF" />
                    <TextInput style={s.champInput} value={forgotConfirm} onChangeText={setForgotConfirm} placeholder="••••••••" placeholderTextColor={dark ? colors.textFaint : '#aaa'} secureTextEntry={!showConfirmPwd} autoComplete="off" textContentType="oneTimeCode" inputAccessoryViewID="noSuggest" />
                    <Pressable onPress={() => setShowConfirmPwd(v => !v)} hitSlop={10} style={{padding:4}}>
                      <Ionicons name={showConfirmPwd ? 'eye-off-outline' : 'eye-outline'} size={22} color="#9CA3AF" />
                    </Pressable>
                  </View>
                  <Pressable style={s.btn} onPress={enregistrerMotDePasseOublie} disabled={loading}>
                    {loading ? <ActivityIndicator color="#fff" /> : <Text style={s.btnTxt}>{t('forgotSubmit')}</Text>}
                  </Pressable>
                  <TouchableOpacity onPress={envoyerCodeOublie} disabled={loading} style={{alignItems:'center', paddingVertical:20}}>
                    <Text style={{color:BRAND, fontSize:15, fontWeight:'700'}}>{t('forgotResendCode')}</Text>
                  </TouchableOpacity>
                </>
              )}
            </>
          )}

          {/* === CHOOSE TYPE === */}
          {/* Une question, deux grandes cartes (même esprit que l'écran
              « Comment livrez-vous ? », 14/12/2026). La ligne grise dit ce que
              chaque statut implique : SIRET et RC Pro, ou plafond de revenus. */}
          {mode === 'choose' && (
            <>
              <Text style={s.question}>{t('cotransportHowDeliver')}</Text>
              {[
                { pro: true, icon: 'storefront-outline', label: t('proPro') || 'Livreur Pro', ligne: t('choixProPoint1') },
                { pro: false, icon: 'car-outline', label: t('driverParticulier') || 'Livreur Particulier', ligne: t('choixPartPoint2') },
              ].map((opt) => (
                <Pressable
                  key={opt.label}
                  onPress={() => { setIsPro(opt.pro); setMode('signup'); setStep(1); setError(''); }}
                  style={({ pressed }) => [s.carteChoix, pressed && { opacity: 0.7 }]}
                  accessibilityRole="button"
                  accessibilityLabel={`${opt.label}. ${opt.ligne}`}
                >
                  <View style={s.carteIcone}>
                    <Ionicons name={opt.icon} size={28} color={BRAND} />
                  </View>
                  <View style={s.carteTextes}>
                    <Text style={s.carteTitre}>{opt.label}</Text>
                    <Text style={s.carteLigne}>{opt.ligne}</Text>
                  </View>
                  <Ionicons name={dirIcon('chevron-forward')} size={20} color={colors.chevron} />
                </Pressable>
              ))}
            </>
          )}

          {/* === SIGNUP STEP 1: Email + Password === */}
          {mode === 'signup' && step === 1 && (
            <>
              <Text style={s.label}>{t('emailLabel')}</Text>
              <View style={s.champ}>
                <Ionicons name="mail-outline" size={20} color="#9CA3AF" />
                <TextInput style={s.champInput} value={email} onChangeText={setEmail} placeholder={t('emailPlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="email-address" autoCapitalize="none" autoComplete="off" textContentType="oneTimeCode" inputAccessoryViewID="noSuggest" />
              </View>
              <Text style={s.label}>{t('password') || 'Mot de passe'}</Text>
              <View style={s.champ}>
                <Ionicons name="lock-closed-outline" size={20} color="#9CA3AF" />
                <TextInput style={s.champInput} value={password} onChangeText={setPassword} placeholder="••••••••" placeholderTextColor={dark ? colors.textFaint : '#aaa'} secureTextEntry={!showPwd} autoComplete="off" textContentType="oneTimeCode" inputAccessoryViewID="noSuggest" />
                <Pressable onPress={() => setShowPwd(v => !v)} hitSlop={10} style={{padding:4}}>
                  <Ionicons name={showPwd ? 'eye-off-outline' : 'eye-outline'} size={22} color="#9CA3AF" />
                </Pressable>
              </View>
              <Text style={s.label}>{t('confirmPassword') || 'Confirmer le mot de passe'}</Text>
              <View style={s.champ}>
                <Ionicons name="lock-closed-outline" size={20} color="#9CA3AF" />
                <TextInput style={s.champInput} value={confirmPwd} onChangeText={setConfirmPwd} placeholder="••••••••" placeholderTextColor={dark ? colors.textFaint : '#aaa'} secureTextEntry={!showConfirmPwd} autoComplete="off" textContentType="oneTimeCode" inputAccessoryViewID="noSuggest" />
                <Pressable onPress={() => setShowConfirmPwd(v => !v)} hitSlop={10} style={{padding:4}}>
                  <Ionicons name={showConfirmPwd ? 'eye-off-outline' : 'eye-outline'} size={22} color="#9CA3AF" />
                </Pressable>
              </View>
              <Pressable style={s.btn} onPress={handleSignup}>
                <Text style={s.btnTxt}>{t('next') || 'Suivant'}</Text>
              </Pressable>
              <Text style={p.hintSous}>
                {t('privacyConsentBefore')}
                <Text style={p.lien} onPress={() => Linking.openURL(CONFIDENTIALITE_LIVREUR).catch(() => {})}>{t('privacyPolicyLink')}</Text>
                {t('privacyConsentAfter')}
              </Text>
            </>
          )}

          {/* === PAGE 2 : tout le reste, sur une page (26/10/2026) === */}
          {mode === 'signup' && step === 2 && (
            <>
              {isPro && (
                <>
                  {section('briefcase-outline', t('sectionStatus'), true)}
                  <View style={{marginTop:2}}>
                    {[
                      { id: 'auto_entrepreneur', label: t('statusAutoEntrepreneur') },
                      { id: 'societe_unique', label: t('statusSoleCompany') },
                      { id: 'societe', label: t('statusCompany') },
                    ].map((o) => {
                      const actif = proStatus === o.id;
                      return (
                        <TouchableOpacity key={o.id} onPress={() => setProStatus(o.id)} style={[p.doc, actif && p.chipActif]}>
                          <Ionicons name={actif ? 'radio-button-on' : 'radio-button-off'} size={18} color={actif ? BRAND : '#9CA3AF'} style={{marginRight:10}} />
                          <Text style={[p.chipTxt, {flex:1}, actif && {color:BRAND}]}>{o.label}</Text>
                        </TouchableOpacity>
                      );
                    })}
                  </View>
                  <Text style={p.label}>{t(paysSiret ? 'siretLabel' : 'numeroEntrepriseLabel')}</Text>
                  {paysSiret ? (
                    <TextInput style={p.input} value={siret} onChangeText={(v) => setSiret(v.replace(/[^\d ]/g, ''))} placeholder="123 456 789 00012" placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="number-pad" maxLength={17} />
                  ) : (
                    <TextInput style={p.input} value={siret} onChangeText={(v) => setSiret(v.replace(/[^A-Za-z0-9 .\-/]/g, ''))} autoCapitalize="characters" autoCorrect={false} placeholderTextColor={dark ? colors.textFaint : '#aaa'} maxLength={30} />
                  )}
                  {siretEtat === 'recherche' && (
                    <View style={p.siretLigne}><ActivityIndicator size="small" color={BRAND} /><Text style={[p.hintSous, {marginTop:0, marginLeft:6, flex:1}]}>{t('siretSearching')}</Text></View>
                  )}
                  {siretEtat === 'ok' && (
                    <View style={p.siretLigne}><Ionicons name="checkmark-circle" size={16} color={BRAND} /><Text style={[p.hintSous, {marginTop:0, marginLeft:6, color:BRAND, flex:1}]}>{siretNom ? `${t('siretFound')} : ${siretNom}` : t('siretFound')}</Text></View>
                  )}
                  {(siretEtat === 'introuvable' || siretEtat === 'ferme') && (
                    <View style={p.siretLigne}><Ionicons name="alert-circle" size={16} color="#EF4444" /><Text style={[p.hintSous, {marginTop:0, marginLeft:6, color:'#EF4444', flex:1}]}>{t(siretEtat === 'ferme' ? 'siretClosed' : 'siretNotFound')}</Text></View>
                  )}
                  <Text style={p.label}>{t(legalStatus === 'auto_entrepreneur' ? 'companyNameAe' : 'companyNameSociete')}</Text>
                  <TextInput style={p.input} value={companyName} onChangeText={setCompanyName} placeholder={t('shopPlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} />
                </>
              )}

              {section('person-outline', t('sectionIdentity'), !isPro)}
              <View style={p.row}>
                <View style={{flex:1, marginRight:10}}>
                  <Text style={p.label}>{t('driverFirstName') || 'Prénom'}</Text>
                  <TextInput style={p.input} value={prenom} onChangeText={setPrenom} placeholder={t('firstNamePlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} autoCapitalize="words" />
                </View>
                <View style={{flex:1}}>
                  <Text style={p.label}>{t('driverLastName') || 'Nom'}</Text>
                  <TextInput style={p.input} value={nom} onChangeText={setNom} placeholder={t('lastNamePlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} autoCapitalize="words" />
                </View>
              </View>
              <Text style={p.label}>{t('birthDate')}</Text>
              <TextInput style={p.input} value={dob} onChangeText={(v) => setDob(formaterDate(v))} placeholder={t('birthDatePlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="number-pad" maxLength={10} />
              <Text style={p.label}>{t('phoneLabel') || 'Numéro de téléphone'}</Text>
              <View style={p.row}>
                <TouchableOpacity onPress={() => setPhonePickerVisible(true)} style={[p.input, p.select, {marginRight:8, paddingRight:8}]}>
                  <Text style={{fontSize:16, marginRight:6}}>{selectedPhoneCountry.flag}</Text>
                  <Text style={p.selectTxt}>{selectedPhoneCountry.phoneCode}</Text>
                  <Ionicons name="chevron-down" size={14} color="#9CA3AF" style={{marginLeft:4}} />
                </TouchableOpacity>
                <TextInput style={[p.input, {flex:1}]} value={formatPhone(phone, phoneFmt)} onChangeText={(txt) => setPhone(txt.replace(/\D/g, '').slice(0, phoneFmt.len))} placeholder={phonePlaceholder(phoneFmt)} placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="phone-pad" maxLength={phoneFmt.len + phoneFmt.groups.length} />
              </View>

              {section('home-outline', t('sectionAddress'))}
              <Text style={p.label}>{t('countryLabel') || 'Pays de résidence'}</Text>
              <TouchableOpacity onPress={() => setCountryPickerVisible(true)} style={[p.input, p.select]}>
                <Text style={{fontSize:18, marginRight:10}}>{selectedCountry.flag}</Text>
                <Text style={[p.selectTxt, {flex:1}]}>{countryName(selectedCountry.code, lang, selectedCountry.name)}</Text>
                <Ionicons name="chevron-down" size={18} color="#9CA3AF" />
              </TouchableOpacity>
              {!particulierPaysOk && (
                <View style={p.carteAssocie}>
                  <Text style={p.checkTxt}>{t('particulierCountryClosed')}</Text>
                  <TouchableOpacity onPress={passerAutoEntrepreneur} style={{marginTop:8}}>
                    <Text style={p.lien}>{t('switchToAutoEntrepreneur')}</Text>
                  </TouchableOpacity>
                </View>
              )}
              <Text style={p.label}>{t('streetAddress') || t('driverAddressLabel') || 'Adresse'}</Text>
              <TextInput
                style={p.input}
                value={address}
                onChangeText={(txt) => { setAddress(txt); fetchAddressSuggestions(txt, selectedCountry.code); }}
                placeholder={t('addressPlaceholder')}
                placeholderTextColor={dark ? colors.textFaint : '#aaa'}
              />
              {addrSearching && <ActivityIndicator size="small" color={BRAND} style={{marginTop:6}} />}
              {addrSuggestions.length > 0 && (
                <View style={p.suggestions}>
                  {addrSuggestions.map((sugg) => (
                    <TouchableOpacity
                      key={sugg.label}
                      onPress={() => {
                        setAddress(sugg.rue || sugg.label);
                        if (sugg.cp) setPostalCode(sugg.cp);
                        if (sugg.ville) setCity(sugg.ville);
                        setAddrSuggestions([]);
                      }}
                      style={{paddingVertical:10, paddingHorizontal:12, borderBottomWidth:1, borderBottomColor: dark ? colors.border : '#F3F4F6'}}
                    >
                      <Text style={{fontSize:13, color: dark ? colors.text : '#111'}}>{sugg.label}</Text>
                    </TouchableOpacity>
                  ))}
                </View>
              )}
              <View style={p.row}>
                <View style={{flex:1, marginRight:10}}>
                  <Text style={p.label}>{t('postalCode')}</Text>
                  <TextInput style={p.input} value={postalCode} onChangeText={setPostalCode} placeholder="75002" placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="number-pad" maxLength={10} />
                </View>
                <View style={{flex:2}}>
                  <Text style={p.label}>{t('city')}</Text>
                  <TextInput style={p.input} value={city} onChangeText={setCity} placeholder="Paris" placeholderTextColor={dark ? colors.textFaint : '#aaa'} autoCapitalize="words" />
                </View>
              </View>

              {societeStripe && (
                <>
                  {section('people-outline', t('sectionOwners'))}
                  <Text style={p.hint}>{t('ownersHint')}</Text>
                  <Text style={p.label}>{t('jobTitleLabel')}</Text>
                  <TextInput style={p.input} value={fonction} onChangeText={setFonction} placeholder={t('jobTitlePlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} autoCapitalize="words" />
                  {!associeUnique && (<>
                  <Text style={p.label}>{t('ownersQuestion')}</Text>
                  {[
                    { id: 'moiSeul', label: t('ownersMeOnly') },
                    { id: 'moiEtAutres', label: t('ownersMeAndOthers') },
                    { id: 'autres', label: t('ownersOthers') },
                    { id: 'aucun', label: t('ownersNone') },
                  ].map((o) => {
                    const actif = proprietaires === o.id;
                    return (
                      <TouchableOpacity key={o.id} onPress={() => choisirProprietaires(o.id)} style={[p.doc, actif && p.chipActif]}>
                        <Ionicons name={actif ? 'radio-button-on' : 'radio-button-off'} size={18} color={actif ? BRAND : '#9CA3AF'} style={{marginRight:10}} />
                        <Text style={[p.chipTxt, {flex:1}, actif && {color:BRAND}]}>{o.label}</Text>
                      </TouchableOpacity>
                    );
                  })}
                  </>)}
                  {associesVisibles && associes.map((a, i) => (
                    <View key={i} style={p.carteAssocie}>
                      <View style={p.siretLigne}>
                        <Text style={[p.label, {marginTop:0, flex:1}]}>{t('ownerCardTitle')} {i + 1}</Text>
                        {associes.length > 1 && (
                          <TouchableOpacity onPress={() => setAssocies((l) => l.filter((_, j) => j !== i))} style={{padding:4}}>
                            <Ionicons name="close-circle" size={20} color="#EF4444" />
                          </TouchableOpacity>
                        )}
                      </View>
                      <View style={p.row}>
                        <View style={{flex:1, marginRight:10}}>
                          <Text style={p.label}>{t('driverFirstName') || 'Prénom'}</Text>
                          <TextInput style={p.input} value={a.firstName || ''} onChangeText={(v) => majAssocie(i, 'firstName', v)} placeholder={t('firstNamePlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} autoCapitalize="words" />
                        </View>
                        <View style={{flex:1}}>
                          <Text style={p.label}>{t('driverLastName') || 'Nom'}</Text>
                          <TextInput style={p.input} value={a.lastName || ''} onChangeText={(v) => majAssocie(i, 'lastName', v)} placeholder={t('lastNamePlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} autoCapitalize="words" />
                        </View>
                      </View>
                      <Text style={p.label}>{t('birthDate')}</Text>
                      <TextInput style={p.input} value={a.dob || ''} onChangeText={(v) => majAssocie(i, 'dob', formaterDate(v))} placeholder={t('birthDatePlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="number-pad" maxLength={10} />
                      <Text style={p.label}>{t('emailLabel') || 'Email'}</Text>
                      <TextInput style={p.input} value={a.email || ''} onChangeText={(v) => majAssocie(i, 'email', v)} placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="email-address" autoCapitalize="none" autoCorrect={false} />
                      <Text style={p.label}>{t('streetAddress') || t('driverAddressLabel') || 'Adresse'}</Text>
                      <TextInput style={p.input} value={a.line1 || ''} onChangeText={(v) => majAssocie(i, 'line1', v)} placeholder={t('addressPlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} />
                      <View style={p.row}>
                        <View style={{flex:1, marginRight:10}}>
                          <Text style={p.label}>{t('postalCode')}</Text>
                          <TextInput style={p.input} value={a.postalCode || ''} onChangeText={(v) => majAssocie(i, 'postalCode', v)} placeholder="75002" placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="number-pad" maxLength={10} />
                        </View>
                        <View style={{flex:2}}>
                          <Text style={p.label}>{t('city')}</Text>
                          <TextInput style={p.input} value={a.city || ''} onChangeText={(v) => majAssocie(i, 'city', v)} placeholder="Paris" placeholderTextColor={dark ? colors.textFaint : '#aaa'} autoCapitalize="words" />
                        </View>
                      </View>
                    </View>
                  ))}
                  {associesVisibles && associes.length < maxAssocies && (
                    <TouchableOpacity onPress={() => setAssocies((l) => [...l, {}])} style={[p.doc, {justifyContent:'center'}]}>
                      <Ionicons name="add-circle-outline" size={20} color={BRAND} style={{marginRight:8}} />
                      <Text style={[p.chipTxt, {color:BRAND}]}>{t('addOwner')}</Text>
                    </TouchableOpacity>
                  )}
                </>
              )}

              {demandeFiscal && (
                <>
                  {section('document-text-outline', t('sectionTax'))}
                  <Text style={p.hint}>{t('sectionTaxHint')}</Text>
                  <Text style={p.label}>{t('taxIdLabel')}</Text>
                  <TextInput style={p.input} value={taxId} onChangeText={(v) => { setTaxId(v); if (taxIdErreur) setTaxIdErreur(''); }} onFocus={() => setChampActif('taxId')} onBlur={() => setChampActif(null)} secureTextEntry={!!taxId && champActif !== 'taxId'} placeholder="1234567890123" placeholderTextColor={dark ? colors.textFaint : '#aaa'} autoCapitalize="characters" autoCorrect={false} maxLength={32} />
                  {!!taxIdErreur && <Text style={[p.hintSous, {color:'#EF4444'}]}>{taxIdErreur}</Text>}
                  <Text style={p.hintSous}>{t('taxIdHint')}</Text>
                </>
              )}

              {!isPro && (
                <>
                  {section('git-compare-outline', t('cotransportRoutesTitle'))}
                  <Text style={p.hint}>{t('cotransportRoutesLigne')}</Text>
                  <TrajetsEditeur trajets={trajets} onChange={setTrajets} />
                </>
              )}

              {/* Icône du véhicule choisi, au trait comme les autres sections. */}
              {section(vehicle === 'bicycle' ? 'bicycle-outline' : (SIGNUP_VEHICLES.find((v) => v.id === vehicle)?.icon || 'car-outline'), t('sectionVehicle'))}
              {/* Une carte compacte par véhicule, à l'échelle des champs ; la ligne
                  grise donne les tailles d'envoi reçues. */}
              {SIGNUP_VEHICLES.map((v) => {
                const active = vehicle === v.id;
                const interdit = !isPro && v.id !== 'car';
                return (
                  <TouchableOpacity
                    key={v.id}
                    onPress={() => setVehicle(v.id)}
                    disabled={interdit}
                    style={[p.carte, active && p.carteActive, interdit && p.carteInactive]}
                    accessibilityRole="radio"
                    accessibilityState={{ checked: active, disabled: interdit }}
                    accessibilityLabel={`${t(v.labelKey) || v.id}. ${t(`vehicleSizes_${v.id}`)}`}
                  >
                    <View style={p.carteIcone}>
                      <Ionicons name={v.icon} size={20} color={BRAND} />
                    </View>
                    <View style={p.carteTextes}>
                      <Text style={p.carteTitre}>{t(v.labelKey) || v.id}</Text>
                      <Text style={p.carteLigne}>{t(`vehicleSizes_${v.id}`)}</Text>
                    </View>
                    <Ionicons name={interdit ? 'lock-closed-outline' : (active ? 'checkmark-circle' : 'ellipse-outline')} size={interdit ? 18 : 22} color={active ? BRAND : colors.chevron} />
                  </TouchableOpacity>
                );
              })}
              {!isPro && <Text style={p.hint}>{t('particulierCarOnly')}</Text>}

              {section('card-outline', t('sectionPayouts'))}
              <Text style={p.hint}>{t('payoutSetupIntro')}</Text>
              <Text style={p.label}>{t('ibanLabel')}</Text>
              <TextInput style={p.input} value={iban} onChangeText={setIban} onFocus={() => setChampActif('iban')} onBlur={() => setChampActif(null)} secureTextEntry={!!iban && champActif !== 'iban'} placeholder="FR76 XXXX XXXX XXXX XXXX XXXX XXX" placeholderTextColor={dark ? colors.textFaint : '#aaa'} autoCapitalize="characters" autoCorrect={false} maxLength={42} />
              {legalStatus === 'societe' && !stripeActif && <Text style={p.hintSous}>{t('signupPayoutCompanyLater')}</Text>}

              {section('folder-open-outline', t('sectionDocuments'))}
              <Text style={p.hint}>{t('docsWhyIntro')}</Text>
              {/* Une carte compacte par pièce : titre, une ligne grise (à quoi elle
                  sert), + pour ajouter. Une fois déposée : vignette (ou icône +
                  extension), titre, « Ajouté », et un lien « Modifier » qui ouvre
                  la feuille du bas (voir, remplacer, supprimer). */}
              {docFields.map((doc) => {
                const ajoute = !!doc.value?.uri;
                if (!ajoute) {
                  return (
                    <TouchableOpacity
                      key={doc.slot}
                      onPress={() => setFeuilleDoc({ slot: doc.slot, vue: 'source' })}
                      style={p.carte}
                      accessibilityRole="button"
                      accessibilityLabel={`${doc.label}. ${t('docTapUpload')}`}
                    >
                      <View style={p.carteIcone}>
                        <Ionicons name={doc.icon} size={20} color={BRAND} />
                      </View>
                      <View style={p.carteTextes}>
                        <Text style={p.carteTitre}>{doc.label}</Text>
                        <Text style={p.carteLigne}>{doc.aide || t('docTapUpload')}</Text>
                      </View>
                      <Ionicons name="add-circle-outline" size={22} color={BRAND} />
                    </TouchableOpacity>
                  );
                }
                const estImage = (doc.value.type || '').startsWith('image/');
                const nomFichier = doc.value.name || nomDepuisUri(doc.value.uri);
                const extension = (nomFichier.includes('.') ? nomFichier.split('.').pop() : (doc.value.type || '').split('/').pop() || '').toUpperCase().slice(0, 4);
                return (
                  <View key={doc.slot} style={p.docDepose}>
                    {estImage ? (
                      <TouchableOpacity onPress={() => setApercuDoc(doc.value.uri)} accessibilityRole="imagebutton" accessibilityLabel={`${t('docView')} : ${doc.label}`}>
                        <Image source={{ uri: doc.value.uri }} style={p.docVignette} />
                      </TouchableOpacity>
                    ) : (
                      <View style={[p.docVignette, p.docVignetteFichier]}>
                        <Ionicons name="document-text-outline" size={20} color={p.docTitre.color} />
                        {!!extension && <Text style={p.docExtension}>{extension}</Text>}
                      </View>
                    )}
                    <View style={p.carteTextes}>
                      <Text style={p.docTitre} numberOfLines={1} ellipsizeMode="tail">{doc.label}</Text>
                      <View style={p.docEtat}>
                        <Ionicons name="checkmark" size={14} color={p.docEtatTxt.color} />
                        <Text style={p.docEtatTxt} numberOfLines={1} ellipsizeMode="middle">
                          {t('docAdded')}{!estImage && nomFichier ? ` · ${nomFichier}` : ''}
                        </Text>
                      </View>
                    </View>
                    <TouchableOpacity onPress={() => setFeuilleDoc({ slot: doc.slot, vue: 'menu' })} style={p.docModifier} accessibilityRole="button" accessibilityLabel={`${t('docEdit')} : ${doc.label}`}>
                      <Text style={p.docModifierTxt}>{t('docEdit')}</Text>
                    </TouchableOpacity>
                  </View>
                );
              })}

              {/* Fin de validité de l'assurance et du permis (facultative). */}
              {docFields.filter((doc) => doc.fin).map((doc) => (
                <View key={`fin-${doc.slot}`}>
                  <Text style={p.label}>{t('docFinValidite', { doc: doc.label })}</Text>
                  <TextInput style={p.input} value={doc.fin.valeur} onChangeText={(v) => doc.fin.setter(formaterDate(v))} placeholder={t('birthDatePlaceholder')} placeholderTextColor={dark ? colors.textFaint : '#aaa'} keyboardType="number-pad" maxLength={10} />
                </View>
              ))}

              {stripeActif && (
                <Pressable style={p.checkRow} onPress={() => setStripeAccepte((v) => !v)}>
                  <Ionicons name={stripeAccepte ? 'checkbox' : 'square-outline'} size={22} color={stripeAccepte ? BRAND : '#9CA3AF'} style={{marginRight:10}} />
                  <Text style={p.checkTxt}>
                    {t('stripeTermsAccept')}{' '}
                    <Text style={p.lien} onPress={() => Linking.openURL(contratStripe(lang)).catch(() => {})}>{t('stripeTermsLink')}</Text>
                  </Text>
                </Pressable>
              )}
              <CaseCgu cochee={cguParticulier} onToggle={() => setCguParticulier((v) => !v)} url={urlCgu(null, lang)} />
              <Pressable style={[p.btn, (loading || !cguParticulier) && {opacity:0.6}]} onPress={handleSignup} disabled={loading || !cguParticulier}>
                {loading ? <ActivityIndicator color="#fff" /> : <Text style={p.btnTxt}>{t('submitApplication') || 'Envoyer la demande'}</Text>}
              </Pressable>
            </>
          )}
        </ScrollView>

        {/* Already have account — fixed above language on choose page */}
        {mode === 'choose' && (
          <TouchableOpacity onPress={() => { setMode('login'); setError(''); }} style={{alignItems:'center', paddingVertical:12}}>
            <Text style={{color: dark ? colors.textMuted : '#6B7280', fontSize:15}}>
              {t('hasAccount') || 'Déjà un compte Pearl Delivery ?'} <Text style={{color:BRAND, fontWeight:'800'}}>{t('loginButton') || 'Se connecter'}</Text>
            </Text>
          </TouchableOpacity>
        )}

        {/* Language button — fixed bottom */}
        <TouchableOpacity onPress={() => setLangPickerVisible(true)} style={{
          flexDirection:'row', alignItems:'center', justifyContent:'center', alignSelf:'center',
          marginTop:12, marginBottom:12 + (Platform.OS === 'android' ? insets.bottom : 0), paddingVertical:9, paddingHorizontal:16,
          borderRadius:999, borderWidth:1, borderColor: dark ? colors.borderStrong : '#E5E7EB', backgroundColor: dark ? colors.card : '#fff'
        }}>
          <Ionicons name="globe-outline" size={17} color="#6B7280" style={{marginRight:8}} />
          <Text style={{fontSize:14, fontWeight:'600', color: dark ? colors.textSoft : '#374151'}}>
            {LANGUAGES.find(l => l.code === lang)?.flag || '🌐'} {LANGUAGES.find(l => l.code === lang)?.native || 'Language'}
          </Text>
          <Ionicons name="chevron-down" size={15} color="#9CA3AF" style={{marginLeft:6}} />
        </TouchableOpacity>

        {/* iOS hide suggestions */}
        {Platform.OS === 'ios' && <InputAccessoryView nativeID="noSuggest"><View /></InputAccessoryView>}

        {/* Feuille du bas d'une pièce : d'où l'ajouter (appareil photo,
            photothèque, fichier ; pas de fichier pour la photo de profil), ou,
            pièce déposée, voir / remplacer / supprimer. Chaque action ferme
            d'abord la feuille : sélecteur, alerte et aperçu s'ouvrent une fois
            la feuille partie (iOS refuse deux présentations à la fois). */}
        {(() => {
          const doc = feuilleDoc && docFields.find((f) => f.slot === feuilleDoc.slot);
          const vue = feuilleDoc?.vue;
          const fermer = () => setFeuilleDoc(null);
          // iOS ignore un sélecteur présenté pendant que la feuille se retire :
          // l'action part à onDismiss, filet à 800 ms (300 ms sur Android).
          const lancerAction = () => { const a = actionApresFeuille.current; actionApresFeuille.current = null; if (a) a(); };
          const fermerPuis = (action) => { actionApresFeuille.current = action; fermer(); setTimeout(lancerAction, Platform.OS === 'ios' ? 800 : 300); };
          const estImage = !!doc?.value?.uri && (doc.value.type || '').startsWith('image/');
          const ligne = (cle, icone, texte, onPress, rouge) => (
            <TouchableOpacity key={cle} style={p.feuilleLigne} onPress={onPress} accessibilityRole="button">
              <Ionicons name={icone} size={20} color={rouge ? p.feuilleTxtRouge.color : p.feuilleTxt.color} />
              <Text style={[p.feuilleTxt, rouge && p.feuilleTxtRouge]}>{texte}</Text>
            </TouchableOpacity>
          );
          const lignes = !doc ? [] : vue === 'source' ? [
            PHOTOS_DISPO && ligne('camera', 'camera-outline', t('docSourceCamera'), () => fermerPuis(() => pickDocument(doc.setter, doc.pdf, 'camera'))),
            PHOTOS_DISPO && ligne('library', 'images-outline', t('docSourceLibrary'), () => fermerPuis(() => pickDocument(doc.setter, doc.pdf, 'library'))),
            FICHIERS_DISPO && doc.slot !== 'profile_photo' && ligne('file', 'document-outline', t('docSourceFile'), () => fermerPuis(() => pickDocument(doc.setter, doc.pdf, 'file'))),
          ] : [
            estImage && ligne('view', 'eye-outline', t('docView'), () => fermerPuis(() => setApercuDoc(doc.value.uri))),
            ligne('replace', 'swap-horizontal-outline', t('docReplace'), () => setFeuilleDoc({ slot: doc.slot, vue: 'source' })),
            ligne('delete', 'trash-outline', t('docDelete'), () => fermerPuis(() => Alert.alert(t('docDeleteConfirm'), undefined, [
              { text: t('cancel'), style: 'cancel' },
              { text: t('docDelete'), style: 'destructive', onPress: () => doc.setter(null) },
            ])), true),
          ];
          return (
            <Modal visible={!!doc} animationType="fade" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={fermer} onDismiss={lancerAction}>
              <Pressable style={p.feuilleFond} onPress={fermer} accessibilityRole="button" accessibilityLabel={t('cancel')} />
              {!!doc && (
                <View style={[p.feuille, { paddingBottom: Math.max(insets.bottom, 12) }]}>
                  <View style={p.feuillePoignee} />
                  <Text style={p.feuilleTitre} numberOfLines={1}>{doc.label}</Text>
                  {lignes}
                  <TouchableOpacity style={p.feuilleAnnuler} onPress={fermer} accessibilityRole="button">
                    <Text style={p.feuilleAnnulerTxt}>{t('cancel')}</Text>
                  </TouchableOpacity>
                </View>
              )}
            </Modal>
          );
        })()}

        {/* Aperçu en grand d'une pièce déposée : un toucher n'importe où ferme. */}
        <Modal visible={!!apercuDoc} animationType="fade" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => setApercuDoc(null)}>
          <Pressable style={p.apercuFond} onPress={() => setApercuDoc(null)} accessibilityRole="button" accessibilityLabel={t('close')}>
            {!!apercuDoc && <Image source={{ uri: apercuDoc }} style={p.apercuImage} resizeMode="contain" />}
            <TouchableOpacity onPress={() => setApercuDoc(null)} style={[p.apercuFermer, { top: insets.top + 8 }]} accessibilityRole="button" accessibilityLabel={t('close')}>
              <Ionicons name="close" size={26} color="#fff" />
            </TouchableOpacity>
          </Pressable>
        </Modal>

        {/* Country Picker */}
        <Modal visible={countryPickerVisible} animationType="none" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => setCountryPickerVisible(false)}>
          <View style={voile}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setCountryPickerVisible(false)} />
            <View style={[{backgroundColor: dark ? colors.card : '#fff', borderTopLeftRadius:24, borderTopRightRadius:24, maxHeight:'70%', paddingBottom:basFeuille}, largeurFeuille]}>
              <View style={{flexDirection:'row', justifyContent:'space-between', alignItems:'center', padding:20, borderBottomWidth:1, borderBottomColor: dark ? colors.border : '#F3F4F6'}}>
                <Text style={{flexShrink:1, marginRight:12, fontSize:18, fontWeight:'800', color: dark ? colors.text : '#111'}}>{t('countryLabel') || 'Pays de résidence'}</Text>
                <TouchableOpacity onPress={() => setCountryPickerVisible(false)}><Ionicons name="close" size={24} color={dark ? colors.textMuted : '#666'} /></TouchableOpacity>
              </View>
              <FlatList data={COUNTRIES} keyExtractor={c => c.code} contentContainerStyle={{paddingHorizontal:16}} renderItem={({item: c}) => (
                <TouchableOpacity onPress={() => { setCountry(c.code); setPhoneCountry(c.code); setPhone(p => p.replace(/\D/g, '').slice(0, phoneFmtFor(c.code).len)); setCountryPickerVisible(false); }} style={{flexDirection:'row', alignItems:'center', paddingVertical:14, paddingHorizontal:12, borderBottomWidth:1, borderBottomColor: dark ? colors.border : '#F3F4F6', backgroundColor: country === c.code ? (dark ? colors.cardAlt : '#FFF7F2') : (dark ? colors.card : '#fff')}}>
                  <Text style={{fontSize:24, marginRight:14}}>{c.flag}</Text>
                  <Text style={{flex:1, fontSize:16, fontWeight: country === c.code ? '700' : '500', color: country === c.code ? BRAND : (dark ? colors.text : '#111')}}>{countryName(c.code, lang, c.name)}</Text>
                  {country === c.code && <Ionicons name="checkmark-circle" size={20} color={BRAND} />}
                </TouchableOpacity>
              )} />
            </View>
          </View>
        </Modal>

        {/* Phone Code Picker */}
        <Modal visible={phonePickerVisible} animationType="none" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => setPhonePickerVisible(false)}>
          <View style={voile}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setPhonePickerVisible(false)} />
            <View style={[{backgroundColor: dark ? colors.card : '#fff', borderTopLeftRadius:24, borderTopRightRadius:24, maxHeight:'70%', paddingBottom:basFeuille}, largeurFeuille]}>
              <View style={{flexDirection:'row', justifyContent:'space-between', alignItems:'center', padding:20, borderBottomWidth:1, borderBottomColor: dark ? colors.border : '#F3F4F6'}}>
                <Text style={{flexShrink:1, marginRight:12, fontSize:18, fontWeight:'800', color: dark ? colors.text : '#111'}}>{t('phoneCodeLabel') || 'Indicatif téléphonique'}</Text>
                <TouchableOpacity onPress={() => setPhonePickerVisible(false)}><Ionicons name="close" size={24} color={dark ? colors.textMuted : '#666'} /></TouchableOpacity>
              </View>
              <FlatList data={COUNTRIES} keyExtractor={c => c.code + '_p'} contentContainerStyle={{paddingHorizontal:16}} renderItem={({item: c}) => (
                <TouchableOpacity onPress={() => { setPhoneCountry(c.code); setPhone(p => p.replace(/\D/g, '').slice(0, phoneFmtFor(c.code).len)); setPhonePickerVisible(false); }} style={{flexDirection:'row', alignItems:'center', paddingVertical:14, paddingHorizontal:12, borderBottomWidth:1, borderBottomColor: dark ? colors.border : '#F3F4F6', backgroundColor: phoneCountry === c.code ? (dark ? colors.cardAlt : '#FFF7F2') : (dark ? colors.card : '#fff')}}>
                  <Text style={{fontSize:24, marginRight:14}}>{c.flag}</Text>
                  <Text style={{flex:1, fontSize:16, fontWeight: phoneCountry === c.code ? '700' : '500', color: phoneCountry === c.code ? BRAND : (dark ? colors.text : '#111')}}>{countryName(c.code, lang, c.name)}</Text>
                  <Text style={{fontSize:14, fontWeight:'700', color: dark ? colors.textSoft : '#374151', marginLeft:8, flexShrink:0}}>{c.phoneCode}</Text>
                  {phoneCountry === c.code && <Ionicons name="checkmark-circle" size={20} color={BRAND} style={{marginLeft:8}} />}
                </TouchableOpacity>
              )} />
            </View>
          </View>
        </Modal>

        {/* Language Picker */}
        <Modal visible={langPickerVisible} animationType="none" transparent statusBarTranslucent navigationBarTranslucent onRequestClose={() => setLangPickerVisible(false)}>
          <View style={voile}>
            <Pressable style={StyleSheet.absoluteFill} onPress={() => setLangPickerVisible(false)} />
            <View style={[{backgroundColor: dark ? colors.card : '#fff', borderTopLeftRadius:24, borderTopRightRadius:24, maxHeight:'60%', paddingBottom:basFeuille}, largeurFeuille]}>
              <View style={{flexDirection:'row', justifyContent:'space-between', alignItems:'center', padding:20, borderBottomWidth:1, borderBottomColor: dark ? colors.border : '#F3F4F6'}}>
                <Text style={{flexShrink:1, marginRight:12, fontSize:18, fontWeight:'800', color: dark ? colors.text : '#111'}}>{t('languageLabel') || 'Langue'}</Text>
                <TouchableOpacity onPress={() => setLangPickerVisible(false)}><Ionicons name="close" size={24} color={dark ? colors.textMuted : '#666'} /></TouchableOpacity>
              </View>
              <FlatList data={LANGUAGES} keyExtractor={l => l.code} contentContainerStyle={{paddingHorizontal:16}} renderItem={({item: l}) => (
                <TouchableOpacity onPress={() => { setLang(l.code); setLangPickerVisible(false); }} style={{flexDirection:'row', alignItems:'center', paddingVertical:14, paddingHorizontal:12, borderBottomWidth:1, borderBottomColor: dark ? colors.border : '#F3F4F6', backgroundColor: lang === l.code ? (dark ? colors.cardAlt : '#FFF7F2') : (dark ? colors.card : '#fff')}}>
                  <Text style={{fontSize:24, marginRight:14}}>{l.flag}</Text>
                  <Text style={{flex:1, fontSize:16, fontWeight: lang === l.code ? '700' : '500', color: lang === l.code ? BRAND : (dark ? colors.text : '#111')}}>{l.native}</Text>
                  {lang === l.code && <Ionicons name="checkmark-circle" size={20} color={BRAND} />}
                </TouchableOpacity>
              )} />
            </View>
          </View>
        </Modal>
      </SafeAreaView>
    </KeyboardAvoidingView>
  );
}

const ombre = Platform.select({
  ios: { shadowColor: '#000', shadowOpacity: 0.08, shadowRadius: 12, shadowOffset: { width: 0, height: 4 } },
  default: { elevation: 3 },
});

// Styles selon le mode : en clair, valeurs d'origine à l'identique.
const makeS = (dark, c) => {
  const k = (clair, sombre) => (dark ? sombre : clair);
  return StyleSheet.create({
  // Logo de l'app (icone orange) en tuile arrondie.
  logoTuile: { width: 88, height: 88, borderRadius: 24, overflow: 'hidden', backgroundColor: '#fff', ...ombre },
  logoTuilePetite: { width: 60, height: 60, borderRadius: 17 },
  logoImg: { width: '100%', height: '100%' },
  label: { fontWeight: '600', fontSize: 13, color: k('#374151', c.textSoft), marginBottom: 7, marginTop: 16 },
  // Case de saisie : fond blanc, bord gris fin, icone a gauche.
  resterLigne: { flexDirection: 'row', alignItems: 'center', marginTop: 14, alignSelf: 'flex-start' },
  resterCase: { width: 22, height: 22, borderRadius: 6, borderWidth: 1.5, borderColor: '#D1D5DB', backgroundColor: '#fff', alignItems: 'center', justifyContent: 'center', marginRight: 10 },
  resterCaseCochee: { backgroundColor: BRAND, borderColor: BRAND },
  resterTxt: { fontSize: 14, color: '#374151', fontWeight: '500' },
  champ: {
    flexDirection: 'row', alignItems: 'center', height: 54, backgroundColor: k('#fff', c.input),
    borderRadius: 14, borderWidth: 1, borderColor: k('#E5E7EB', c.inputBorder), paddingHorizontal: 14,
  },
  champInput: { flex: 1, height: '100%', fontSize: 16, color: k('#111', c.text), marginLeft: 10, paddingVertical: 0 },
  btn: {
    backgroundColor: BRAND, borderRadius: 14, height: 54, justifyContent: 'center',
    alignItems: 'center', marginTop: 28, ...ombre,
  },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 17 },
  // Choix du statut : titre en gros et grandes cartes (style de l'écran Véhicule).
  question: { fontSize: 28, fontWeight: '800', color: c.text, marginBottom: 24 },
  carteChoix: {
    flexDirection: 'row', alignItems: 'center', backgroundColor: c.card, borderRadius: 18,
    borderWidth: 1, borderColor: c.borderStrong, paddingVertical: 18, paddingHorizontal: 16, marginBottom: 14,
  },
  carteIcone: { width: 56, height: 56, borderRadius: 28, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' },
  carteTextes: { flex: 1, marginHorizontal: 14 },
  carteTitre: { fontSize: 18, fontWeight: '700', color: c.text },
  carteLigne: { fontSize: 14, lineHeight: 20, color: c.textMuted, marginTop: 4 },
  attenteIcone: { width: 72, height: 72, borderRadius: 36, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' },
  attenteTitre: { fontSize: 26, fontWeight: '800', color: c.text, textAlign: 'center', marginTop: 18 },
  attenteTexte: { fontSize: 15, color: c.textMuted, lineHeight: 22, marginTop: 10, textAlign: 'center' },
  attenteEtapes: { alignSelf: 'stretch', marginTop: 28, padding: 18, borderRadius: 16, borderWidth: 1, borderColor: c.border, backgroundColor: c.card },
  attenteEtape: { flexDirection: 'row', alignItems: 'center' },
  attenteEtapeTxt: { flex: 1, marginLeft: 12, fontSize: 14, lineHeight: 20, color: c.textMuted },
  attenteBouton: { height: 54, backgroundColor: BRAND, borderRadius: 14, alignItems: 'center', justifyContent: 'center' },
  });
};

// Inscription (26/10/2026) : champs, boutons et sections au style de l'app
// pro, sur fond blanc.
const makeP = (dark, c) => {
  const k = (clair, sombre) => (dark ? sombre : clair);
  return StyleSheet.create({
  section: { flexDirection: 'row', alignItems: 'center', marginTop: 26, paddingTop: 18, borderTopWidth: 1, borderTopColor: k('#F0F0F0', c.border), marginBottom: 2 },
  sectionPremier: { marginTop: 0, paddingTop: 0, borderTopWidth: 0 },
  sectionTxt: { flexShrink: 1, fontSize: 16, fontWeight: '700', color: k('#111', c.text), marginLeft: 8 },
  hint: { fontSize: 12, color: k('#6B7280', c.textMuted), lineHeight: 17, marginTop: 6 },
  siretLigne: { flexDirection: 'row', alignItems: 'center', marginTop: 6 },
  hintSous: { fontSize: 12, color: k('#6B7280', c.textMuted), lineHeight: 17, marginTop: 6 },
  label: { fontSize: 12, fontWeight: '600', color: k('#111', c.text), marginBottom: 5, marginTop: 14 },
  input: { height: 45, backgroundColor: k('#fff', c.input), borderRadius: 10, borderWidth: 1, borderColor: k('rgba(0,0,0,0.15)', c.inputBorder), paddingHorizontal: 10, fontSize: 13, color: k('#111', c.text) },
  row: { flexDirection: 'row', alignItems: 'flex-end' },
  select: { flexDirection: 'row', alignItems: 'center' },
  selectTxt: { fontSize: 13, fontWeight: '600', color: k('#111', c.text) },
  suggestions: { borderWidth: 1, borderColor: k('rgba(0,0,0,0.15)', c.inputBorder), borderRadius: 10, marginTop: 6, overflow: 'hidden' },
  pwdRow: { flexDirection: 'row', alignItems: 'center' },
  eyeBtn: { position: 'absolute', right: 10, padding: 4 },
  chip: { flex: 1, flexDirection: 'row', alignItems: 'center', height: 45, paddingHorizontal: 10, borderRadius: 10, borderWidth: 1, borderColor: k('rgba(0,0,0,0.15)', c.inputBorder), marginRight: 10, backgroundColor: k('#fff', c.card) },
  chipActif: { borderColor: BRAND, backgroundColor: k('#FFF1E8', c.cardAlt) },
  chipTxt: { fontSize: 13, fontWeight: '600', color: k('#374151', c.textSoft), flexShrink: 1 },
  doc: { flexDirection: 'row', alignItems: 'center', minHeight: 56, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 10, borderWidth: 1, borderColor: k('rgba(0,0,0,0.15)', c.inputBorder), marginTop: 10, backgroundColor: k('#fff', c.card) },
  carteAssocie: { borderWidth: 1, borderColor: k('rgba(0,0,0,0.15)', c.inputBorder), borderRadius: 12, padding: 12, marginTop: 12, backgroundColor: k('#FAFAFA', c.card) },
  checkRow: { flexDirection: 'row', alignItems: 'flex-start', marginTop: 22 },
  checkTxt: { flex: 1, fontSize: 13, color: k('#333', c.textSoft), lineHeight: 19 },
  lien: { color: BRAND, fontWeight: '700', textDecorationLine: 'underline' },
  btn: { height: 54, backgroundColor: BRAND, borderRadius: 14, alignItems: 'center', justifyContent: 'center', marginTop: 24 },
  btnTxt: { color: '#fff', fontWeight: '800', fontSize: 17 },
  // Cartes compactes (véhicule, documents) à l'échelle des champs : même
  // fond, bord et rayon que les champs, titre à la taille d'une valeur de
  // champ, ligne grise à la taille des aides.
  carte: {
    flexDirection: 'row', alignItems: 'center', minHeight: 56, backgroundColor: k('#fff', c.input), borderRadius: 10,
    borderWidth: 1, borderColor: k('rgba(0,0,0,0.15)', c.inputBorder), paddingVertical: 8, paddingHorizontal: 10, marginTop: 10,
  },
  carteActive: { borderColor: BRAND, borderWidth: 1.5, paddingVertical: 7.5, paddingHorizontal: 9.5 },
  carteInactive: { opacity: 0.55 },
  carteIcone: { width: 36, height: 36, borderRadius: 18, backgroundColor: c.cardAlt, alignItems: 'center', justifyContent: 'center' },
  carteTextes: { flex: 1, marginHorizontal: 10 },
  carteTitre: { fontSize: 13, fontWeight: '600', color: k('#111', c.text) },
  carteLigne: { fontSize: 12, lineHeight: 16, color: k('#6B7280', c.textMuted), marginTop: 2 },
  // Pièce déposée, sobre : bord fin gris, vignette 48, titre sur une ligne,
  // « Ajouté » en gris, un seul lien « Modifier » (feuille du bas).
  docDepose: {
    flexDirection: 'row', alignItems: 'center', minHeight: 56, backgroundColor: k('#fff', c.input), borderRadius: 12,
    borderWidth: 1, borderColor: k('#DDDDDD', c.inputBorder), paddingVertical: 4, paddingHorizontal: 10, marginTop: 10,
  },
  docVignette: { width: 48, height: 48, borderRadius: 8, backgroundColor: k('#F7F7F7', c.cardAlt) },
  docVignetteFichier: { alignItems: 'center', justifyContent: 'center' },
  docExtension: { fontSize: 9, fontWeight: '700', color: k('#222222', c.text), marginTop: 1 },
  docTitre: { fontSize: 15, fontWeight: '600', color: k('#222222', c.text) },
  docEtat: { flexDirection: 'row', alignItems: 'center', marginTop: 2 },
  docEtatTxt: { flexShrink: 1, fontSize: 13, color: k('#717171', c.textMuted), marginStart: 4 },
  docModifier: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 4 },
  docModifierTxt: { fontSize: 14, fontWeight: '600', color: k('#222222', c.text), textDecorationLine: 'underline' },
  feuilleFond: { ...StyleSheet.absoluteFillObject, backgroundColor: 'rgba(0,0,0,0.45)' },
  feuille: { position: 'absolute', left: 0, right: 0, bottom: 0, backgroundColor: k('#fff', c.card), borderTopLeftRadius: 20, borderTopRightRadius: 20, paddingHorizontal: 20, paddingTop: 8 },
  feuillePoignee: { alignSelf: 'center', width: 36, height: 5, borderRadius: 3, backgroundColor: k('#DDDDDD', c.inputBorder), marginBottom: 12 },
  feuilleTitre: { fontSize: 15, fontWeight: '600', color: k('#222222', c.text), textAlign: 'center', marginBottom: 6 },
  feuilleLigne: { flexDirection: 'row', alignItems: 'center', minHeight: 52, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: k('#EBEBEB', c.border) },
  feuilleTxt: { fontSize: 16, color: k('#222222', c.text), marginStart: 14 },
  feuilleTxtRouge: { color: k('#C13515', '#FF8A80') },
  feuilleAnnuler: { minHeight: 48, borderRadius: 8, borderWidth: 1, borderColor: k('#222222', c.text), alignItems: 'center', justifyContent: 'center', marginTop: 14 },
  feuilleAnnulerTxt: { fontSize: 16, fontWeight: '600', color: k('#222222', c.text) },
  apercuFond: { flex: 1, backgroundColor: '#000', alignItems: 'center', justifyContent: 'center' },
  apercuImage: { width: '100%', height: '80%' },
  apercuFermer: { position: 'absolute', end: 12, width: 44, height: 44, borderRadius: 22, alignItems: 'center', justifyContent: 'center', backgroundColor: 'rgba(255,255,255,0.15)' },
  });
};
