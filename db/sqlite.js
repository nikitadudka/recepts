import { mkdirSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { catalogChange, hashPassword, trialChange } from './shared.js';

const aliases = {
  'Сковородка': 'Жарить', 'Духовка': 'Запекать', 'Аэрогриль': 'В аэрогриле',
  'На пару': 'Готовить на пару', 'Кастрюля (варка)': 'Варить'
};

export async function openSqlite({ dataDir, familyPassword, catalog, catalogArt }) {
  mkdirSync(dataDir, { recursive: true, mode: 0o700 });
  const db = new DatabaseSync(path.join(dataDir, 'recipes.sqlite'));

  function transaction(operation) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = operation();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }

  const getSetting = key => db.prepare('SELECT value FROM settings WHERE key=?').get(key)?.value;
  const setSetting = (key, value) => db.prepare('INSERT OR REPLACE INTO settings VALUES (?,?)').run(key, String(value));
  const revision = () => Number(getSetting('revision'));
  const bumpRevision = value => setSetting('revision', value);
  const allRecipes = () => db.prepare('SELECT content FROM recipes ORDER BY rowid').all().map(row => JSON.parse(row.content));
  const saveRecipe = (recipe, put = db.prepare(`
    INSERT INTO recipes VALUES (?,?)
    ON CONFLICT(id) DO UPDATE SET content=excluded.content WHERE content<>excluded.content
  `)) => put.run(recipe.id, JSON.stringify(recipe));

  function upgradeRecipes(key, isApplied, upgrade) {
    transaction(() => {
      if (isApplied(getSetting(key))) return;
      let changed = false;
      for (const recipe of allRecipes()) {
        if (upgrade(recipe)) {
          saveRecipe(recipe);
          changed = true;
        }
      }
      if (changed) bumpRevision(revision() + 1);
      setSetting(key, '1');
    });
  }

  function setPasswordIfAbsent(hash) {
    return db.prepare('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO NOTHING').run('password', hash).changes === 1;
  }

  try {
    db.exec(`
      PRAGMA journal_mode=WAL;
      PRAGMA busy_timeout=5000;
      CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS sessions (token TEXT PRIMARY KEY, expires INTEGER NOT NULL);
      CREATE TABLE IF NOT EXISTS recipes (id TEXT PRIMARY KEY, content TEXT NOT NULL);
    `);
    if (!getSetting('revision')) {
      const seeds = JSON.parse(await readFile(new URL('../recipes.seed.json', import.meta.url), 'utf8'));
      transaction(() => {
        if (getSetting('revision')) return;
        const insert = db.prepare('INSERT INTO recipes VALUES (?,?)');
        for (const recipe of seeds) saveRecipe(recipe, insert);
        bumpRevision(1);
      });
    }
    if (familyPassword && !getSetting('password')) {
      if (familyPassword.length < 8) throw new Error('FAMILY_PASSWORD must contain at least 8 characters.');
      setPasswordIfAbsent(hashPassword(familyPassword));
    }

    if (Object.keys(catalogArt).length === catalog.length && getSetting('catalogArtVersion') !== '1') {
      upgradeRecipes('catalogArtVersion', value => value === '1', recipe => {
        if (!recipe.catalogId || recipe.image !== '' || !Object.hasOwn(catalogArt, recipe.catalogId)) return false;
        recipe.image = 'art:' + recipe.catalogId;
        return true;
      });
    }
    if (!getSetting('cookingActionsVersion')) {
      upgradeRecipes('cookingActionsVersion', Boolean, recipe => {
        if (!Array.isArray(recipe.cookingMethods)) return false;
        const methods = [...new Set(recipe.cookingMethods.map(method => aliases[method] || method))];
        if (JSON.stringify(methods) === JSON.stringify(recipe.cookingMethods)) return false;
        recipe.cookingMethods = methods;
        return true;
      });
    }
  } catch (error) {
    db.close();
    throw error;
  }

  return {
    async getPasswordHash() { return getSetting('password'); },
    async setPasswordIfAbsent(hash) { return setPasswordIfAbsent(hash); },
    async findSession(hash, now) {
      return !!db.prepare('SELECT token FROM sessions WHERE token=? AND expires>?').get(hash, now);
    },
    async createSession(hash, now, expires) {
      transaction(() => {
        db.prepare('DELETE FROM sessions WHERE expires<?').run(now);
        db.prepare('INSERT INTO sessions VALUES (?,?)').run(hash, expires);
      });
    },
    async deleteSession(hash) { db.prepare('DELETE FROM sessions WHERE token=?').run(hash); },
    async readLibrary(knownRevision) {
      // Local requests cannot interleave synchronous SQLite operations in this process.
      // A read transaction also keeps the snapshot consistent if another process writes.
      db.exec('BEGIN');
      try {
        const current = getSetting('revision');
        const result = knownRevision === current
          ? { unchanged: true, revision: Number(current) }
          : { revision: Number(current), recipes: allRecipes() };
        db.exec('COMMIT');
        return result;
      } catch (error) {
        db.exec('ROLLBACK');
        throw error;
      }
    },
    async replaceLibrary(expected, recipes) {
      return transaction(() => {
        if (expected !== revision()) return { conflict: true };
        const keep = new Set(recipes.map(recipe => recipe.id));
        const remove = db.prepare('DELETE FROM recipes WHERE id=?');
        for (const row of db.prepare('SELECT id FROM recipes').all()) {
          if (!keep.has(row.id)) remove.run(row.id);
        }
        const put = db.prepare(`
          INSERT INTO recipes VALUES (?,?)
          ON CONFLICT(id) DO UPDATE SET content=excluded.content WHERE content<>excluded.content
        `);
        for (const recipe of recipes) saveRecipe(recipe, put);
        bumpRevision(expected + 1);
        return { revision: expected + 1 };
      });
    },
    async saveCatalogRecipe(original, destination) {
      return transaction(() => {
        const current = revision();
        const existing = allRecipes().find(recipe => recipe.catalogId === original.id || recipe.id === 'catalog-' + original.id);
        const result = catalogChange(original, destination, existing, current);
        if (result.revision !== current) {
          saveRecipe(result.recipe);
          bumpRevision(result.revision);
        }
        return result;
      });
    },
    async updateTrial(id, promote) {
      return transaction(() => {
        const current = revision();
        const row = db.prepare('SELECT content FROM recipes WHERE id=?').get(id);
        const result = trialChange(row && JSON.parse(row.content), promote, current);
        if (result.revision > current) {
          if (promote) saveRecipe(result.recipe);
          else db.prepare('DELETE FROM recipes WHERE id=?').run(id);
          bumpRevision(result.revision);
        }
        return result;
      });
    },
    async close() { db.close(); }
  };
}
