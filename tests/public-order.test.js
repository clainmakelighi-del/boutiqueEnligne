const test = require('node:test');
const assert = require('node:assert/strict');

async function submitOrder({ catalog, requestItems, total, clientEmail, clients: initialClients = [] }) {
  const dbPath = require.resolve('../models/db');
  const notifyPath = require.resolve('../lib/notify');
  const productsPath = require.resolve('../api/products');
  const handlerPath = require.resolve('../api/orders/create');
  const previousDb = require.cache[dbPath];
  const previousNotify = require.cache[notifyPath];
  const previousProducts = require.cache[productsPath];
  const previousHandler = require.cache[handlerPath];
  const orders = [];
  const clients = [...initialClients];

  const supabase = {
    from(table) {
      if (table === 'products') {
        return {
          select() {
            return Promise.resolve({ data: catalog, error: null });
          }
        };
      }
      if (table === 'clients') {
        let matches = clients;
        let pendingUpdate = null;
        let inserted = null;
        const builder = {
          select() {
            return builder;
          },
          eq(field, expected) {
            if (pendingUpdate) {
              const updated = [];
              clients.forEach((client, index) => {
                if (String(client[field]) === String(expected)) {
                  clients[index] = { ...client, ...pendingUpdate };
                  updated.push(clients[index]);
                }
              });
              matches = updated;
              pendingUpdate = null;
            } else {
              matches = clients.filter(client => String(client[field]) === String(expected));
            }
            return builder;
          },
          update(value) {
            pendingUpdate = value;
            return builder;
          },
          insert(value) {
            inserted = { id: clients.length + 1, ...value };
            clients.push(inserted);
            return builder;
          },
          single() {
            return Promise.resolve({ data: inserted, error: null });
          },
          then(resolve, reject) {
            return Promise.resolve({ data: matches, error: null }).then(resolve, reject);
          }
        };
        return builder;
      }
      assert.equal(table, 'orders');
      let inserted;
      const builder = {
        insert(value) {
          inserted = { id: 1, ...value };
          orders.push(inserted);
          return builder;
        },
        select() {
          return builder;
        },
        single() {
          return Promise.resolve({ data: inserted, error: null });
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
  require.cache[notifyPath] = {
    id: notifyPath,
    filename: notifyPath,
    loaded: true,
    exports: { notifyNewOrder: async () => {} }
  };
  delete require.cache[productsPath];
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
    await handler({
      method: 'POST',
      body: {
        client: { name: 'Client', phone: '+24100000000', email: clientEmail, address: 'Libreville' },
        items: requestItems,
        total,
        paymentMethod: 'Paiement à la livraison'
      }
    }, response);
    return { response, orders, clients };
  } finally {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousNotify) require.cache[notifyPath] = previousNotify;
    else delete require.cache[notifyPath];
    if (previousProducts) require.cache[productsPath] = previousProducts;
    else delete require.cache[productsPath];
    if (previousHandler) require.cache[handlerPath] = previousHandler;
    else delete require.cache[handlerPath];
  }
}

const catalog = [
  { id: 'p1', name: 'Parfum', price: 35000, stock: 5 }
];

test('public order uses catalog price and name instead of browser values', async () => {
  const { response, orders, clients } = await submitOrder({
    catalog,
    requestItems: [{ id: 'p1', name: 'Free product', price: 1, qty: 2 }],
    total: 70000,
    clientEmail: 'Client@Example.com'
  });

  assert.equal(response.statusCode, 201);
  assert.equal(orders[0].total, 70000);
  assert.deepEqual(orders[0].items, [{ id: 'p1', name: 'Parfum', price: 35000, qty: 2 }]);
  assert.equal(orders[0].client_phone_normalized, '+24100000000');
  assert.equal(orders[0].client_email, 'client@example.com');
  assert.deepEqual(clients, [{
    id: 1,
    name: 'Client',
    phone: '+24100000000',
    email: 'client@example.com',
    address: 'Libreville',
    source: 'en_ligne'
  }]);
});

test('public order updates an existing client instead of duplicating the record', async () => {
  const existingClient = {
    id: 7,
    name: 'Ancien nom',
    phone: '+24100000000',
    email: null,
    address: 'Ancienne adresse',
    source: 'en_ligne'
  };
  const { response, clients } = await submitOrder({
    catalog,
    requestItems: [{ id: 'p1', qty: 1 }],
    total: 35000,
    clients: [existingClient]
  });

  assert.equal(response.statusCode, 201);
  assert.equal(clients.length, 1);
  assert.equal(clients[0].name, 'Client');
  assert.equal(clients[0].address, 'Libreville');
});

test('public order rejects stale totals, unknown, unpublished and out-of-stock products', async () => {
  const staleTotal = await submitOrder({
    catalog,
    requestItems: [{ id: 'p1', name: 'Parfum', price: 35000, qty: 1 }],
    total: 1
  });
  assert.equal(staleTotal.response.statusCode, 409);
  assert.equal(staleTotal.orders.length, 0);

  const unknownProduct = await submitOrder({
    catalog,
    requestItems: [{ id: 'unknown', name: 'Injected', price: 1, qty: 1 }],
    total: 1
  });
  assert.equal(unknownProduct.response.statusCode, 400);

  const unpublished = await submitOrder({
    catalog: [{ ...catalog[0], is_active: false }],
    requestItems: [{ id: 'p1', name: 'Parfum', price: 35000, qty: 1 }],
    total: 35000
  });
  assert.equal(unpublished.response.statusCode, 400);

  const outOfStock = await submitOrder({
    catalog,
    requestItems: [{ id: 'p1', name: 'Parfum', price: 35000, qty: 6 }],
    total: 210000
  });
  assert.equal(outOfStock.response.statusCode, 409);

  const duplicatedLines = await submitOrder({
    catalog,
    requestItems: [
      { id: 'p1', name: 'Parfum', price: 35000, qty: 3 },
      { id: 'p1', name: 'Parfum', price: 35000, qty: 3 }
    ],
    total: 210000
  });
  assert.equal(duplicatedLines.response.statusCode, 409);
});
