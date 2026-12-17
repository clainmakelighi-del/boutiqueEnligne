const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizePhone, normalizeEmail, isValidPhone, isValidEmail } = require('../lib/customer-contact');

test('customer contact validation normalizes Gabon phone numbers and emails', () => {
  assert.equal(normalizePhone('077 12 34 56'), '+24177123456');
  assert.equal(normalizePhone('+241 77 12 34 56'), '+24177123456');
  assert.equal(normalizeEmail(' Client@Example.com '), 'client@example.com');
  assert.equal(isValidPhone(normalizePhone('077 12 34 56')), true);
  assert.equal(isValidEmail(normalizeEmail('client@example.com')), true);
});

test('customer orders endpoint requires a verified session and filters by that contact', async () => {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve('../api/customer/orders');
  const previousDb = require.cache[dbPath];
  const previousAuth = require.cache[authPath];
  const previousHandler = require.cache[handlerPath];
  let filter;
  let customer = null;

  const builder = {
    select() { return builder; },
    eq(field, value) { filter = { field, value }; return builder; },
    then(resolve, reject) {
      return Promise.resolve({
        data: [{ id: 21, status: 'en_livraison', total: 25000 }],
        error: null
      }).then(resolve, reject);
    }
  };
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase: { from: () => builder } }
  };
  require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: { verifyCustomerRequest: () => customer }
  };
  delete require.cache[handlerPath];

  try {
    const handler = require(handlerPath);
    const invoke = async () => {
      const response = {
        statusCode: 200,
        setHeader() {},
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
      };
      await handler({ method: 'GET', headers: {} }, response);
      return response;
    };

    const unauthenticated = await invoke();
    assert.equal(unauthenticated.statusCode, 401);

    customer = { role: 'customer', channel: 'phone', phone: '+24177123456' };
    const authorized = await invoke();
    assert.equal(authorized.statusCode, 200);
    assert.deepEqual(filter, { field: 'client_phone_normalized', value: '+24177123456' });
    assert.equal(authorized.body.orders[0].status, 'en_livraison');

    customer = { role: 'customer', channel: 'email', email: 'client@example.com' };
    await invoke();
    assert.deepEqual(filter, { field: 'client_email', value: 'client@example.com' });
  } finally {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousAuth) require.cache[authPath] = previousAuth;
    else delete require.cache[authPath];
    if (previousHandler) require.cache[handlerPath] = previousHandler;
    else delete require.cache[handlerPath];
  }
});

test('customer orders endpoint lists camelCase Firestore orders without duplicates', async () => {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve('../api/customer/orders');
  const previous = [dbPath, authPath, handlerPath].map(path => require.cache[path]);
  const checkedFields = [];
  let customer = { role: 'customer', channel: 'email', email: 'client@example.com' };
  const order = {
    id: 'order-21',
    items: '[]',
    total: 25000,
    status: 'en_livraison',
    createdAt: '2026-01-01T00:00:00.000Z',
    paymentMethod: 'Paiement à la livraison'
  };
  const builder = {
    select() { return builder; },
    eq(field) { checkedFields.push(field); return builder; },
    then(resolve, reject) {
      const data = checkedFields[checkedFields.length - 1] === 'clientEmail' ? [order] : [];
      return Promise.resolve({ data, error: null }).then(resolve, reject);
    }
  };
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase: { from: () => builder }, isFirebaseConnected: true }
  };
  require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: { verifyCustomerRequest: () => customer }
  };
  delete require.cache[handlerPath];

  try {
    const handler = require(handlerPath);
    const response = {
      statusCode: 200,
      setHeader() {},
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    await handler({ method: 'GET', headers: {} }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(checkedFields, ['client_email', 'clientEmail']);
    assert.equal(response.body.orders.length, 1);
    assert.equal(response.body.orders[0].created_at, order.createdAt);
    assert.equal(response.body.orders[0].payment_method, order.paymentMethod);

    customer = { role: 'customer', channel: 'phone', phone: '+24177123456' };
    checkedFields.length = 0;
    await handler({ method: 'GET', headers: {} }, response);
    assert.deepEqual(checkedFields, ['client_phone_normalized', 'clientPhoneNormalized']);
  } finally {
    [dbPath, authPath, handlerPath].forEach((path, index) => {
      if (previous[index]) require.cache[path] = previous[index];
      else delete require.cache[path];
    });
  }
});

