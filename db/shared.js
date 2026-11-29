import { randomBytes, scryptSync } from 'node:crypto';

export function hashPassword(password) {
  const salt = randomBytes(16).toString('hex');
  return `${salt}:${scryptSync(password, salt, 64).toString('hex')}`;
}

export function catalogChange(original, destination, existing, revision) {
  if (existing) {
    if (existing.shelf === 'trial' && destination === 'main') {
      return {
        alreadySaved: false, moved: true,
        recipe: { ...existing, shelf: 'main', createdAt: Date.now() },
        revision: revision + 1
      };
    }
    return { alreadySaved: true, moved: false, recipe: existing, revision };
  }

  const recipe = {
    ...original, id: 'catalog-' + original.id, catalogId: original.id,
    shelf: destination, createdAt: Date.now()
  };
  delete recipe.catalogCategory;
  return { alreadySaved: false, recipe, revision: revision + 1 };
}

export function trialChange(recipe, promote, revision) {
  if (!recipe) return { missing: true };
  if (recipe.shelf !== 'trial') {
    return promote ? { moved: false, recipe, revision } : { conflict: true };
  }
  if (promote) recipe = { ...recipe, shelf: 'main', createdAt: Date.now() };
  return { moved: promote, recipe, revision: revision + 1 };
}
