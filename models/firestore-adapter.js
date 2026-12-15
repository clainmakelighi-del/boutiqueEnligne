function createFirestoreAdapter(firestore) {
  return {
    from(collectionName) {
      const collection = firestore.collection(collectionName);
      const filters = [];
      let ordering = null;
      let pageRange = null;
      let selectedColumns = null;
      let returningRequested = false;
      let countRequested = false;
      let operation = 'select';
      let writeData = null;
      let singleResult = false;

      const builder = {
        select(columns = '*', options = {}) {
          returningRequested = true;
          selectedColumns = columns === '*' ? null : columns.split(',').map(column => column.trim());
          countRequested = options && options.count === 'exact';
          if (operation === 'select') operation = 'select';
          return builder;
        },
        order(field, { ascending = true } = {}) {
          ordering = { field, direction: ascending ? 'asc' : 'desc' };
          return builder;
        },
        range(from, to) {
          pageRange = { from, to };
          return builder;
        },
        eq(field, value) {
          filters.push({ field, value });
          return builder;
        },
        update(data) {
          operation = 'update';
          writeData = data;
          return builder;
        },
        insert(data) {
          operation = 'insert';
          writeData = data;
          return builder;
        },
        upsert(data) {
          operation = 'upsert';
          writeData = data;
          return builder;
        },
        delete() {
          operation = 'delete';
          return builder;
        },
        single() {
          singleResult = true;
          return builder;
        },
        then(resolve, reject) {
          return execute().then(resolve, reject);
        }
      };

      async function execute() {
        try {
          let query = collection;
          const idFilters = filters.filter(filter => filter.field === 'id');
          const matchesIdFilters = document => {
            const row = document.data();
            const id = row.id === undefined ? document.id : row.id;
            return idFilters.every(filter => String(id) === String(filter.value));
          };
          for (const filter of filters) {
            if (filter.field !== 'id') query = query.where(filter.field, '==', filter.value);
          }
          if (ordering) query = query.orderBy(ordering.field, ordering.direction);

          if (operation === 'insert' || operation === 'upsert') {
            const inputRows = Array.isArray(writeData) ? writeData : [writeData];
            const savedRows = [];
            for (const row of inputRows) {
              const reference = row.id === undefined || row.id === null
                ? collection.doc()
                : collection.doc(String(row.id));
              const value = { ...row, id: row.id === undefined || row.id === null ? reference.id : row.id };
              await reference.set(value, operation === 'upsert' ? { merge: true } : undefined);
              savedRows.push(value);
            }
            const rows = selectedColumns ? projectRows(savedRows, selectedColumns) : savedRows;
            return { data: returningRequested ? asSingleOrList(rows, singleResult) : null, error: null };
          }

          if (operation === 'update' || operation === 'delete') {
            const snapshot = await query.get();
            const documents = idFilters.length
              ? snapshot.docs.filter(matchesIdFilters)
              : snapshot.docs;
            const changedRows = [];
            for (const document of documents) {
              if (operation === 'delete') {
                await document.ref.delete();
              } else {
                const row = { ...document.data(), ...writeData };
                await document.ref.set(row, { merge: true });
                changedRows.push({
                  ...row,
                  id: row.id === undefined ? document.id : row.id
                });
              }
            }
            return {
              data: returningRequested
                ? asSingleOrList(selectedColumns ? projectRows(changedRows, selectedColumns) : changedRows, singleResult)
                : null,
              error: null
            };
          }

          if (idFilters.length) {
            let documents = (await query.get()).docs.filter(matchesIdFilters);
            if (ordering) {
              documents = documents.sort((left, right) => {
                const leftValue = left.data()[ordering.field];
                const rightValue = right.data()[ordering.field];
                return (leftValue < rightValue ? -1 : leftValue > rightValue ? 1 : 0)
                  * (ordering.direction === 'desc' ? -1 : 1);
              });
            }
            const count = countRequested ? documents.length : undefined;
            if (pageRange) {
              documents = documents.slice(pageRange.from, pageRange.to + 1);
            }
            let rows = documents.map(document => {
              const row = document.data();
              return { ...row, id: row.id === undefined ? document.id : row.id };
            });
            if (selectedColumns) rows = projectRows(rows, selectedColumns);
            return { data: asSingleOrList(rows, singleResult), error: null, count };
          }

          let count;
          if (countRequested) {
            const result = await query.count().get();
            count = result.data().count;
          }
          if (pageRange) {
            query = query.offset(pageRange.from).limit(pageRange.to - pageRange.from + 1);
          }
          const snapshot = await query.get();
          let rows = snapshot.docs.map(document => {
            const row = document.data();
            return { ...row, id: row.id === undefined ? document.id : row.id };
          });
          if (selectedColumns) rows = projectRows(rows, selectedColumns);
          return { data: asSingleOrList(rows, singleResult), error: null, count };
        } catch (error) {
          return { data: null, error };
        }
      }

      return builder;
    }
  };
}

function projectRows(rows, columns) {
  return rows.map(row => Object.fromEntries(columns.filter(column => column in row).map(column => [column, row[column]])));
}

function asSingleOrList(rows, single) {
  return single ? rows[0] || null : rows;
}

module.exports = { createFirestoreAdapter };
