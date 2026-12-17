const test = require('node:test');
const assert = require('node:assert/strict');
const bcrypt = require('bcryptjs');

function createResponse() {
  return {
    statusCode: 200,
    headers: {},
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(code) {
      this.statusCode = code;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    }
  };
}

test('admin login rejects demo passwords and requires configured credentials', async () => {
  const previousEmail = process.env.ADMIN_EMAIL;
  const previousHash = process.env.ADMIN_PASSWORD_HASH;
  const handlerPath = require.resolve('../api/admin/login');
  const previousHandler = require.cache[handlerPath];

  process.env.ADMIN_EMAIL = 'admin@example.test';
  delete process.env.ADMIN_PASSWORD_HASH;
  delete require.cache[handlerPath];

  try {
    const handler = require(handlerPath);
    const response = createResponse();
    await handler({ method: 'POST', body: { email: 'admin@example.test', password: 'admin1234' } }, response);
    assert.equal(response.statusCode, 503);

    process.env.ADMIN_PASSWORD_HASH = bcrypt.hashSync('real-password', 4);
    const fallbackAttempt = createResponse();
    await handler({ method: 'POST', body: { email: 'admin@example.test', password: 'admin1234' } }, fallbackAttempt);
    assert.equal(fallbackAttempt.statusCode, 401);
  } finally {
    if (previousEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = previousEmail;
    if (previousHash === undefined) delete process.env.ADMIN_PASSWORD_HASH;
    else process.env.ADMIN_PASSWORD_HASH = previousHash;
    if (previousHandler) require.cache[handlerPath] = previousHandler;
    else delete require.cache[handlerPath];
  }
});

test('admin sessions must carry the configured admin role and email', () => {
  const previousEmail = process.env.ADMIN_EMAIL;
  const previousSecret = process.env.JWT_SECRET;
  process.env.ADMIN_EMAIL = 'admin@example.test';
  process.env.JWT_SECRET = 'test-secret-for-auth-suite';

  try {
    delete require.cache[require.resolve('../lib/auth')];
    const { signAdminToken, verifyAdminRequest } = require('../lib/auth');
    const token = signAdminToken({ role: 'admin', email: 'admin@example.test' });
    const request = value => ({ headers: { cookie: `belrose_admin_token=${value}` } });
    assert.ok(verifyAdminRequest(request(token)));

    const wrongRole = signAdminToken({ role: 'user', email: 'admin@example.test' });
    const wrongEmail = signAdminToken({ role: 'admin', email: 'other@example.test' });
    assert.equal(verifyAdminRequest(request(wrongRole)), null);
    assert.equal(verifyAdminRequest(request(wrongEmail)), null);
  } finally {
    if (previousEmail === undefined) delete process.env.ADMIN_EMAIL;
    else process.env.ADMIN_EMAIL = previousEmail;
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test('customer sessions are separate from admin sessions and retain the selected channel', () => {
  const previousSecret = process.env.JWT_SECRET;
  process.env.JWT_SECRET = 'test-secret-for-customer-auth';

  try {
    delete require.cache[require.resolve('../lib/auth')];
    const { signCustomerToken, verifyCustomerRequest, verifyAdminRequest } = require('../lib/auth');
    const token = signCustomerToken('phone', '+24177123456');
    const request = value => ({ headers: { cookie: `belrose_customer_token=${value}` } });
    const customer = verifyCustomerRequest(request(token));
    assert.equal(customer.role, 'customer');
    assert.equal(customer.channel, 'phone');
    assert.equal(customer.phone, '+24177123456');
    assert.equal(verifyAdminRequest(request(token)), null);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
  }
});

test('OTP codes are persisted as hashes, expire by timestamp and are consumed once', async () => {
  const previousSecret = process.env.JWT_SECRET;
  const dbPath = require.resolve('../models/db');
  const otpPath = require.resolve('../lib/otp');
  const previousDb = require.cache[dbPath];
  const previousOtp = require.cache[otpPath];
  let row = null;
  let patch = null;
  let action = 'select';

  const builder = {
    upsert(value) {
      action = 'upsert';
      row = { ...value };
      return builder;
    },
    select() {
      action = 'select';
      return builder;
    },
    eq() {
      return builder;
    },
    update(value) {
      action = 'update';
      patch = value;
      return builder;
    },
    delete() {
      action = 'delete';
      return builder;
    },
    single() {
      return builder;
    },
    then(resolve, reject) {
      if (action === 'update' && row) row = { ...row, ...patch };
      if (action === 'delete') row = null;
      const data = action === 'select' ? (row ? [row] : []) : null;
      return Promise.resolve({ data, error: null }).then(resolve, reject);
    }
  };
  const supabase = { from: () => builder };

  process.env.JWT_SECRET = 'test-secret-for-otp-suite';
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase }
  };
  delete require.cache[otpPath];

  try {
    const { storeOtp, discardOtp, verifyOtp } = require(otpPath);
    const code = await storeOtp('admin@example.test');
    assert.match(code, /^\d{6}$/);
    assert.notEqual(row.code_hash, code);

    const wrongCode = code === '000000' ? '000001' : '000000';
    const wrong = await verifyOtp('admin@example.test', wrongCode);
    assert.equal(wrong.valid, false);
    assert.equal(row.attempts, 1);

    const valid = await verifyOtp('admin@example.test', code);
    assert.equal(valid.valid, true);
    assert.equal(row, null);
    assert.equal((await verifyOtp('admin@example.test', code)).valid, false);

    await storeOtp('admin@example.test');
    row.expires_at = new Date(Date.now() - 1000).toISOString();
    const expired = await verifyOtp('admin@example.test', code);
    assert.equal(expired.valid, false);
    assert.equal(row, null);

    const unsentCode = await storeOtp('client@example.test', 'customer-email');
    const differentCode = unsentCode === '000000' ? '000001' : '000000';
    assert.equal(await discardOtp('client@example.test', 'customer-email', differentCode), false);
    assert.ok(row);
    assert.equal(await discardOtp('client@example.test', 'customer-email', unsentCode), true);
    assert.equal(row, null);
  } finally {
    if (previousSecret === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = previousSecret;
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousOtp) require.cache[otpPath] = previousOtp;
    else delete require.cache[otpPath];
  }
});
