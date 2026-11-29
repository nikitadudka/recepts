import { assertSchema, createPool, getBookId, inTransaction } from '../db/pg-connection.js';

async function main() {
  if (process.argv[2] !== '--dry-run' || process.argv.length !== 3 || process.env.APP_MODE !== 'cloud') {
    throw new Error('Use APP_MODE=cloud node ops/photo-gc-dry-run.js --dry-run with the backup role.');
  }

  const bookId = getBookId(process.env);
  const pool = await createPool(process.env, 'BACKUP_DATABASE_URL');
  try {
    const inventory = await inTransaction(pool, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY', async client => {
      await assertSchema(client);
      const {rows: [database]} = await client.query(`
        SELECT current_user AS role, current_database() AS database,
          (SELECT revision::text FROM kroshka.books WHERE id=$1) AS revision,
          transaction_timestamp() AS observed_at
      `, [bookId]);
      if (database.role !== 'kroshka_backup' || !database.revision) {
        throw new Error('Expected the backup role and an existing book.');
      }
      const { rows } = await client.query(`
        SELECT photo.id, photo.state, photo.sha256, photo.byte_size::text AS bytes, photo.created_at
        FROM kroshka.photos AS photo
        WHERE photo.book_id=$1 AND photo.state IN ('ready','staged','deleting')
          AND NOT EXISTS (
            SELECT 1 FROM kroshka.recipes AS recipe
            WHERE recipe.book_id=photo.book_id AND recipe.photo_id=photo.id
          )
        ORDER BY photo.created_at, photo.id
      `, [bookId]);
      return {
        version: 1, mode: 'dry-run', bookId, database: database.database,
        observedAt: database.observed_at, revision: database.revision,
        objects: rows.map(({state, ...photo}) => ({
          ...photo, state,
          action: { ready: 'observe-unlinked', staged: 'hold-incomplete', deleting: 'reconcile-deletion' }[state]
        }))
      };
    });
    console.log(JSON.stringify(inventory, null, 2));
  } finally {
    await pool.end();
  }
}

try {
  await main();
} catch (error) {
  if (process.argv[2] !== '--dry-run' || process.env.APP_MODE !== 'cloud') {
    console.error('Usage: APP_MODE=cloud node ops/photo-gc-dry-run.js --dry-run');
  } else {
    console.error('Inventory failed. Check the backup role, TLS, schema and selected book.');
  }
  process.exitCode = 1;
}
