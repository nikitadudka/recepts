import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { assertPhotoMime, maxPhotoBytes, photoIdPattern } from '../storage/photo-storage.js';

export async function readPhotoManifest(directory) {
  const manifest = JSON.parse(await readFile(path.join(directory, 'manifest.json'), 'utf8'));
  if (manifest.version !== 1 || !photoIdPattern.test(manifest.bookId) || !Array.isArray(manifest.photos)) {
    throw new Error('Invalid photo manifest.');
  }
  const known = new Set();
  for (const photo of manifest.photos) {
    assertPhotoMime(photo.mime);
    if (!photoIdPattern.test(photo.id) || known.has(photo.id) ||
        photo.objectKey !== manifest.bookId + '/' + photo.id || !/^[a-f0-9]{64}$/.test(photo.sha256) ||
        !Number.isSafeInteger(photo.byteSize) || photo.byteSize < 1 || photo.byteSize > maxPhotoBytes) {
      throw new Error('Invalid object metadata in photo manifest.');
    }
    known.add(photo.id);
  }
  return manifest;
}
