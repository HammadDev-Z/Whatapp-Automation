'use strict';

const { normalizeCategory } = require('../utilities/normalization');

function parseIds(idsInput) {
  const list = Array.isArray(idsInput) ? idsInput : (idsInput === undefined || idsInput === null ? [] : [idsInput]);
  const ids = new Set();
  for (const raw of list) {
    const id = Number.parseInt(String(raw).trim(), 10);
    if (Number.isSafeInteger(id) && id > 0) ids.add(id);
  }
  return [...ids];
}

async function shiftCodesByIds(pool, categoryInput, idsInput) {
  const categoryAlias = normalizeCategory(categoryInput);
  if (!categoryAlias) throw new Error('Select a valid target category');
  const ids = parseIds(idsInput);
  if (!ids.length) throw new Error('Select at least one code to move');

  const client = await pool.connect();
  let moved = 0;
  let skipped = 0;
  let notFound = 0;

  try {
    await client.query('BEGIN');
    const categoryResult = await client.query(
      `SELECT a.category
       FROM category_aliases a
       JOIN code_categories c ON c.category=a.category
       WHERE a.alias=$1 AND c.active=TRUE`,
      [categoryAlias]
    );
    if (!categoryResult.rowCount) throw new Error('The selected category is not active');
    const category = categoryResult.rows[0].category;

    for (const id of ids) {
      const current = await client.query('SELECT category, status FROM codes WHERE id=$1 FOR UPDATE', [id]);
      if (!current.rowCount) { notFound += 1; continue; }
      const row = current.rows[0];
      if (row.status !== 'unused') { skipped += 1; continue; }
      await client.query('UPDATE codes SET category=$1 WHERE id=$2', [category, id]);
      await client.query(
        `INSERT INTO audit_logs(action,category,code_id,error_message)
         VALUES('code_category_shifted',$1,$2,$3)`,
        [category, id, `Shifted from ${row.category}`]
      );
      moved += 1;
    }
    await client.query('COMMIT');
    return { category, moved, skipped, notFound };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

module.exports = { shiftCodesByIds };