test('customer phone login sends a one-time code only to the phone on an order', async () => {
  const dbPath = require.resolve('../models/db');
  const otpPath = require.resolve('../lib/otp');
  const notifyPath = require.resolve('../lib/notify');
  const handlerPath = require.resolve('../api/customer/send-code');
  const previous = [dbPath, otpPath, notifyPath, handlerPath].map(path => require.cache[path]);
  let savedOtp;
  let sentSms;

  const supabase = {
    from(table) {
      let selectedContact;
      const builder = {
        select() { return builder; },
        eq(field, value) { selectedContact = { field, value }; return builder; },
        range() { return builder; },
        then(resolve, reject) {
          const data = table === 'orders' ? [{ id: 21 }] : [];
          if (table === 'orders') {
            assert.deepEqual(selectedContact, {
              field: 'client_phone_normalized',
              value: '+24177123456'
            });
          }
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        }
      };
      return builder;
    }
  };
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase }
  };
  require.cache[otpPath] = {
    id: otpPath,
    filename: otpPath,
    loaded: true,
    exports: { storeOtp: async (target, purpose) => {
      savedOtp = { target, purpose };
      return '123456';
    } }
  };
  require.cache[notifyPath] = {
    id: notifyPath,
    filename: notifyPath,
    loaded: true,
    exports: { sendSms: async input => {
      sentSms = input;
      return { ok: true };
    } }
  };
  delete require.cache[handlerPath];

  try {
    const handler = require(handlerPath);
    const response = {
      statusCode: 200,
      setHeader() {},
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    await handler({
      method: 'POST',
      body: { channel: 'phone', value: '077 12 34 56' }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(savedOtp, { target: '+24177123456', purpose: 'customer-phone' });
    assert.equal(sentSms.to, '+24177123456');
    assert.match(sentSms.message, /123456/);
  } finally {
    [dbPath, otpPath, notifyPath, handlerPath].forEach((path, index) => {
      if (previous[index]) require.cache[path] = previous[index];
      else delete require.cache[path];
    });
  }
});

test('customer email login matches camelCase contact fields in Firestore orders', async () => {
  const dbPath = require.resolve('../models/db');
  const otpPath = require.resolve('../lib/otp');
  const notifyPath = require.resolve('../lib/notify');
  const handlerPath = require.resolve('../api/customer/send-code');
  const previous = [dbPath, otpPath, notifyPath, handlerPath].map(path => require.cache[path]);
  const checkedOrderFields = [];
  let sentEmail;

  const supabase = {
    from(table) {
      let selectedField;
      const builder = {
        select() { return builder; },
        eq(field) { selectedField = field; if (table === 'orders') checkedOrderFields.push(field); return builder; },
        range() { return builder; },
        then(resolve, reject) {
          const data = table === 'orders' && selectedField === 'clientEmail' ? [{ id: 21 }] : [];
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        }
      };
      return builder;
    }
  };
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase, isFirebaseConnected: true }
  };
  require.cache[otpPath] = {
    id: otpPath,
    filename: otpPath,
    loaded: true,
    exports: { storeOtp: async () => '123456' }
  };
  require.cache[notifyPath] = {
    id: notifyPath,
    filename: notifyPath,
    loaded: true,
    exports: { sendEmail: async input => { sentEmail = input; return { ok: true }; } }
  };
  delete require.cache[handlerPath];

  try {
    const handler = require(handlerPath);
    const response = {
      statusCode: 200,
      setHeader() {},
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    await handler({
      method: 'POST',
      body: { channel: 'email', value: ' Client@Example.com ' }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(checkedOrderFields, ['client_email', 'clientEmail']);
    assert.equal(sentEmail.to, 'client@example.com');
    assert.equal(
      response.body.message,
      'Si une commande correspond à ces coordonnées, un code de vérification va être envoyé.'
    );
  } finally {
    [dbPath, otpPath, notifyPath, handlerPath].forEach((path, index) => {
      if (previous[index]) require.cache[path] = previous[index];
      else delete require.cache[path];
    });
  }
});

test('customer email login discards an OTP when SMTP delivery fails', async () => {
  const dbPath = require.resolve('../models/db');
  const otpPath = require.resolve('../lib/otp');
  const notifyPath = require.resolve('../lib/notify');
  const handlerPath = require.resolve('../api/customer/send-code');
  const previous = [dbPath, otpPath, notifyPath, handlerPath].map(path => require.cache[path]);
  let discardedOtp;

  const supabase = {
    from(table) {
      let selectedField;
      const builder = {
        select() { return builder; },
        eq(field) { selectedField = field; return builder; },
        range() { return builder; },
        then(resolve, reject) {
          const data = table === 'orders' && selectedField === 'clientEmail' ? [{ id: 21 }] : [];
          return Promise.resolve({ data, error: null }).then(resolve, reject);
        }
      };
      return builder;
    }
  };
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase, isFirebaseConnected: true }
  };
  require.cache[otpPath] = {
    id: otpPath,
    filename: otpPath,
    loaded: true,
    exports: {
      storeOtp: async () => '123456',
      discardOtp: async (...args) => { discardedOtp = args; }
    }
  };
  require.cache[notifyPath] = {
    id: notifyPath,
    filename: notifyPath,
    loaded: true,
    exports: { sendEmail: async () => ({ error: 'SMTP_AUTH_FAILED' }) }
  };
  delete require.cache[handlerPath];

  try {
    const handler = require(handlerPath);
    const response = {
      statusCode: 200,
      setHeader() {},
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    await handler({
      method: 'POST',
      body: { channel: 'email', value: 'client@example.com' }
    }, response);

    assert.equal(response.statusCode, 503);
    assert.deepEqual(discardedOtp, ['client@example.com', 'customer-email', '123456']);
    assert.match(response.body.error, /configuration SMTP/);
  } finally {
    [dbPath, otpPath, notifyPath, handlerPath].forEach((path, index) => {
      if (previous[index]) require.cache[path] = previous[index];
      else delete require.cache[path];
    });
  }
});

test('customer code verification creates a customer-only session cookie', async () => {
  const otpPath = require.resolve('../lib/otp');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve('../api/customer/verify-code');
  const previous = [otpPath, authPath, handlerPath].map(path => require.cache[path]);
  let verified;
  let tokenArguments;

  require.cache[otpPath] = {
    id: otpPath,
    filename: otpPath,
    loaded: true,
    exports: { verifyOtp: async (target, code, purpose) => {
      verified = { target, code, purpose };
      return { valid: true };
    } }
  };
  require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: {
      signCustomerToken: (channel, target) => {
        tokenArguments = { channel, target };
        return 'customer-session-token';
      },
      buildCustomerAuthCookie: token => `belrose_customer_token=${token}`
    }
  };
  delete require.cache[handlerPath];

  try {
    const handler = require(handlerPath);
    const response = {
      statusCode: 200,
      headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      status(code) { this.statusCode = code; return this; },
      json(body) { this.body = body; return this; }
    };
    await handler({
      method: 'POST',
      body: { channel: 'email', value: ' Client@Example.com ', code: '123456' }
    }, response);

    assert.equal(response.statusCode, 200);
    assert.deepEqual(verified, {
      target: 'client@example.com',
      code: '123456',
      purpose: 'customer-email'
    });
    assert.deepEqual(tokenArguments, { channel: 'email', target: 'client@example.com' });
    assert.equal(response.headers['Set-Cookie'], 'belrose_customer_token=customer-session-token');
  } finally {
    [otpPath, authPath, handlerPath].forEach((path, index) => {
      if (previous[index]) require.cache[path] = previous[index];
      else delete require.cache[path];
    });
  }
});
