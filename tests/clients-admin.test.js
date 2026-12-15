const test = require('node:test');
const assert = require('node:assert/strict');

test('admin client list requires authentication and returns saved customers', async () => {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve('../api/admin/clients');
  const previousDb = require.cache[dbPath];
  const previousAuth = require.cache[authPath];
  const previousHandler = require.cache[handlerPath];
  const clients = [{ id: 1, name: 'Client test', phone: '+24177123456' }];
  let authenticated = false;
  let orderedBy;
  let selectedFields;

  const builder = {
    select(fields) {
      selectedFields = fields;
      return builder;
    },
    order(field, options) {
      orderedBy = { field, options };
      return builder;
    },
    then(resolve, reject) {
      return Promise.resolve({ data: clients, error: null }).then(resolve, reject);
    }
  };
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase: { from: table => {
      assert.equal(table, 'clients');
      return builder;
    } } }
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
    const invoke = async () => {
      const response = {
        statusCode: 200,
        headers: {},
        setHeader(name, value) { this.headers[name] = value; },
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
      };
      await handler({ method: 'GET', headers: {} }, response);
      return response;
    };

    const unauthorized = await invoke();
    assert.equal(unauthorized.statusCode, 401);

    authenticated = true;
    const authorized = await invoke();
    assert.equal(authorized.statusCode, 200);
    assert.deepEqual(authorized.body.clients, clients);
    assert.equal(selectedFields, 'id,name,phone,email,address,source,notes,created_at');
    assert.equal(authorized.headers['Cache-Control'], 'no-store');
    assert.deepEqual(orderedBy, { field: 'created_at', options: { ascending: false } });
  } finally {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousAuth) require.cache[authPath] = previousAuth;
    else delete require.cache[authPath];
    if (previousHandler) require.cache[handlerPath] = previousHandler;
    else delete require.cache[handlerPath];
  }
});

test('admin client creation and update reject unauthenticated requests', async () => {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const previousDb = require.cache[dbPath];
  const previousAuth = require.cache[authPath];
  const handlerPaths = [
    require.resolve('../api/admin/add-client'),
    require.resolve('../api/admin/update-client')
  ];
  const previousHandlers = handlerPaths.map(path => require.cache[path]);
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase: { from() { assert.fail('Database must not be accessed.'); } } }
  };
  require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: { verifyAdminRequest: () => false }
  };

  try {
    const requests = [
      { handlerPath: handlerPaths[0], method: 'POST', body: { name: 'Client', phone: '0770000000' } },
      { handlerPath: handlerPaths[1], method: 'PUT', body: { id: '42', name: 'Client', phone: '0770000000' } }
    ];

    for (const request of requests) {
      delete require.cache[request.handlerPath];
      const handler = require(request.handlerPath);
      const response = {
        statusCode: 200,
        headers: {},
        setHeader(name, value) { this.headers[name] = value; },
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
      };
      await handler({ method: request.method, body: request.body, headers: {} }, response);
      assert.equal(response.statusCode, 401);
      assert.equal(response.headers['Cache-Control'], 'no-store');
    }
  } finally {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousAuth) require.cache[authPath] = previousAuth;
    else delete require.cache[authPath];
    handlerPaths.forEach((path, index) => {
      if (previousHandlers[index]) require.cache[path] = previousHandlers[index];
      else delete require.cache[path];
    });
  }
});

test('admin client deletion requires authentication and deletes by client id', async () => {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve('../api/admin/delete-client');
  const previousDb = require.cache[dbPath];
  const previousAuth = require.cache[authPath];
  const previousHandler = require.cache[handlerPath];
  let authenticated = false;
  let deletedId;

  const builder = {
    delete() { return builder; },
    eq(field, value) {
      assert.equal(field, 'id');
      deletedId = value;
      return builder;
    },
    then(resolve, reject) {
      return Promise.resolve({ data: null, error: null }).then(resolve, reject);
    }
  };
  require.cache[dbPath] = {
    id: dbPath,
    filename: dbPath,
    loaded: true,
    exports: { supabase: { from: table => {
      assert.equal(table, 'clients');
      return builder;
    } } }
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
    const invoke = async () => {
      const response = {
        statusCode: 200,
        setHeader() {},
        status(code) { this.statusCode = code; return this; },
        json(body) { this.body = body; return this; }
      };
      await handler({ method: 'DELETE', query: { id: '42' }, headers: {} }, response);
      return response;
    };

    const unauthorized = await invoke();
    assert.equal(unauthorized.statusCode, 401);

    authenticated = true;
    const authorized = await invoke();
    assert.equal(authorized.statusCode, 200);
    assert.deepEqual(authorized.body, { success: true });
    assert.equal(deletedId, '42');
  } finally {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousAuth) require.cache[authPath] = previousAuth;
    else delete require.cache[authPath];
    if (previousHandler) require.cache[handlerPath] = previousHandler;
    else delete require.cache[handlerPath];
  }
});
