import { createHash } from 'node:crypto';
import sharp from 'sharp';

export const photoIdPattern = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
export const photoReferencePattern = /^photo:([0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12})$/;
// Include the longest MIME prefix when fitting a binary photo in the v1 JSON export.
export const maxPhotoBytes = 3 * Math.floor((3 * 1024 * 1024 - 'data:image/jpeg;base64,'.length) / 4);
export const photoSizeMessage = `Размер фотографии должен быть от 1 до ${maxPhotoBytes} байт.`;
const maxPhotoPixels = 4_194_304;
const imageFormats = new Map([['image/jpeg','jpeg'], ['image/png','png'], ['image/webp','webp']]);
const storageUnavailable = () => photoError(503, 'Хранилище фотографий временно недоступно. Попробуйте ещё раз.');

export function photoError(status, message) {
  return Object.assign(new Error(message), {status});
}

function digest(bytes) {
  return createHash('sha256').update(bytes).digest('hex');
}

export function assertPhotoMime(mime) {
  if (!imageFormats.has(mime)) throw photoError(415, 'Поддерживаются фотографии JPG, PNG и WebP.');
}

function signatureMatches(bytes, mime) {
  if (mime === 'image/jpeg') return bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff;
  if (mime === 'image/png') return bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex'));
  return bytes.subarray(0,4).toString() === 'RIFF' && bytes.subarray(8,12).toString() === 'WEBP';
}

function isStaticPng(bytes) {
  for (let offset = 8; offset + 12 <= bytes.length;) {
    const length = bytes.readUInt32BE(offset);
    const type = bytes.toString('ascii', offset + 4, offset + 8);
    offset += 12 + length;
    if (offset > bytes.length || ['acTL','fcTL','fdAT'].includes(type)) return false;
    if (type === 'IEND') return length === 0 && offset === bytes.length;
  }
  return false;
}

export async function validatePhoto(bytes, mime) {
  assertPhotoMime(mime);
  if (!bytes.length || bytes.length > maxPhotoBytes) throw photoError(413, photoSizeMessage);
  if (!signatureMatches(bytes, mime)) throw photoError(415, 'Содержимое фотографии не соответствует формату файла.');
  try {
    if (mime === 'image/png' && !isStaticPng(bytes)) throw new Error();
    const image = sharp(bytes, {failOn: 'warning', limitInputPixels: maxPhotoPixels});
    const {format, width, height, pages = 1} = await image.metadata();
    if (format !== imageFormats.get(mime) || !width || !height || width * height > maxPhotoPixels || pages !== 1) {
      throw new Error();
    }
    await image.raw().toBuffer();
  } catch {
    throw photoError(422, 'Не удалось прочитать изображение. Выберите статичную фотографию до 4 194 304 пикселей.');
  }
  return {mime, byteSize: bytes.length, sha256: digest(bytes)};
}

async function checkedBytes(response, photo) {
  if (!response.ok || !response.body) throw storageUnavailable();
  const chunks = [];
  let size = 0;
  for await (const chunk of response.body) {
    size += chunk.byteLength;
    if (size > photo.byteSize || size > maxPhotoBytes) throw storageUnavailable();
    chunks.push(chunk);
  }
  const bytes = Buffer.concat(chunks, size);
  if (size !== photo.byteSize || digest(bytes) !== photo.sha256) throw storageUnavailable();
  return bytes;
}

