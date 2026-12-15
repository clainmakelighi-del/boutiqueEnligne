const test = require('node:test');
const assert = require('node:assert/strict');
const { createFirestoreAdapter } = require('../models/firestore-adapter');

function createFirestore(seed = {}) {
  const tables = new Map(Object.entries(seed).map(([name, rows]) => [
    name,
    new Map(rows.map(row => {
      const { __documentId, ...data } = row;
      return [String(__documentId === undefined ? data.id : __documentId), data];
    }))
  ]));
  let generatedId = 0;
  const firestore = {
    collection(name) {
      if (!tables.has(name)) tables.set(name, new Map());
      const table = tables.get(name);

      function snapshot(entries) {
        return {
          docs: entries.map(([id, value]) => ({
            id,
            ref: documentReference(id),
            data: () => ({ ...value })
          }))
        };
      }

      function documentReference(id) {
        return {
          id,
          async set(value, options) {
            table.set(id, options && options.merge ? { ...table.get(id), ...value } : { ...value });
          },
          async delete() {
            table.delete(id);
          }
        };
      }

      function queryBuilder(filters = [], ordering = null, offset = 0, limit = Infinity) {
        const apply = () => {
          let entries = [...table.entries()].filter(([, row]) =>
            filters.every(filter => String(row[filter.field]) === String(filter.value))
          );
          if (ordering) {
            entries.sort(([, left], [, right]) => {
              const a = left[ordering.field];
              const b = right[ordering.field];
              return (a < b ? -1 : a > b ? 1 : 0) * (ordering.direction === 'desc' ? -1 : 1);
            });
          }
          return entries;
        };
        return {
          where(field, _operator, value) {
            return queryBuilder([...filters, { field, value }], ordering, offset, limit);
          },
          orderBy(field, direction) {
            return queryBuilder(filters, { field, direction }, offset, limit);
          },
          offset(value) {
            return queryBuilder(filters, ordering, value, limit);
          },
          limit(value) {
            return queryBuilder(filters, ordering, offset, value);
          },
          count() {
            return { get: async () => ({ data: () => ({ count: apply().length }) }) };
          },
          get: async () => snapshot(apply().slice(offset, offset + limit))
        };
      }

      const root = queryBuilder();
      return {
        ...root,
        doc(id) {
          const documentId = id || `generated-${++generatedId}`;
          return {
            id: documentId,
            ...documentReference(documentId)
          };
        }
      };
    }
  };
  return { firestore, tables };
}

test('Firestore adapter supports filtering, ordering, counting and paging', async () => {
  const { firestore } = createFirestore({
    orders: [
      { id: 'a', created_at: '2026-01-01' },
      { id: 'b', created_at: '2026-01-03' },
      { id: 'c', created_at: '2026-01-02' }
    ]
  });
  const db = createFirestoreAdapter(firestore);
  const result = await db.from('orders')
    .select('*', { count: 'exact' })
    .order('created_at', { ascending: false })
    .range(1, 1);

  assert.equal(result.count, 3);
  assert.deepEqual(result.data.map(order => order.id), ['c']);
});

test('Firestore adapter returns inserted documents and updates or deletes by field', async () => {
  const { firestore } = createFirestore();
  const db = createFirestoreAdapter(firestore);
  const inserted = await db.from('orders').insert({ client_name: 'Amina' }).select().single();
  assert.equal(inserted.data.client_name, 'Amina');
  assert.ok(inserted.data.id);

  const updated = await db.from('orders')
    .update({ status: 'livree' })
    .eq('id', inserted.data.id)
    .select('*')
    .single();
  assert.equal(updated.data.status, 'livree');

  const deleted = await db.from('orders').delete().eq('id', inserted.data.id);
  assert.equal(deleted.error, null);
  const remaining = await db.from('orders').select('*');
  assert.deepEqual(remaining.data, []);
});

test('Firestore adapter updates and deletes documents by generated document id', async () => {
  const { firestore } = createFirestore({
    clients: [{ __documentId: 'client-doc-42', name: 'Clainn' }]
  });
  const db = createFirestoreAdapter(firestore);

  const listed = await db.from('clients').select('*');
  assert.equal(listed.data[0].id, 'client-doc-42');

  const updated = await db.from('clients')
    .update({ name: 'Clainn modifié' })
    .eq('id', 'client-doc-42')
    .select('*')
    .single();
  assert.equal(updated.data.id, 'client-doc-42');
  assert.equal(updated.data.name, 'Clainn modifié');

  await db.from('clients').delete().eq('id', 'client-doc-42');
  const remaining = await db.from('clients').select('*');
  assert.deepEqual(remaining.data, []);
});
