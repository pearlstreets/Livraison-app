// Refuse un écran qui écoute lui-même le clavier pour changer de taille : il
// saute au lieu de glisser (user 02/01/2027). Le glissement est fait une fois
// pour toutes par utils/evitementClavier.js, dans un KeyboardAvoidingView
// behavior="padding". Lancé avant chaque commit et par `npm run lint`.
const fs = require('fs');
const path = require('path');

const racine = path.join(__dirname, '..');
const PERMIS = ['utils/evitementClavier.js', 'utils/clavierRemonteCases.js'];
const ECOUTE = /['"`]keyboard(?:Will|Did|\$\{[^}]*\})(?:Show|Hide|ChangeFrame)['"`]|\bLayoutAnimation\.|scheduleLayoutAnimation/;
const fichiers = (d) =>
  fs.readdirSync(path.join(racine, d), { withFileTypes: true }).flatMap((e) => {
    const f = `${d}/${e.name}`;
    if (e.isDirectory()) return fichiers(f);
    return /\.jsx?$/.test(e.name) ? [f] : [];
  });

const fautes = ['components', 'contexts', 'hooks', 'lib', 'navigation', 'screens', 'services', 'utils']
  .filter((d) => fs.existsSync(path.join(racine, d)))
  .flatMap(fichiers)
  .filter((f) => !PERMIS.includes(f))
  .filter((f) => ECOUTE.test(fs.readFileSync(path.join(racine, f), 'utf8').replace(/^\s*(\/\/|\*).*$/gm, '')))
  .map((f) => `${f} : clavier écouté à la main, l'écran sautera à son ouverture (voir utils/evitementClavier.js)`);
if (!/^import '\.\/utils\/evitementClavier';$/m.test(fs.readFileSync(path.join(racine, 'App.js'), 'utf8'))) {
  fautes.push("App.js : import './utils/evitementClavier' retiré, toutes les cases sauteraient");
}
if (fautes.length) {
  console.error(fautes.join('\n'));
  process.exit(1);
}
