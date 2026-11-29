import { mkdir, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { createSupabaseStorage } from '../storage/photo-storage.js';
import { readPhotoManifest } from './photo-manifest.js';

async function main() {
  const [target] = process.argv.slice(2);
  if (!target || process.argv.length !== 3) throw new Error('Expected one backup directory.');
  const manifest = await readPhotoManifest(target);
  if (manifest.photos.length && process.env.PHOTO_STORAGE !== 'supabase') {
    throw new Error('A backup with object references requires PHOTO_STORAGE=supabase.');
  }

  const storage = manifest.photos.length ? createSupabaseStorage(process.env) : null;
  const directory = path.join(target, 'photos');
  await mkdir(directory, { mode: 0o700 });
  for (const photo of manifest.photos) {
    const bytes = await storage.read(photo);
    await writeFile(path.join(directory, photo.id), bytes, { flag: 'wx', mode: 0o600 });
  }
  if (storage) {
    manifest.sourceStorage = { origin: new URL(process.env.SUPABASE_URL).origin, bucket: process.env.SUPABASE_STORAGE_BUCKET };
    await writeFile(path.join(target, 'manifest.json'), JSON.stringify(manifest), { mode: 0o600 });
  }
  console.log(`Verified photograph objects: ${manifest.photos.length}.`);
}

try {
  await main();
} catch {
  console.error('Object backup failed. Check the manifest, private Storage configuration and object integrity.');
  process.exitCode = 1;
}