export function createSupabaseStorage(env) {
  let origin;
  try {
    const url = new URL(env.SUPABASE_URL);
    const hosted = url.protocol === 'https:' && url.hostname.endsWith('.supabase.co') && !url.port;
    const loopback = env.SUPABASE_STORAGE_ALLOW_HTTP_LOOPBACK === '1' && url.protocol === 'http:' &&
      ['127.0.0.1', '[::1]'].includes(url.hostname);
    if ((!hosted && !loopback) || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    origin = url.origin;
  } catch {
    throw new Error('SUPABASE_URL must use the HTTPS project origin or explicit HTTP loopback for tests.');
  }

  const bucket = env.SUPABASE_STORAGE_BUCKET ?? '';
  const key = env.SUPABASE_STORAGE_SECRET_KEY ?? '';
  const legacy = /^eyJ[\w-]+\.[\w-]+\.[\w-]+$/.test(key);
  const opaque = /^sb_secret_[\w-]+$/.test(key);
  if (!/^[a-z0-9][a-z0-9_-]{0,62}$/.test(bucket) || !key ||
      (origin.startsWith('https:') && !legacy && !opaque)) {
    throw new Error('Configure SUPABASE_STORAGE_BUCKET and SUPABASE_STORAGE_SECRET_KEY.');
  }
  const auth = legacy ? {apikey: key, Authorization: 'Bearer ' + key} : {apikey: key};
  const endpoint = origin + '/storage/v1';
  const encoded = photo => photo.objectKey.split('/').map(encodeURIComponent).join('/');

  function request(path, options = {}) {
    const timeout = AbortSignal.timeout(10_000);
    return fetch(endpoint + path, {
      ...options, headers: {...auth, ...options.headers}, redirect: 'error',
      signal: options.signal ? AbortSignal.any([options.signal,timeout]) : timeout
    });
  }

  async function assertPrivateBucket(signal) {
    const response = await request('/bucket/' + bucket, {signal});
    if (!response.ok) {
      await response.body?.cancel();
      throw storageUnavailable();
    }
    if ((await response.json()).public !== false) throw storageUnavailable();
  }

  async function readVerified(photo, signal) {
    return checkedBytes(await request('/object/authenticated/' + bucket + '/' + encoded(photo), {signal}), photo);
  }

  async function read(photo, signal) {
    try {
      await assertPrivateBucket(signal);
      return await readVerified(photo,signal);
    } catch {
      throw storageUnavailable();
    }
  }

  return {
    async put(photo, bytes) {
      try {
        await assertPrivateBucket();
        const response = await request('/object/' + bucket + '/' + encoded(photo), {
          method: 'POST', headers: {'Content-Type': photo.mime, 'Cache-Control': 'max-age=0', 'x-upsert': 'false'},
          body: bytes
        });
        // Existing keys can only be reused if their bytes match metadata.
        const acceptable = response.ok || [400,409].includes(response.status);
        await response.body?.cancel();
        if (!acceptable) throw storageUnavailable();
        await readVerified(photo);
      } catch {
        throw storageUnavailable();
      }
    },
    read,
    async remove(photo) {
      try {
        await assertPrivateBucket();
        const response = await request('/object/' + bucket, {
          method: 'DELETE', headers: {'Content-Type': 'application/json'},
          body: JSON.stringify({prefixes:[photo.objectKey]})
        });
        await response.body?.cancel();
        if (!response.ok) throw storageUnavailable();
      } catch {
        throw storageUnavailable();
      }
    }
  };
}

export function createPhotoService(repository, storage, bookId) {
  return {
    async upload(id, bytes, mime, sessionHash) {
      const metadata = await validatePhoto(bytes, mime);
      const stored = await repository.reservePhoto({id, objectKey: bookId + '/' + id, ...metadata},sessionHash);
      if (stored.state !== 'ready') {
        await storage.put(stored, bytes);
        await repository.markPhotoReady(id,sessionHash);
      } else {
        await storage.read(stored);
      }
      return {image: 'photo:' + id};
    },
    async download(id, signal) {
      const photo = await repository.getLinkedPhoto(id);
      if (!photo) throw photoError(404, 'Фотография не найдена.');
      return {mime: photo.mime, bytes: await storage.read(photo,signal)};
    },
    async remove(id, sessionHash) {
      const photo = await repository.claimPhotoDeletion(id,sessionHash);
      if (!photo) return;
      await storage.remove(photo);
      await repository.finishPhotoDeletion(id);
    }
  };
}
