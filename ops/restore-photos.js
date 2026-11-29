import { createHash } from 'node:crypto';
import { constants } from 'node:fs';
import { open, readdir } from 'node:fs/promises';
import path from 'node:path';
import { createSupabaseStorage } from '../storage/photo-storage.js';
import { readPhotoManifest } from './photo-manifest.js';

async function verifiedFile(directory, photo) {
  const handle = await open(path.join(directory, photo.id), constants.O_RDONLY | constants.O_NOFOLLOW);
  try {
    const info = await handle.stat();
    if (!info.isFile() || info.size !== photo.byteSize) throw new Error('Unexpected photo file.');
    const bytes = await handle.readFile();
    if (bytes.length !== photo.byteSize || createHash('sha256').update(bytes).digest('hex') !== photo.sha256) {
      throw new Error('Photo checksum mismatch.');
    }
    return bytes;
  } finally {
    await handle.close();
  }
}

async function main() {
  const [action, target, originFlag, origin, bucketFlag, bucket, ...extra] = process.argv.slice(2);
  const verify = action === '--verify' && !originFlag;
  const apply = action === '--apply' && originFlag === '--target-origin' && bucketFlag === '--target-bucket' &&
    !!origin && !!bucket && !extra.length;
  if ((!verify && !apply) || !target) {
    throw new Error('Expected --verify directory or --apply directory --target-origin URL --target-bucket BUCKET.');
  }
  const { photos, sourceStorage } = await readPhotoManifest(target);
  const directory = path.join(target, 'photos');
  const entries = await readdir(directory);
  const expected = new Set(photos.map(photo => photo.id));
  if (entries.length !== expected.size || entries.some(name => !expected.has(name))) {
    throw new Error('Photo files do not match the manifest.');
  }
  for (const photo of photos) await verifiedFile(directory, photo);
  if (verify || !photos.length) {
    console.log(`Verified photograph objects: ${photos.length}.`);
    return;
  }

  if (process.env.PHOTO_STORAGE !== 'supabase' || !sourceStorage?.origin ||
      origin !== new URL(process.env.SUPABASE_URL).origin || bucket !== process.env.SUPABASE_STORAGE_BUCKET ||
      origin === new URL(sourceStorage.origin).origin) {
    throw new Error('Expected an explicitly confirmed destination project separate from the backup source.');
  }
  const storage = createSupabaseStorage(process.env);
  for (const photo of photos) {
    await storage.put(photo, await verifiedFile(directory, photo));
  }
  console.log(`Restored and verified photograph objects: ${photos.length}.`);
}

try {
  await main();
} catch {
  console.error('Object recovery failed. Check arguments, manifest, local file integrity and the separate private destination project.');
  process.exitCode = 1;
}
