// scripts/hash-password.js
// -----------------------------------------------------------------------------
// Utilitaire local (jamais déployé publiquement) pour générer le hash bcrypt
// à placer dans la variable d'environnement ADMIN_PASSWORD_HASH sur Vercel.
//
// Utilisation :
//   npm run hash-password
// Le mot de passe est saisi sans être affiché ni passé en argument.
// -----------------------------------------------------------------------------

const bcrypt = require('bcryptjs');
const { stdin, stdout } = process;

function promptPassword() {
  if (!stdin.isTTY || typeof stdin.setRawMode !== 'function') {
    throw new Error('Lancez cette commande depuis un terminal interactif.');
  }

  return new Promise((resolve, reject) => {
    let password = '';
    const cleanup = () => {
      stdin.removeListener('data', onData);
      stdin.setRawMode(false);
      stdin.pause();
      stdout.write('\n');
    };
    const onData = key => {
      if (key === '\u0003') {
        cleanup();
        reject(new Error('Saisie annulée.'));
      } else if (key === '\r' || key === '\n') {
        cleanup();
        resolve(password);
      } else if (key === '\u0008' || key === '\u007f') {
        password = password.slice(0, -1);
      } else if (key.charCodeAt(0) >= 32) {
        password += key;
      }
    };

    stdout.write('Mot de passe administrateur (12 caractères minimum) : ');
    stdin.setRawMode(true);
    stdin.setEncoding('utf8');
    stdin.resume();
    stdin.on('data', onData);
  });
}

async function main() {
  if (process.argv.length > 2) {
    throw new Error('Ne passez pas le mot de passe en argument; saisissez-le dans le terminal.');
  }
  const password = await promptPassword();
  if (password.length < 12) {
    throw new Error('Le mot de passe doit contenir au moins 12 caractères.');
  }
  const hash = await bcrypt.hash(password, 12);
  console.log('\nCopiez le hash ci-dessous dans ADMIN_PASSWORD_HASH sur Vercel :\n');
  console.log(hash);
}

main().catch(err => {
  console.error(err.message);
  process.exitCode = 1;
});
