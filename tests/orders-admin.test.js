const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { sanitizeOrderCreate, sanitizeOrderUpdate } = require('../lib/orders');

function createSupabase(initialOrders = []) {
  let orders = initialOrders.map(order => ({ ...order }));

  return {
    get orders() {
      return orders;
    },
    from(table) {
      assert.equal(table, 'orders');
      let matches = orders;
      let single = false;
      let action = 'select';
      let patch;
      const builder = {
        select() {
          return builder;
        },
        update(values) {
          action = 'update';
          patch = values;
          return builder;
        },
        insert(values) {
          const created = {
            id: Date.now(),
            created_at: new Date().toISOString(),
            ...values
          };
          orders.push(created);
          matches = [created];
          return builder;
        },
        eq(field, value) {
          if (action === 'update') {
            const updated = [];
            orders = orders.map(order => {
              if (String(order[field]) !== String(value)) return order;
              const next = { ...order, ...patch };
              updated.push(next);
              return next;
            });
            matches = updated;
          } else {
            matches = orders.filter(order => String(order[field]) === String(value));
          }
          return builder;
        },
        delete() {
          return {
            async eq(field, value) {
              orders = orders.filter(order => String(order[field]) !== String(value));
              return { data: null, error: null };
            }
          };
        },
        single() {
          single = true;
          return builder;
        },
        then(resolve, reject) {
          return Promise.resolve({
            data: single ? (matches[0] || null) : matches,
            error: null
          }).then(resolve, reject);
        }
      };
      return builder;
    }
  };
}

async function invokeHandler(relativePath, supabase, req, authenticated = true) {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve(path.join('..', relativePath));
  const previousDb = require.cache[dbPath];
  const previousAuth = require.cache[authPath];
  const previousHandler = require.cache[handlerPath];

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

const initialOrder = {
  id: 12,
  client_name: 'Client',
  client_phone: '+24100000000',
  client_address: 'Libreville',
  items: [{ id: 'p1', name: 'Parfum', qty: 1, price: 10000 }],
  total: 10000,
  payment_method: 'Paiement à la livraison',
  status: 'en_attente',
  created_at: '2026-01-01T10:00:00.000Z',
  notes: ''
};

test('sanitizeOrderUpdate accepts an editable total, status and notes', () => {
  const result = sanitizeOrderUpdate({
    ...initialOrder,
    id: 12,
    client_name: ' Client modifié ',
    status: 'confirmee',
    total: 12500,
    notes: '  Livraison après 15h '
  });

  assert.equal(result.error, undefined);
  assert.equal(result.value.patch.client_name, 'Client modifié');
  assert.equal(result.value.patch.status, 'confirmee');
  assert.equal(result.value.patch.total, 12500);
  assert.equal(result.value.patch.notes, 'Livraison après 15h');
});

test('sanitizeOrderUpdate rejects invalid statuses and non-integer totals', () => {
  assert.match(sanitizeOrderUpdate({ ...initialOrder, status: 'inconnu' }).error, /Statut/);
  assert.match(sanitizeOrderUpdate({ ...initialOrder, total: 10.5 }).error, /total/i);
});

test('sanitizeOrderCreate defaults the status and rejects invalid orders', () => {
  const { value, error } = sanitizeOrderCreate({
    client_name: ' Client ajouté ',
    client_phone: '+24100000000',
    client_address: 'Libreville',
    items: initialOrder.items,
    total: 10000
  });

  assert.equal(error, undefined);
  assert.equal(value.client_name, 'Client ajouté');
  assert.equal(value.status, 'en_attente');
  assert.equal(value.payment_method, 'Paiement à la livraison');
  assert.match(sanitizeOrderCreate({ ...initialOrder, status: 'inconnu' }).error, /Statut/);
});

test('POST creates a new order through the admin-only endpoint', async () => {
  const supabase = createSupabase();
  const response = await invokeHandler('api/orders/admin-create.js', supabase, {
    method: 'POST',
    headers: {},
    body: {
      client_name: 'Nouveau client',
      client_phone: '+24100000000',
      client_address: 'Libreville, Glass',
      items: initialOrder.items,
      total: 10000,
      notes: 'Commande par téléphone'
    }
  });

  assert.equal(response.statusCode, 201);
  assert.equal(response.body.order.client_name, 'Nouveau client');
  assert.equal(response.body.order.status, 'en_attente');
  assert.equal(response.body.order.notes, 'Commande par téléphone');
  assert.equal(supabase.orders.length, 1);
});

test('PUT updates an order through the admin-only endpoint', async () => {
  const supabase = createSupabase([initialOrder]);
  const response = await invokeHandler('api/orders/update.js', supabase, {
    method: 'PUT',
    headers: {},
    body: {
      ...initialOrder,
      id: 12,
      client_name: 'Nouveau client',
      status: 'confirmee',
      total: 12500,
      notes: 'Appeler à l’arrivée'
    }
  });

  assert.equal(response.statusCode, 200);
  assert.equal(response.body.order.client_name, 'Nouveau client');
  assert.equal(response.body.order.total, 12500);
  assert.equal(response.body.order.notes, 'Appeler à l’arrivée');
});

test('PATCH changes a status and DELETE removes the order', async () => {
  const supabase = createSupabase([initialOrder]);
  const update = await invokeHandler('api/orders/update.js', supabase, {
    method: 'PATCH',
    headers: {},
    body: { id: 12, status: 'livree' }
  });
  assert.equal(update.statusCode, 200);
  assert.equal(update.body.order.status, 'livree');

  const deletion = await invokeHandler('api/orders/delete.js', supabase, {
    method: 'DELETE',
    headers: {},
    body: { id: 12 },
    query: {}
  });
  assert.equal(deletion.statusCode, 200);
  assert.equal(supabase.orders.length, 0);
});

test('order mutation endpoints reject unauthenticated requests', async () => {
  const supabase = createSupabase([initialOrder]);
  const response = await invokeHandler('api/orders/delete.js', supabase, {
    method: 'DELETE',
    headers: {},
    body: { id: 12 },
    query: {}
  }, false);

  assert.equal(response.statusCode, 401);
  assert.equal(supabase.orders.length, 1);

  const creation = await invokeHandler('api/orders/admin-create.js', supabase, {
    method: 'POST',
    headers: {},
    body: {
      client_name: 'Client',
      client_phone: '+24100000000',
      client_address: 'Libreville',
      items: initialOrder.items,
      total: 10000
    }
  }, false);

  assert.equal(creation.statusCode, 401);
  assert.equal(supabase.orders.length, 1);
});
