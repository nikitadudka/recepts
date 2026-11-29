import { readFile } from 'node:fs/promises';
import { hashPassword } from './shared.js';
import { assertSchema, createPool, DatabaseConfigError, getBookId, inTransaction, schemaVersion } from './pg-connection.js';

const migrations = ['001_initial.sql', '002_recipe_photos.sql'];

async function migrate(pool) {
  if (migrations.length !== schemaVersion) throw new DatabaseConfigError('The migration list does not match the expected schema version.');
  return inTransaction(pool, 'BEGIN', async client => {
    await client.query('SELECT pg_advisory_xact_lock($1)', [1170257731]);
    await client.query(`
      CREATE SCHEMA IF NOT EXISTS kroshka;
      CREATE TABLE IF NOT EXISTS kroshka.schema_migrations (
        version integer PRIMARY KEY CHECK (version > 0),
        applied_at timestamptz NOT NULL DEFAULT now()
      )
    `);
    const { rows } = await client.query('SELECT version FROM kroshka.schema_migrations ORDER BY version');
    if (rows.length > schemaVersion || rows.some((row, index) => row.version !== index + 1)) {
      throw new DatabaseConfigError('Cannot apply migrations to an incompatible PostgreSQL schema.');
    }
    for (let index = rows.length; index < migrations.length; index++) {
      const sql = await readFile(new URL('migrations/' + migrations[index], import.meta.url), 'utf8');
      await client.query(sql);
      await client.query('INSERT INTO kroshka.schema_migrations(version) VALUES ($1)', [index + 1]);
    }
    return migrations.length - rows.length;
  });
}

async function initializeBook(pool, env) {
  const bookId = getBookId(env);
  const password = env.FAMILY_PASSWORD ?? '';
  if (password.length < 8 || password.length > 128) {
    throw new DatabaseConfigError('FAMILY_PASSWORD must contain 8 to 128 characters for init-book.');
  }
  const seeds = JSON.parse(await readFile(new URL('../recipes.seed.json', import.meta.url), 'utf8'));
  const passwordHash = hashPassword(password);

  return inTransaction(pool, 'BEGIN', async client => {
    await assertSchema(client);
    const result = await client.query(
      'INSERT INTO kroshka.books(id, revision) VALUES ($1,1) ON CONFLICT(id) DO NOTHING', [bookId]);
    if (!result.rowCount) return false;
    await client.query("INSERT INTO kroshka.book_settings(book_id,key,value) VALUES ($1,'password',$2)", [bookId, passwordHash]);
    for (const recipe of seeds) {
      await client.query('INSERT INTO kroshka.recipes(book_id,id,content,shelf,catalog_id) VALUES ($1,$2,$3,$4,$5)',
        [bookId, recipe.id, JSON.stringify(recipe), recipe.shelf ?? 'main', recipe.catalogId ?? null]);
    }
    return true;
  });
}

async function main() {
  const [command = 'migrate', ...args] = process.argv.slice(2);
  if (!['migrate', 'init-book'].includes(command) || args.length) {
    throw new DatabaseConfigError('Usage: node db/migrate.js [migrate|init-book]');
  }
  const pool = await createPool(process.env, 'MIGRATION_DATABASE_URL');
  try {
    const { rows: [identity] } = await pool.query('SELECT current_user AS role');
    if (identity.role !== 'kroshka_migrator') {
      throw new DatabaseConfigError('MIGRATION_DATABASE_URL must use the kroshka_migrator role.');
    }
    if (command === 'init-book') {
      console.log(await initializeBook(pool, process.env) ? 'Book initialized.' : 'Book already exists.');
    } else {
      console.log(`PostgreSQL schema v${schemaVersion}: ${await migrate(pool)} migration(s) applied.`);
    }
  } finally {
    await pool.end();
  }
}

try {
  await main();
} catch (error) {
  console.error(error instanceof DatabaseConfigError ? error.message
    : 'PostgreSQL operation failed. Check connectivity, TLS, available roles and schema permissions.');
  process.exitCode = 1;
}
