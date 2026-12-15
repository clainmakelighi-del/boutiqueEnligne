const test = require('node:test');
const assert = require('node:assert/strict');

async function invokeProducts(initialProducts, req, authenticated = true) {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve('../api/products');
  const previousDb = require.cache[dbPath];
  const previousAuth = require.cache[authPath];
  const previousHandler = require.cache[handlerPath];
  const products = initialProducts.map(product => ({ ...product }));
  const supabase = {
    from(table) {
      assert.equal(table, 'products');
      let action = 'select';
      let rows = products;
      const builder = {
        select() {
          action = 'select';
          rows = products;
          return builder;
        },
        order() {
          return builder;
        },
        upsert(value) {
          action = 'upsert';
          const items = Array.isArray(value) ? value : [value];
          items.forEach(item => {
            const index = products.findIndex(product => String(product.id) === String(item.id));
            if (index >= 0) products[index] = { ...products[index], ...item };
            else products.push({ ...item });
          });
          return builder;
        },
        eq(field, value) {
          rows = products.filter(product => String(product[field]) === String(value));
          return builder;
        },
        then(resolve, reject) {
          return Promise.resolve({
            data: action === 'upsert' ? null : rows.map(product => ({ ...product })),
            error: null
          }).then(resolve, reject);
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
    await handler(req, response);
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

test('public product catalogue excludes unpublished products while admin can see them', async () => {
  const products = [
    { id: 'public', name: 'Visible', is_active: true },
    { id: 'hidden', name: 'Hidden', is_active: false }
  ];
  const publicResponse = await invokeProducts(products, { method: 'GET', headers: {} }, false);
  const adminResponse = await invokeProducts(products, { method: 'GET', headers: {} }, true);

  assert.deepEqual(publicResponse.body.products.map(product => product.id), ['public']);
  assert.deepEqual(adminResponse.body.products.map(product => product.id), ['public', 'hidden']);
});

test('admin can publish or hide a product through the product API', async () => {
  const response = await invokeProducts(
    [{ id: 'p1', name: 'Parfum', price: 10000, stock: 3, is_active: true }],
    { method: 'POST', headers: {}, body: { id: 'p1', is_active: false } }
  );
  assert.equal(response.statusCode, 200);
  assert.equal(response.body.product.is_active, false);
});
