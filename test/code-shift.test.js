'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { shiftCodesByIds } = require('../src/services/code-shift');

// Just enough of a pg pool for shiftCodesByIds: aliases, a codes table, audit rows.
function fakePool(initialCodes) {
  const codes = new Map(initialCodes.map((row) => [row.id, { category: row.category, status: row.status }]));
  const aliases = { '830': '830', '2320': '2320', '5k': '5150', '5150': '5150' };
  const audit = [];
  const client = {
    async query(sql, params = []) {
      if (/^(BEGIN|COMMIT|ROLLBACK)/.test(sql.trim())) return { rowCount: 0, rows: [] };
      if (/FROM category_aliases/.test(sql)) {
        const category = aliases[params[0]];
        return category ? { rowCount: 1, rows: [{ category }] } : { rowCount: 0, rows: [] };
      }
      if (/SELECT category, status FROM codes/.test(sql)) {
        const row = codes.get(params[0]);
        return row ? { rowCount: 1, rows: [{ category: row.category, status: row.status }] } : { rowCount: 0, rows: [] };
      }
      if (/UPDATE codes SET category/.test(sql)) {
        const [category, id] = params;
        codes.get(id).category = category;
        return { rowCount: 1, rows: [] };
      }
      if (/INSERT INTO audit_logs/.test(sql)) { audit.push(params); return { rowCount: 1, rows: [] }; }
      throw new Error(`unexpected query: ${sql}`);
    },
    release() {}
  };
  return { connect: async () => client, codes, audit };
}

test('moves only unused codes, skips used ones and missing ids, reports accurate counts', async () => {
  const pool = fakePool([
    { id: 1, category: '830', status: 'unused' },
    { id: 2, category: '830', status: 'unused' },
    { id: 3, category: '830', status: 'used' }
  ]);
  const result = await shiftCodesByIds(pool, '2320', ['1', '2', '3', '999']);
  assert.deepEqual(result, { category: '2320', moved: 2, skipped: 1, notFound: 1 });
  assert.equal(pool.codes.get(1).category, '2320');
  assert.equal(pool.codes.get(2).category, '2320');
  assert.equal(pool.codes.get(3).category, '830'); // untouched, was used
  assert.equal(pool.audit.length, 2);
  assert.deepEqual(pool.audit[0], ['2320', 1, 'Shifted from 830']);
});

test('resolves an alias to its canonical category', async () => {
  const pool = fakePool([{ id: 1, category: '830', status: 'unused' }]);
  const result = await shiftCodesByIds(pool, '5k', [1]);
  assert.equal(result.category, '5150');
  assert.equal(pool.codes.get(1).category, '5150');
});

test('rejects an unknown or inactive category and moves nothing', async () => {
  const pool = fakePool([{ id: 1, category: '830', status: 'unused' }]);
  await assert.rejects(() => shiftCodesByIds(pool, 'not-a-real-category', [1]), /not active/);
  assert.equal(pool.codes.get(1).category, '830');
  assert.equal(pool.audit.length, 0);
});

test('rejects when no ids are selected', async () => {
  const pool = fakePool([]);
  await assert.rejects(() => shiftCodesByIds(pool, '830', []), /Select at least one/);
  await assert.rejects(() => shiftCodesByIds(pool, '830', undefined), /Select at least one/);
});

test('a single selected checkbox arrives as a bare string, not an array, and still works', async () => {
  const pool = fakePool([{ id: 7, category: '830', status: 'unused' }]);
  const result = await shiftCodesByIds(pool, '2320', '7');
  assert.equal(result.moved, 1);
  assert.equal(pool.codes.get(7).category, '2320');
});
