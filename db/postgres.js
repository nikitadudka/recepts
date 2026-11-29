import { catalogChange, trialChange } from './shared.js';
import { assertSchema, createPool, DatabaseConfigError, getBookId, inTransaction, isConnectionFailure } from './pg-connection.js';

const upsertRecipes = `
  INSERT INTO kroshka.recipes AS stored (book_id, id, content, shelf, catalog_id)
  SELECT $1, incoming.id, incoming.content::json, incoming.shelf, incoming.catalog_id
  FROM unnest($2::text[], $3::text[], $4::text[], $5::text[])
       WITH ORDINALITY AS incoming(id, content, shelf, catalog_id, position)
  ORDER BY incoming.position
  ON CONFLICT (book_id, id) DO UPDATE
  SET content=excluded.content, shelf=excluded.shelf, catalog_id=excluded.catalog_id
  WHERE stored.content::text <> excluded.content::text
`;

export async function openPostgres(env) {
  const bookId = getBookId(env);
  const pool = await createPool(env);

  async function passwordHash(client = pool) {
    const { rows } = await client.query(
      "SELECT value FROM kroshka.book_settings WHERE book_id=$1 AND key='password'", [bookId]);
    return rows[0]?.value;
  }

  async function revisionFrom(client, lock) {
    // The caller chooses from two statements, never from request input.
    const sql = lock ? 'SELECT revision FROM kroshka.books WHERE id=$1 FOR NO KEY UPDATE'
      : 'SELECT revision FROM kroshka.books WHERE id=$1';
    const { rows } = await client.query(sql, [bookId]);
    const revision = Number(rows[0]?.revision);
    if (!Number.isSafeInteger(revision) || revision < 1) {
      throw new DatabaseConfigError('The configured PostgreSQL book is missing or has an invalid revision.');
    }
    return revision;
  }

  try {
    const { rows: [identity] } = await pool.query('SELECT current_user AS role');
    if (identity.role !== 'kroshka_app') throw new DatabaseConfigError('DATABASE_URL must use the kroshka_app role.');
    await assertSchema(pool);
    await revisionFrom(pool, false);
    if (!await passwordHash()) throw new DatabaseConfigError('Initialize the configured PostgreSQL book before starting the server.');
  } catch (error) {
    await pool.end();
    throw error;
  }

  async function persistRecipes(client, recipes) {
    if (!recipes.length) return;
    await client.query(upsertRecipes, [
      bookId, recipes.map(recipe => recipe.id), recipes.map(recipe => JSON.stringify(recipe)),
      recipes.map(recipe => recipe.shelf ?? 'main'), recipes.map(recipe => recipe.catalogId ?? null)
    ]);
  }

  async function setRevision(client, revision) {
    await client.query('UPDATE kroshka.books SET revision=$2 WHERE id=$1', [bookId, revision]);
  }

  async function query(sql, params) {
    return run(() => pool.query(sql, params));
  }

  async function run(operation) {
    try {
      return await operation();
    } catch (error) {
      if (isConnectionFailure(error) || ['57014', '55P03', '53300'].includes(error.code)) {
        throw Object.assign(new Error('Хранилище временно недоступно. Проверьте подключение и повторите запрос.'), { status: 503 });
      }
      throw error;
    }
  }

  function transaction(operation, begin = 'BEGIN') {
    return run(() => inTransaction(pool, begin, operation));
  }

  function writeLibrary(operation) {
    return transaction(async client => operation(client, await revisionFrom(client, true)), 'BEGIN ISOLATION LEVEL READ COMMITTED');
  }

  return {
    async getPasswordHash() { return run(passwordHash); },
    async findSession(hash, now) {
      const result = await query('SELECT 1 FROM kroshka.sessions WHERE book_id=$1 AND token_hash=$2 AND expires_at>$3',
        [bookId, hash, new Date(now)]);
      return result.rowCount === 1;
    },
    async createSession(hash, now, expires) {
      return transaction(async client => {
        await client.query('DELETE FROM kroshka.sessions WHERE book_id=$1 AND expires_at<$2', [bookId, new Date(now)]);
        await client.query('INSERT INTO kroshka.sessions(token_hash,book_id,expires_at) VALUES ($1,$2,$3)',
          [hash, bookId, new Date(expires)]);
      });
    },
    async deleteSession(hash) {
      await query('DELETE FROM kroshka.sessions WHERE book_id=$1 AND token_hash=$2', [bookId, hash]);
    },
    async readLibrary(knownRevision) {
      return transaction(async client => {
        const revision = await revisionFrom(client, false);
        if (knownRevision === String(revision)) return { unchanged: true, revision };
        const { rows } = await client.query(
          'SELECT content FROM kroshka.recipes WHERE book_id=$1 ORDER BY sort_position', [bookId]);
        return { revision, recipes: rows.map(row => row.content) };
      }, 'BEGIN ISOLATION LEVEL REPEATABLE READ READ ONLY');
    },
    async replaceLibrary(expected, recipes) {
      return writeLibrary(async (client, revision) => {
        if (expected !== revision) return { conflict: true };
        await client.query('DELETE FROM kroshka.recipes WHERE book_id=$1 AND NOT (id = ANY($2::text[]))',
          [bookId, recipes.map(recipe => recipe.id)]);
        await persistRecipes(client, recipes);
        await setRevision(client, revision + 1);
        return { revision: revision + 1 };
      });
    },
    async saveCatalogRecipe(original, destination) {
      return writeLibrary(async (client, revision) => {
        const { rows } = await client.query(`
          SELECT content FROM kroshka.recipes
          WHERE book_id=$1 AND (catalog_id=$2 OR id=$3)
          ORDER BY sort_position LIMIT 1
        `, [bookId, original.id, 'catalog-' + original.id]);
        const result = catalogChange(original, destination, rows[0]?.content, revision);
        if (result.revision !== revision) {
          await persistRecipes(client, [result.recipe]);
          await setRevision(client, result.revision);
        }
        return result;
      });
    },
    async updateTrial(id, promote) {
      return writeLibrary(async (client, revision) => {
        const { rows } = await client.query('SELECT content FROM kroshka.recipes WHERE book_id=$1 AND id=$2', [bookId, id]);
        const result = trialChange(rows[0]?.content, promote, revision);
        if (result.revision > revision) {
          if (promote) await persistRecipes(client, [result.recipe]);
          else await client.query('DELETE FROM kroshka.recipes WHERE book_id=$1 AND id=$2', [bookId, id]);
          await setRevision(client, result.revision);
        }
        return result;
      });
    },
    async close() { await pool.end(); }
  };
}
