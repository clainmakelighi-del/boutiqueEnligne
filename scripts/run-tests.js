const { readdirSync } = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const testsDirectory = path.join(__dirname, '..', 'tests');
const testFiles = readdirSync(testsDirectory)
  .filter(file => file.endsWith('.test.js'))
  .map(file => path.join(testsDirectory, file));

const result = spawnSync(process.execPath, ['--test', ...testFiles], {
  env: { ...process.env, NODE_ENV: 'test' },
  stdio: 'inherit'
});

if (result.error) {
  console.error('Impossible de lancer les tests :', result.error.message);
  process.exitCode = 1;
} else {
  process.exitCode = result.status === null ? 1 : result.status;
}
