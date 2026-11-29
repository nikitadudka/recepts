import { createHash } from 'node:crypto';
import { openPostgres } from '../db/postgres.js';
import { createPhotoService, createSupabaseStorage, validatePhoto } from './photo-storage.js';

function legacyBytes(image) {
  const match = /^data:(image\/(?:jpeg|png|webp));base64,([A-Za-z0-9+/=\s]+)$/.exec(image);
  if (!match) throw new Error('Invalid legacy photograph.');
  const payload = match[2].replace(/\s+/g,'');
  const bytes = Buffer.from(payload,'base64');
  const canonical = bytes.toString('base64');
  if (payload !== canonical && payload !== canonical.replace(/=+$/,'')) throw new Error('Invalid Base64.');
  return {mime:match[1],bytes};
}

function photoId(sha256, namespace) {
  // Keep retries stable. A new namespace allows import after deliberate physical deletion.
  const value = createHash('sha256').update(namespace + ':' + sha256).digest('hex');
  return `${value.slice(0,8)}-${value.slice(8,12)}-8${value.slice(13,16)}-8${value.slice(17,20)}-${value.slice(20,32)}`;
}

async function main() {
  const args = process.argv.slice(2);
  let namespace = 'v1';
  if (args.at(-2) === '--namespace') {
    namespace = args.at(-1);
    args.splice(-2,2);
  }
  const usage = 'Use --dry-run, or --apply --expect-revision <number>, optionally followed by --namespace <name>.';
  if (!/^[a-zA-Z0-9_-]{1,32}$/.test(namespace)) throw new Error(usage);
  const [mode, revisionFlag, value, ...rest] = args;
  const apply = mode === '--apply' && revisionFlag === '--expect-revision' &&
    /^\d+$/.test(value ?? '') && Number.isSafeInteger(Number(value)) && !rest.length;
  const dryRun = (!mode || mode === '--dry-run') && !revisionFlag;
  if (!apply && !dryRun) throw new Error(usage);
  if (process.env.APP_MODE !== 'cloud') throw new Error('Set APP_MODE=cloud and an explicitly chosen BOOK_ID and DATABASE_URL.');
  if (apply && process.env.PHOTO_STORAGE !== 'supabase') throw new Error('Apply requires PHOTO_STORAGE=supabase.');

  const repository = await openPostgres(process.env);
  try {
    const {revision,recipes} = await repository.readLibrary();
    if (apply && Number(value) !== revision) throw new Error('Revision changed. Run dry-run again.');
    const candidates = new Map();
    let skipped = 0;
    for (const recipe of recipes) {
      if (typeof recipe.image !== 'string' || !recipe.image.startsWith('data:')) continue;
      try {
        const {mime,bytes} = legacyBytes(recipe.image);
        const {sha256} = await validatePhoto(bytes,mime);
        candidates.set(recipe.id,photoId(sha256,namespace));
      } catch {
        skipped++;
      }
    }
    console.log(JSON.stringify({mode:apply?'apply':'dry-run', revision, eligible:candidates.size, skipped}));
    if (!apply || !candidates.size) return;

    const photos = createPhotoService(repository,createSupabaseStorage(process.env),process.env.BOOK_ID.toLowerCase());
    const changes = [];
    const uploaded = new Set();
    for (const recipe of recipes) {
      const id = candidates.get(recipe.id);
      if (!id) {
        changes.push(recipe);
        continue;
      }
      if (!uploaded.has(id)) {
        const {mime,bytes} = legacyBytes(recipe.image);
        await photos.upload(id,bytes,mime);
        uploaded.add(id);
      }
      changes.push({...recipe,image:'photo:' + id});
    }

    const result = await repository.replaceLibrary(revision,changes);
    if (result.conflict) throw new Error('Revision changed. No recipe was changed. Review before retrying.');
    console.log(JSON.stringify({revision:result.revision, migrated:candidates.size, skipped}));
  } finally {
    await repository.close();
  }
}

try {
  await main();
} catch (error) {
  const supportedMessages = new Set([
    'Use --dry-run, or --apply --expect-revision <number>, optionally followed by --namespace <name>.',
    'Set APP_MODE=cloud and an explicitly chosen BOOK_ID and DATABASE_URL.',
    'Apply requires PHOTO_STORAGE=supabase.',
    'Revision changed. Run dry-run again.',
    'Revision changed. No recipe was changed. Review before retrying.'
  ]);
  console.error(supportedMessages.has(error.message) ? error.message :
    'Photo migration failed. Check PostgreSQL, private Storage and the selected book. Review the current revision before retrying.');
  process.exitCode = 1;
}
