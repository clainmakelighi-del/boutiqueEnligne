const test = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const { DEFAULT_CATEGORIES, sanitizeCategoryFields, slugifyCategory } = require('../lib/categories');

function createSupabase(initialCategories = [], products = []) {
  const tables = {
    categories: initialCategories.map(category => ({ ...category })),
    products: products.map(product => ({ ...product }))
  };

  return {
    tables,
    from(table) {
      let action = 'select';
      let values;
      let filters = [];
      let single = false;
      let sortField = null;
      const builder = {
        select() {
          return builder;
        },
        order(field) {
          sortField = field;
          return builder;
        },
        insert(payload) {
          action = 'insert';
          values = payload;
          return builder;
        },
        upsert(payload) {
          action = 'upsert';
          values = payload;
          return builder;
        },
        update(payload) {
          action = 'update';
          values = payload;
          return builder;
        },
        delete() {
          action = 'delete';
          return builder;
        },
        eq(field, value) {
          filters.push([field, String(value)]);
          return builder;
        },
        single() {
          single = true;
          return builder;
        },
        then(resolve, reject) {
          try {
            const rows = tables[table];
            const matches = row => filters.every(([field, value]) => String(row[field]) === value);
            let result;

            if (action === 'insert') {
              const inserted = (Array.isArray(values) ? values : [values]).map(value => ({
                created_at: new Date().toISOString(),
                ...value
              }));
              rows.push(...inserted);
              result = inserted;
            } else if (action === 'upsert') {
              result = (Array.isArray(values) ? values : [values]).map(value => {
                const index = rows.findIndex(row => String(row.id) === String(value.id));
                if (index >= 0) rows[index] = { ...rows[index], ...value };
                else rows.push({ created_at: new Date().toISOString(), ...value });
                return rows.find(row => String(row.id) === String(value.id));
              });
            } else if (action === 'update') {
              result = rows.filter(matches).map(row => Object.assign(row, values));
            } else if (action === 'delete') {
              const removed = rows.filter(matches);
              tables[table] = rows.filter(row => !matches(row));
              result = removed;
            } else {
              result = rows.filter(matches);
              if (sortField) result.sort((a, b) => String(a[sortField]).localeCompare(String(b[sortField])));
            }

            const data = single ? (result[0] || null) : result;
            return Promise.resolve({ data, error: null }).then(resolve, reject);
          } catch (error) {
            return Promise.reject(error).then(resolve, reject);
          }
        }
      };
      return builder;
    }
  };
}

async function invokeCategories(supabase, req, authenticated = true) {
  const dbPath = require.resolve('../models/db');
  const authPath = require.resolve('../lib/auth');
  const handlerPath = require.resolve('../api/categories');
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

test('category names generate stable slugs and icon input is validated', () => {
  assert.equal(slugifyCategory('Bijoux & Éclats'), 'bijoux-eclats');
  assert.equal(sanitizeCategoryFields({ name: 'Sacs', icon: 'not-an-icon' }).error !== undefined, true);
  assert.equal(sanitizeCategoryFields({ name: 'Sacs', icon: 'shopping-bag' }).value.is_active, true);
});

test('public category list seeds defaults and hides inactive categories', async () => {
  const supabase = createSupabase([
    ...DEFAULT_CATEGORIES,
    { id: 'hidden', name: 'Hidden', description: '', icon: 'tag', is_active: false, is_default: false }
  ]);
  const response = await invokeCategories(supabase, {
    method: 'GET',
    query: {}
  });

  assert.equal(response.statusCode, 200);
  assert.deepEqual(response.body.categories.map(category => category.id).sort(), DEFAULT_CATEGORIES.map(category => category.id).sort());
});

test('admins can save the visibility of built-in and custom categories', async () => {
  const supabase = createSupabase([
    ...DEFAULT_CATEGORIES,
    { id: 'bijoux', name: 'Bijoux', description: '', icon: 'gem', is_active: true, is_default: false }
  ]);
  const response = await invokeCategories(supabase, {
    method: 'PATCH',
    query: {},
    body: { activeCategories: ['caps', 'bijoux'] }
  });

  assert.equal(response.statusCode, 200);
  assert.equal(supabase.tables.categories.find(category => category.id === 'caps').is_active, true);
  assert.equal(supabase.tables.categories.find(category => category.id === 'sacs').is_active, false);
  assert.equal(supabase.tables.categories.find(category => category.id === 'bijoux').is_active, true);
});

test('admins can create, edit, toggle and delete custom categories', async () => {
  const supabase = createSupabase();
  const created = await invokeCategories(supabase, {
    method: 'POST',
    query: {},
    body: { name: 'Bijoux Éclat', description: 'Créations raffinées', icon: 'gem' }
  });
  assert.equal(created.statusCode, 201);
  assert.equal(created.body.category.id, 'bijoux-eclat');
  assert.equal(created.body.category.is_active, true);

  const duplicate = await invokeCategories(supabase, {
    method: 'POST',
    query: {},
    body: { name: 'Bijoux Éclat', description: '', icon: 'gem' }
  });
  assert.equal(duplicate.statusCode, 409);

  const updated = await invokeCategories(supabase, {
    method: 'PUT',
    query: {},
    body: { id: 'bijoux-eclat', name: 'Bijoux Éclat', description: 'Collections artisanales', icon: 'sparkles', is_active: false }
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.body.category.description, 'Collections artisanales');
  assert.equal(updated.body.category.is_active, false);

  const deleted = await invokeCategories(supabase, {
    method: 'DELETE',
    query: { id: 'bijoux-eclat' }
  });
  assert.equal(deleted.statusCode, 200);
  assert.equal(supabase.tables.categories.some(category => category.id === 'bijoux-eclat'), false);
});

test('category deletion is blocked while products still reference it', async () => {
  const supabase = createSupabase([
    ...DEFAULT_CATEGORIES,
    { id: 'bijoux', name: 'Bijoux', description: '', icon: 'gem', is_active: true, is_default: false }
  ], [{ id: 'p-1', category: 'bijoux' }]);

  const response = await invokeCategories(supabase, {
    method: 'DELETE',
    query: { id: 'bijoux' }
  });
  assert.equal(response.statusCode, 409);
  assert.ok(supabase.tables.categories.some(category => category.id === 'bijoux'));
});

test('admins can edit and delete built-in categories', async () => {
  const supabase = createSupabase(DEFAULT_CATEGORIES);
  const updated = await invokeCategories(supabase, {
    method: 'PUT',
    query: {},
    body: { id: 'caps', name: 'Chapeaux', description: 'Chapeaux et casquettes', icon: 'shirt', is_active: true }
  });
  assert.equal(updated.statusCode, 200);
  assert.equal(updated.body.category.name, 'Chapeaux');
  assert.equal(updated.body.category.is_default, true);

  const deleted = await invokeCategories(supabase, {
    method: 'DELETE',
    query: { id: 'sacs' }
  });
  assert.equal(deleted.statusCode, 200);
  assert.equal(supabase.tables.categories.some(category => category.id === 'sacs'), false);
});

test('category administration still requires authentication', async () => {
  const supabase = createSupabase(DEFAULT_CATEGORIES);
  const unauthorized = await invokeCategories(supabase, {
    method: 'POST',
    query: {},
    body: { name: 'Bijoux', icon: 'gem' }
  }, false);
  assert.equal(unauthorized.statusCode, 401);
});
