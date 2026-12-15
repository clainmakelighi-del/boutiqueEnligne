const test = require('node:test');
const assert = require('node:assert/strict');

async function invokeAssistant({ orders, products, authenticated = true }) {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve('../api/admin/assistant');
  const previousDb = require.cache[dbPath];
  const previousAuth = require.cache[authPath];
  const previousHandler = require.cache[handlerPath];
  const supabase = {
    from(table) {
      return {
        select() {
          return Promise.resolve({
            data: table === 'orders' ? orders : products,
            error: null
          });
        }
      };
    }
  };
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase }
  };
  require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: { verifyAdminRequest: () => authenticated }
  };
  delete require.cache[handlerPath];

  try {
    const handler = require(handlerPath);
    const response = {
      statusCode: 200,
      setHeader() {},
      status(code) {
        this.statusCode = code;
        return this;
      },
      json(body) {
        this.body = body;
        return this;
      }
    };
    await handler({ method: 'POST', body: { question: 'Résumé de l’activité' } }, response);
    return response;
  } finally {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousAuth) require.cache[authPath] = previousAuth;
    else delete require.cache[authPath];
    if (previousHandler) require.cache[handlerPath] = previousHandler;
    else delete require.cache[handlerPath];
  }
}

test('activity assistant provides local aggregate insights when no AI key is configured', async () => {
  const previousKey = process.env.AI_API_KEY;
  delete process.env.AI_API_KEY;
  try {
    const response = await invokeAssistant({
      orders: [
        { status: 'en_attente', total: 10000, created_at: new Date().toISOString(), client_name: 'Private Customer' },
        { status: 'livree', total: 20000, created_at: new Date().toISOString() },
        { status: 'annulee', total: 5000, created_at: new Date().toISOString() }
      ],
      products: [
        { stock: 1, alertThreshold: 3 },
        { stock: 10, alertThreshold: 3 }
      ]
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.body.mode, 'local');
    assert.equal(response.body.stats.totalOrders, 3);
    assert.equal(response.body.stats.revenue, 30000);
    assert.equal(response.body.stats.lowStockProducts, 1);
    assert.equal(JSON.stringify(response.body).includes('Private Customer'), false);
  } finally {
    if (previousKey === undefined) delete process.env.AI_API_KEY;
    else process.env.AI_API_KEY = previousKey;
  }
});

test('activity assistant requires an authenticated admin session', async () => {
  const response = await invokeAssistant({ orders: [], products: [], authenticated: false });
  assert.equal(response.statusCode, 401);
});
