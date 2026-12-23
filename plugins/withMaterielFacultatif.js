// Config plugin Expo : matériel facultatif sur Android (Play Store).
//
// Les permissions CAMERA et ACCESS_FINE_LOCATION, l'orientation portrait et
// l'absence de déclaration pour l'écran tactile font croire au Play Store que
// ce matériel est obligatoire : Chromebooks et appareils sans caméra arrière
// ou sans GPS ne voient pas l'app. Déclaré ici avec required="false".
//
// android/ est GÉNÉRÉ au build : la règle doit vivre ici.

const { withAndroidManifest } = require('@expo/config-plugins');

const MATERIEL = [
  'android.hardware.camera',
  'android.hardware.camera.autofocus',
  'android.hardware.location',
  'android.hardware.location.gps',
  'android.hardware.screen.portrait',
  'android.hardware.touchscreen',
];

// Une entrée déjà présente est corrigée, jamais doublée.
function rendreFacultatif(manifeste) {
  const racine = manifeste.manifest;
  const liste = Array.isArray(racine['uses-feature']) ? racine['uses-feature'] : [];
  MATERIEL.forEach((nom) => {
    const existantes = liste.filter((f) => f?.$?.['android:name'] === nom);
    if (existantes.length) {
      existantes.forEach((f) => { f.$['android:required'] = 'false'; });
    } else {
      liste.push({ $: { 'android:name': nom, 'android:required': 'false' } });
    }
  });
  racine['uses-feature'] = liste;
  return manifeste;
}

module.exports = function withMaterielFacultatif(config) {
  return withAndroidManifest(config, (cfg) => {
    cfg.modResults = rendreFacultatif(cfg.modResults);
    return cfg;
  });
};

module.exports.rendreFacultatif = rendreFacultatif;
module.exports.MATERIEL = MATERIEL;
