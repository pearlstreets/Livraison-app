import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import test from 'node:test';

// Rejoué avant chaque mise à jour de l'app : voir scripts/controle-clavier.js.
test('aucun écran ne saute à l’ouverture du clavier', () => {
  execFileSync(process.execPath, [fileURLToPath(new URL('../../scripts/controle-clavier.js', import.meta.url))], {
    stdio: 'pipe',
  });
});
