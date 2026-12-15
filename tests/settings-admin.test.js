const test = require('node:test');
const assert = require('node:assert/strict');

test('site settings persist through the database adapter', async () => {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve('../api/admin/settings');
  const previousDb = require.cache[dbPath];
  const previousAuth = require.cache[authPath];
  const previousHandler = require.cache[handlerPath];
  const rows = [];
  const supabase = {
    from(table) {
      assert.equal(table, 'site_settings');
      let selected = rows;
      let upserted = false;
      let value;
      const builder = {
        select() {
          return builder;
        },
        eq(field, expected) {
          selected = rows.filter(row => row[field] === expected);
          return builder;
        },
        upsert(row) {
          upserted = true;
          value = row;
          const index = rows.findIndex(existing => existing.id === row.id);
          if (index >= 0) rows[index] = row;
          else rows.push(row);
          return builder;
        },
        then(resolve, reject) {
          return Promise.resolve({
            data: upserted ? null : selected,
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
    exports: { supabase, isSupabaseConnected: true }
  };
  require.cache[authPath] = {
    id: authPath,
    filename: authPath,
    loaded: true,
    exports: { verifyAdminRequest: () => ({ email: 'admin@example.test' }) }
  };
  delete require.cache[handlerPath];

  try {
    const handler = require(handlerPath);
    const invoke = async (method, body = {}) => {
      const response = {
        statusCode: 200,
        setHeader() {},
        status(code) {
          this.statusCode = code;
          return this;
        },
        json(value) {
          this.body = value;
          return this;
        }
      };
      await handler({ method, body, headers: {} }, response);
      return response;
    };

    const saved = await invoke('POST', { storeName: 'Boutique durable' });
    const loaded = await invoke('GET');
    assert.equal(saved.statusCode, 200);
    assert.equal(loaded.body.settings.storeName, 'Boutique durable');
    assert.equal(rows.length, 1);
  } finally {
    if (previousDb) require.cache[dbPath] = previousDb;
    else delete require.cache[dbPath];
    if (previousAuth) require.cache[authPath] = previousAuth;
    else delete require.cache[authPath];
    if (previousHandler) require.cache[handlerPath] = previousHandler;
    else delete require.cache[handlerPath];
  }
});
