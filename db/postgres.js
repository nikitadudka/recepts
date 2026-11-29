import { catalogChange, trialChange } from './shared.js';
import { assertSchema, createPool, DatabaseConfigError, getBookId, inTransaction, isConnectionFailure, schemaVersion } from './pg-connection.js';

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

const photoReference = /^photo:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
const photoColumns = 'id, object_key AS "objectKey", mime, byte_size AS "byteSize", sha256, state';

function photoMetadata(row) {
  return row ? { ...row, byteSize: Number(row.byteSize) } : null;
}

function requestError(status, message) {
  return Object.assign(new Error(message), { status });
}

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
    if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(await passwordHash() ?? '')) {
      throw new DatabaseConfigError('Initialize the configured PostgreSQL book with a valid password before starting the server.');
    }
  } catch (error) {
    await pool.end();
    throw error;
  }

  async function persistRecipes(client, recipes) {
    if (!recipes.length) return;
    const recipeIds = recipes.map(recipe => recipe.id);
    const photoIds = recipes.map(recipe => {
      if (!recipe.image?.startsWith('photo:')) return null;
      const match = recipe.image.match(photoReference);
      if (!match) throw requestError(400, 'Недействительная ссылка на фотографию.');
      return match[1];
    });
    const referenced = [...new Set(photoIds.filter(Boolean))];
    if (referenced.length) {
      const result = await client.query(`
        SELECT id FROM kroshka.photos WHERE book_id=$1 AND id=ANY($2::uuid[]) AND state='ready'
      `, [bookId, referenced]);
      if (result.rowCount !== referenced.length) throw requestError(400, 'Фотография недоступна для этой книги.');
    }
    await client.query(upsertRecipes, [
      bookId, recipeIds, recipes.map(recipe => JSON.stringify(recipe)),
      recipes.map(recipe => recipe.shelf ?? 'main'), recipes.map(recipe => recipe.catalogId ?? null)
    ]);
    await client.query(`
      UPDATE kroshka.recipes AS recipe SET photo_id=incoming.photo_id
      FROM unnest($2::text[], $3::uuid[]) AS incoming(id, photo_id)
      WHERE recipe.book_id=$1 AND recipe.id=incoming.id AND recipe.photo_id IS DISTINCT FROM incoming.photo_id
    `, [bookId, recipeIds, photoIds]);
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

  function writeLibrary(operation, sessionHash) {
    return transaction(async client => {
      const revision = await revisionFrom(client, true);
      if (sessionHash) {
        const {rowCount} = await client.query(
          'SELECT 1 FROM kroshka.sessions WHERE book_id=$1 AND token_hash=$2 AND expires_at > statement_timestamp()',
          [bookId,sessionHash]);
        if (!rowCount) throw requestError(401, 'Войдите в семейную книгу.');
      }
      return operation(client,revision);
    }, 'BEGIN ISOLATION LEVEL READ COMMITTED');
  }

  async function findPhoto(client, id) {
    const { rows } = await client.query(`SELECT ${photoColumns} FROM kroshka.photos WHERE book_id=$1 AND id=$2`, [bookId, id]);
    return photoMetadata(rows[0]);
  }

  return {
    async getPasswordHash() { return run(passwordHash); },
    async reserveLoginAttempt() {
      const {rowCount} = await query(`
        INSERT INTO kroshka.login_limits AS limits (book_id,attempt_count,window_ends_at)
        VALUES ($1,1,statement_timestamp() + interval '15 minutes')
        ON CONFLICT (book_id) DO UPDATE SET
          attempt_count=CASE WHEN limits.window_ends_at <= statement_timestamp() THEN 1 ELSE limits.attempt_count+1 END,
          window_ends_at=CASE WHEN limits.window_ends_at <= statement_timestamp() THEN excluded.window_ends_at ELSE limits.window_ends_at END
        WHERE limits.window_ends_at <= statement_timestamp() OR limits.attempt_count < 40
      `, [bookId]);
      return rowCount === 1;
    },
    async ready() {
      const { rows } = await pool.query({
        text: `SELECT (SELECT array_agg(version ORDER BY version) FROM kroshka.schema_migrations) = $2::int[]
          AND EXISTS (SELECT 1 FROM kroshka.books WHERE id=$1)
          AND EXISTS (SELECT 1 FROM kroshka.book_settings
            WHERE book_id=$1 AND key='password' AND value ~ '^[a-f0-9]{32}:[a-f0-9]{128}$') AS ready`,
        values: [bookId, Array.from({length:schemaVersion}, (_,index)=>index+1)], query_timeout: 1500
      });
      return rows[0]?.ready === true;
    },
    async findSession(hash, now) {
      const result = await query('SELECT 1 FROM kroshka.sessions WHERE book_id=$1 AND token_hash=$2 AND expires_at>$3',
        [bookId, hash, new Date(now)]);
      return result.rowCount === 1;
    },
    async createSession(hash, now, expires, expectedPasswordHash) {
      return transaction(async client => {
        // Password rotation takes FOR UPDATE on this row and revokes sessions atomically.
        await client.query('SELECT 1 FROM kroshka.books WHERE id=$1 FOR KEY SHARE', [bookId]);
        if (await passwordHash(client) !== expectedPasswordHash) return false;
        await client.query('DELETE FROM kroshka.sessions WHERE book_id=$1 AND expires_at<$2', [bookId, new Date(now)]);
        await client.query('INSERT INTO kroshka.sessions(token_hash,book_id,expires_at) VALUES ($1,$2,$3)',
          [hash, bookId, new Date(expires)]);
        return true;
      }, 'BEGIN ISOLATION LEVEL READ COMMITTED');
    },
    async deleteSession(hash) {
      await writeLibrary(client => client.query('DELETE FROM kroshka.sessions WHERE book_id=$1 AND token_hash=$2', [bookId, hash]));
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
    async replaceLibrary(expected, recipes, sessionHash) {
      return writeLibrary(async (client, revision) => {
        if (expected !== revision) return { conflict: true };
        await client.query('DELETE FROM kroshka.recipes WHERE book_id=$1 AND NOT (id = ANY($2::text[]))',
          [bookId, recipes.map(recipe => recipe.id)]);
        await persistRecipes(client, recipes);
        await setRevision(client, revision + 1);
        return { revision: revision + 1 };
      }, sessionHash);
    },
    async saveCatalogRecipe(original, destination, sessionHash) {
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
      }, sessionHash);
    },
    async updateTrial(id, promote, sessionHash) {
      return writeLibrary(async (client, revision) => {
        const { rows } = await client.query('SELECT content FROM kroshka.recipes WHERE book_id=$1 AND id=$2', [bookId, id]);
        const result = trialChange(rows[0]?.content, promote, revision);
        if (result.revision > revision) {
          if (promote) await persistRecipes(client, [result.recipe]);
          else await client.query('DELETE FROM kroshka.recipes WHERE book_id=$1 AND id=$2', [bookId, id]);
          await setRevision(client, result.revision);
        }
        return result;
      }, sessionHash);
    },
    async reservePhoto({ id, objectKey, mime, byteSize, sha256 }, sessionHash) {
      return writeLibrary(async client => {
        await client.query(`
          INSERT INTO kroshka.photos(book_id, id, object_key, mime, byte_size, sha256, state)
          VALUES ($1, $2, $3, $4, $5, $6, 'staged') ON CONFLICT DO NOTHING
        `, [bookId, id, objectKey, mime, byteSize, sha256]);
        const photo = await findPhoto(client, id);
        if (!photo || photo.objectKey !== objectKey || photo.mime !== mime ||
            photo.byteSize !== byteSize || photo.sha256 !== sha256 || !['staged', 'ready'].includes(photo.state)) {
          throw requestError(409, 'Этот идентификатор фотографии уже используется.');
        }
        return photo;
      }, sessionHash);
    },
    async markPhotoReady(id, sessionHash) {
      return writeLibrary(async client => {
        await client.query(`UPDATE kroshka.photos SET state='ready' WHERE book_id=$1 AND id=$2 AND state='staged'`, [bookId, id]);
        const photo = await findPhoto(client, id);
        if (photo?.state !== 'ready') throw requestError(409, 'Фотография больше недоступна.');
        return photo;
      }, sessionHash);
    },
    async getLinkedPhoto(id) {
      const { rows } = await query(`
        SELECT ${photoColumns} FROM kroshka.photos AS photo
        WHERE photo.book_id=$1 AND photo.id=$2 AND photo.state='ready'
          AND EXISTS (SELECT 1 FROM kroshka.recipes WHERE book_id=photo.book_id AND photo_id=photo.id)
      `, [bookId, id]);
      return photoMetadata(rows[0]);
    },
    async claimPhotoDeletion(id, sessionHash) {
      return writeLibrary(async client => {
        const photo = await findPhoto(client, id);
        if (!photo || photo.state === 'deleted') return null;
        if (photo.state === 'deleting') return photo;
        const linked = await client.query('SELECT 1 FROM kroshka.recipes WHERE book_id=$1 AND photo_id=$2 LIMIT 1', [bookId, id]);
        if (photo.state !== 'ready' || linked.rowCount) {
          throw requestError(409, 'Дождитесь завершения загрузки и удалите фото из всех рецептов.');
        }
        await client.query(`UPDATE kroshka.photos SET state='deleting' WHERE book_id=$1 AND id=$2`, [bookId, id]);
        return { ...photo, state: 'deleting' };
      }, sessionHash);
    },
    async finishPhotoDeletion(id) {
      // Reserve the old key permanently. A delayed competing delete must never target a new object.
      await writeLibrary(client => client.query(`UPDATE kroshka.photos SET state='deleted' WHERE book_id=$1 AND id=$2 AND state='deleting'`, [bookId, id]));
    },
    async close() { await pool.end(); }
  };
}
