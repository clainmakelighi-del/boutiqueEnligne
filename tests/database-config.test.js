const test = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const projectRoot = path.join(__dirname, '..');

test('production refuses to fall back to the local JSON database', () => {
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    VERCEL_ENV: 'production',
    FIREBASE_SERVICE_ACCOUNT: '',
    FIREBASE_PROJECT_ID: '',
    FIREBASE_CLIENT_EMAIL: '',
    FIREBASE_PRIVATE_KEY: '',
    SUPABASE_URL: '',
    SUPABASE_SERVICE_KEY: ''
  };
  const script = `
    try {
      require('./models/db');
      process.exitCode = 1;
    } catch (error) {
      process.exitCode = error.message.includes('Base cloud non configurée') ? 0 : 2;
    }
  `;
  const result = spawnSync(process.execPath, ['-e', script], {
    cwd: projectRoot,
    env,
    encoding: 'utf8'
  });

  assert.equal(result.status, 0, result.stderr);
});

test('Firebase Admin modular initialization works with the production runtime', () => {
  const { privateKey } = crypto.generateKeyPairSync('rsa', { modulusLength: 2048 });
  const serviceAccount = {
    project_id: 'belshop-test-project',
    client_email: 'firebase-adminsdk@belshop-test-project.iam.gserviceaccount.com',
    private_key: privateKey.export({ type: 'pkcs8', format: 'pem' })
  };
  const env = {
    ...process.env,
    NODE_ENV: 'production',
    VERCEL_ENV: 'production',
    FIREBASE_SERVICE_ACCOUNT: JSON.stringify(serviceAccount),
    FIREBASE_PROJECT_ID: '',
    FIREBASE_CLIENT_EMAIL: '',
    FIREBASE_PRIVATE_KEY: '',
    SUPABASE_URL: '',
    SUPABASE_SERVICE_KEY: ''
  };
  const result = spawnSync(process.execPath, [
    '-e',
    "const db = require('./models/db'); if (!db.isFirebaseConnected) process.exitCode = 1;"
  ], {
    cwd: projectRoot,
    env,
    encoding: 'utf8'
  });

  assert.equal(result.status, 0, result.stderr);
});

test('test mode keeps the local database in memory even if cloud credentials exist', async () => {
  const dbPath = require.resolve('../models/db');
  const previousDb = require.cache[dbPath];
  const envKeys = ['FIREBASE_SERVICE_ACCOUNT', 'LOCAL_DB_PATH'];
  const previousEnv = Object.fromEntries(envKeys.map(key => [key, process.env[key]]));
  const localDbPath = path.join(os.tmpdir(), `belshop-test-${process.pid}-${Date.now()}.json`);

  process.env.FIREBASE_SERVICE_ACCOUNT = 'not-a-real-service-account';
  process.env.LOCAL_DB_PATH = localDbPath;
  delete require.cache[dbPath];

  try {
    const { supabase, isFirebaseConnected } = require(dbPath);
    const result = await supabase.from('products').select('*');

    assert.equal(isFirebaseConnected, false);
    assert.equal(result.error, null);
    assert.equal(fs.existsSync(localDbPath), false);
  } finally {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    envKeys.forEach(key => {
      if (previousEnv[key] === undefined) delete process.env[key];
      else process.env[key] = previousEnv[key];
    });
  }
});
