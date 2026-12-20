import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import os from 'node:os';
import { randomBytes, scrypt, scryptSync, timingSafeEqual, createHash } from 'node:crypto';
import { finished } from 'node:stream/promises';
import { promisify } from 'node:util';
import { gzip } from 'node:zlib';
import { hashPassword } from './db/shared.js';
import {catalog,catalogById,catalogCounts,catalogArt,randomCatalogRecipe,searchCatalogRecipes} from './catalog.js';

const root = path.dirname(fileURLToPath(import.meta.url));
const port = Number(process.env.PORT || 3847);
const mode = process.env.APP_MODE ?? 'local';
if (!['local', 'cloud'].includes(mode)) throw new Error('APP_MODE must be local or cloud.');
const cloud = mode === 'cloud';
const production = process.env.NODE_ENV === 'production';
let repository;
let photoService;
let photoStorage;
let activeUploads = 0;
let activeDownloads = 0;
let activeLogins = 0;
let activeLibraryWrite = false;
let stopping = false;
const photoMode = process.env.PHOTO_STORAGE ?? 'inline';
if (!['inline', 'supabase'].includes(photoMode) || (!cloud && photoMode === 'supabase')) {
  throw new Error('PHOTO_STORAGE must be inline, or supabase in APP_MODE=cloud.');
}
if (production && (!cloud || photoMode !== 'supabase' || !process.env.PUBLIC_URL || !process.env.PG_CA_FILE ||
    (process.env.PG_TLS ?? 'verify-full') !== 'verify-full' || process.env.SUPABASE_STORAGE_ALLOW_HTTP_LOOPBACK ||
    process.env.MIGRATION_DATABASE_URL || process.env.FAMILY_PASSWORD)) {
  throw new Error('Production requires cloud mode, HTTPS, verified PostgreSQL TLS with a CA file, and private Storage. Keep migration credentials outside the web process.');
}

let publicOrigin;
if (cloud && process.env.PUBLIC_URL) {
  try {
    const url = new URL(process.env.PUBLIC_URL);
    if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) throw new Error();
    publicOrigin = url.origin;
  } catch {
    throw new Error('PUBLIC_URL must be the canonical HTTPS origin.');
  }
}
const cookieName = publicOrigin ? '__Host-kroshka_session' : 'kroshka_session';
const derivePassword = promisify(scrypt);
const gzipAsync = promisify(gzip);
const gzipCache = new Map();
const compressibleExt = new Set(['.html','.css','.js','.svg','.webmanifest','.txt']);
const mime={'.html':'text/html; charset=utf-8','.css':'text/css; charset=utf-8','.js':'text/javascript; charset=utf-8','.png':'image/png','.webp':'image/webp','.svg':'image/svg+xml','.ttf':'font/ttf','.txt':'text/plain; charset=utf-8','.webmanifest':'application/manifest+json'};
const sampleNames=new Set(['hero','soup','toast','bowl','oats','salad','salmon','cutlets','curd']);
const catalogSheetFiles=new Set(Object.values(catalogArt).map(item=>'assets/catalog-sheets/'+item.sheet+'.webp'));
const publicFiles=new Set(['index.html','style.css','app.js','theme.js','winter-snow.js','glass-select.js','halloween.css','catalog.css','polish.css','winter.css','editor.css','kitchen.css','kitchen.js','assets/halloween-hero.png','assets/winter-hero.webp','manifest.webmanifest','sw.js','offline.html','assets/family-cat-cozy.png','assets/family-cat-cozy.webp','assets/cat-tail-motion.svg','assets/cat-paw-motion.svg','assets/lora-Lora-Italic[wght].ttf','assets/lora-OFL.txt','assets/icon.svg','assets/icon-192.png','assets/icon-512.png','assets/food-grid.png','assets/golostext-GolosText[wght].ttf','assets/manrope-Manrope[wght].ttf','assets/golostext-OFL.txt','assets/manrope-OFL.txt',...[...sampleNames].map(name=>'assets/recipes/'+name+'.webp')]);
const limits = new Map();
function json(res,status,data) { res.writeHead(status,{'Content-Type':'application/json; charset=utf-8','Cache-Control':'no-store'}); res.end(JSON.stringify(data)); }
function isLocal(req) { return ['127.0.0.1','::1','::ffff:127.0.0.1'].includes(req.socket.remoteAddress); }
function setupAllowed(req) { return !cloud && isLocal(req) && /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/.test(req.headers.host || ''); }
function sessionHash(req) {
  const prefix = cookieName + '=';
  const token=(req.headers.cookie || '').split(';').map(c=>c.trim()).find(c=>c.startsWith(prefix))?.slice(prefix.length);
  return token && /^[a-f0-9]{64}$/.test(token) ? createHash('sha256').update(token).digest('hex') : null;
}
function cookie(res,token,clear=false) { res.setHeader('Set-Cookie',`${cookieName}=${token}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${clear?0:2592000}${cloud || process.env.PUBLIC_URL?.startsWith('https:') ? '; Secure' : ''}`); }
async function login(res,passwordHash) {
  const token=randomBytes(32).toString('hex');
  const now=Date.now();
  const created = await repository.createSession(createHash('sha256').update(token).digest('hex'),now,now+2592000000,passwordHash);
  if (created === false) return json(res,401,{error:'Пароль изменился. Войдите заново.'});
  cookie(res,token); json(res,200,{authenticated:true});
}
function jsonContentType(value='') {
  const [type,...parameters]=value.split(';').map(part=>part.trim().toLowerCase());
  return type==='application/json' && parameters.every(part=>!/^charset\s*(?:=|$)/.test(part) || /^charset\s*=\s*(?:utf-8|"utf-8")$/.test(part));
}
function body(req,max=64*1024*1024,allowEmpty=false,raw=false,bounded=raw) {
  return new Promise((resolve,reject)=>{
    let length=0,failed=false; const chunks=[];
    const deadline = bounded ? setTimeout(() => fail(408,'Запрос прерван по таймауту.'), 15000) : undefined;
    const fail=(status,message)=>{
      if(failed)return;
      clearTimeout(deadline);
      failed=true;chunks.length=0;
      const error=new Error(message);error.status=status;reject(error);
    };
    // Keep draining an oversized request so the client can receive the JSON 413.
    // Breaking an async iterator would destroy the socket before the response.
    req.on('data',chunk=>{
      if(failed)return;
      length+=chunk.length;
      if(length>max)return fail(413,'Слишком большой запрос. Уменьшите размер фотографий.');
      chunks.push(chunk);
    });
    req.on('end',()=>{
      clearTimeout(deadline);
      if(failed)return;
      if(raw)return resolve(Buffer.concat(chunks,length));
      if(!length && allowEmpty)return resolve({});
      let input;
      try { input=JSON.parse(new TextDecoder('utf-8',{fatal:true}).decode(Buffer.concat(chunks))); }
      catch { return fail(400,'Не удалось прочитать JSON. Проверьте данные запроса.'); }
      if(input===null || typeof input!=='object' || Array.isArray(input))return fail(400,'Ожидается объект JSON. Данные не изменены.');
      resolve(input);
    });
    req.on('error',()=>fail(400,'Не удалось прочитать запрос. Данные не изменены.'));
    req.on('aborted',()=>fail(400,'Запрос прерван. Данные не изменены.'));
  });
}
const photoReference = /^photo:[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/;
function validRecipe(r, allowStoredPhoto = false) {
  if (!r || typeof r!=='object' || typeof r.id!=='string' || !/^[\w-]{1,100}$/.test(r.id) || typeof r.title!=='string' || !r.title.trim() || r.title.length>100 || typeof r.instructions!=='string' || !r.instructions.trim() || r.instructions.length>15000) return false;
  if (r.cookingMethods!==undefined && (!Array.isArray(r.cookingMethods) || r.cookingMethods.length>12 || r.cookingMethods.some(method=>!['Варить', 'Жарить', 'Запекать', 'Тушить', 'Готовить на пару', 'В аэрогриле', 'Без нагрева', 'Сковородка', 'Духовка', 'Аэрогриль', 'На пару', 'Кастрюля (варка)'].includes(method)) || new Set(r.cookingMethods).size!==r.cookingMethods.length)) return false;
  if (r.equipment!==undefined && (!Array.isArray(r.equipment)||r.equipment.length>6||r.equipment.some(item=>!['Блендер', 'Венчик', 'Миксер', 'Тёрка', 'Сито', 'Кухонные весы'].includes(item))||new Set(r.equipment).size!==r.equipment.length)) return false;
  if (r.isPreparation!==undefined && typeof r.isPreparation!=='boolean') return false;
  if (r.shelf!==undefined && !['main','trial'].includes(r.shelf)) return false;
  if (r.catalogId!==undefined && (typeof r.catalogId!=='string' || !/^[\w-]{1,80}$/.test(r.catalogId))) return false;
  if (r.recipeKind!==undefined && !['dish','mocktail','cocktail'].includes(r.recipeKind)) return false;
  if (r.sourceTitle!==undefined && (typeof r.sourceTitle!=='string' || r.sourceTitle.length>200)) return false;
  if (r.sourceUrl!==undefined && (typeof r.sourceUrl!=='string' || r.sourceUrl.length>1000 || !/^https?:\/\//.test(r.sourceUrl))) return false;
  if (r.steps!==undefined && (!Array.isArray(r.steps) || !r.steps.length || r.steps.length>100 || r.steps.some(step=>typeof step!=='string'||!step.trim()) || r.steps.join('\n')!==r.instructions)) return false;
  if (!Number.isInteger(r.time) || r.time<1 || r.time>2880 || !Number.isInteger(r.servings) || r.servings<1 || r.servings>100 || !Number.isFinite(r.createdAt) || typeof r.favorite!=='boolean') return false;
  if (!['Завтрак','Обед','Ужин','Перекус','Напиток'].includes(r.meal) || !['Лёгкое','Полноценное'].includes(r.size) || !['Белковое','Углеводное','Жирное','Не указан'].includes(r.macro) || !['Без мяса','С мясом'].includes(r.meat)) return false;
  if (!Array.isArray(r.ingredients) || !r.ingredients.length || r.ingredients.length>100 || r.ingredients.some(i=>!i || typeof i.name!=='string' || !i.name.trim() || i.name.length>100 || !['г','мл','шт','ч. л.','ст. л.','стакан','зубчик','пучок','щепотка','головка','банка','пакетик','упаковка','пачка','горсть','веточка','ломтик','стебель','капля','по вкусу'].includes(i.unit) || (i.unit!=='по вкусу' && (!Number.isFinite(Number(i.amount)) || Number(i.amount)<=0 || Number(i.amount)>100000)))) return false;
  for (const key of ['protein','fat','carbs','calories']) if (r[key]!==null && (typeof r[key]!=='number' || !Number.isFinite(r[key]) || r[key]<0 || r[key]>(key==='calories'?1000:100))) return false;
  if (typeof r.image!=='string' || r.image.length>3*1024*1024 || (r.image!=='' && !(r.image.startsWith('art:')&&Object.hasOwn(catalogArt,r.image.slice(4))) && !(r.image.startsWith('sample:') && sampleNames.has(r.image.slice(7))) && !(allowStoredPhoto && photoReference.test(r.image)) && !/^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=\s]+$/.test(r.image))) return false;
  return true;
}
if (!catalog.every(recipe=>validRecipe(recipe))) throw new Error('Invalid built-in catalog recipe: '+catalog.find(r=>!validRecipe(r))?.id);
if (photoMode === 'supabase') {
  photoStorage = await import('./storage/photo-storage.js');
  if (!publicOrigin && (process.env.SUPABASE_STORAGE_ALLOW_HTTP_LOOPBACK !== '1' ||
      !/^http:\/\/(?:127\.0\.0\.1|\[::1\])(?:[:/]|$)/.test(process.env.SUPABASE_URL ?? ''))) {
    throw new Error('PUBLIC_URL must be the HTTPS origin when using Supabase photo storage.');
  }
}
if (cloud) {
  const { openPostgres } = await import('./db/postgres.js');
  const { DatabaseConfigError } = await import('./db/pg-connection.js');
  try {
    repository = await openPostgres(process.env);
  } catch (error) {
    console.error(error instanceof DatabaseConfigError ? error.message :
      'PostgreSQL startup failed. Check connectivity, TLS and migration status.');
    process.exit(1);
  }
  if (photoStorage) {
    try {
      photoService = photoStorage.createPhotoService(repository, photoStorage.createSupabaseStorage(process.env), process.env.BOOK_ID.toLowerCase());
    } catch (error) {
      await repository.close();
      throw error;
    }
  }
} else {
  const { openSqlite } = await import('./db/sqlite.js');
  repository = await openSqlite({
    dataDir: path.resolve(process.env.DATA_DIR || path.join(root,'data')),
    familyPassword: process.env.FAMILY_PASSWORD, catalog, catalogArt
  });
}

async function handlePhoto(req, res, id) {
  const hash = sessionHash(req);
  if (!hash || !await repository.findSession(hash, Date.now())) return json(res,401,{error:'Войдите в семейную книгу.'});
  if (!photoService) return json(res,503,{error:'Хранилище фотографий недоступно.'});
  if (!photoStorage.photoIdPattern.test(id)) return json(res,404,{error:'Фотография не найдена.'});
  if (req.method === 'GET') {
    if (activeDownloads >= 12) return json(res,429,{error:'Слишком много запросов фотографий. Попробуйте ещё раз.'});
    activeDownloads++;
    const controller = new AbortController();
    const abort = () => controller.abort();
    res.once('close',abort);
    try {
      const {mime,bytes} = await photoService.download(id,controller.signal);
      if (res.destroyed) return;
      if (!await repository.findSession(hash,Date.now())) return json(res,401,{error:'Войдите в семейную книгу.'});
      res.writeHead(200,{'Content-Type':mime, 'Content-Length':bytes.length, 'Cache-Control':'private, no-store',
        'Cross-Origin-Resource-Policy':'same-origin'});
      const deadline = setTimeout(() => res.destroy(),15000);
      try {
        const sent = finished(res,{cleanup:true});
        res.end(bytes);
        await sent;
        return;
      } finally {
        clearTimeout(deadline);
      }
    } finally {
      res.off('close',abort);
      activeDownloads--;
    }
  }
  if (!['PUT','DELETE'].includes(req.method)) return json(res,405,{error:'Метод не поддерживается.'});
  const origin = req.headers.origin;
  const loopback = isLocal(req) && ['127.0.0.1','[::1]'].some(host => origin === 'http://' + host + ':' + req.socket.localPort);
  if (publicOrigin ? origin !== publicOrigin : !loopback) return json(res,403,{error:'Запрос с другого сайта запрещён.'});
  if (req.method === 'DELETE') {
    await photoService.remove(id,hash);
    return json(res,200,{ok:true});
  }
  const mime = req.headers['content-type'];
  photoStorage.assertPhotoMime(mime);
  if (Number(req.headers['content-length']) > photoStorage.maxPhotoBytes) {
    req.resume();
    return json(res,413,{error:photoStorage.photoSizeMessage});
  }
  if (activeUploads >= 4) return json(res,429,{error:'Слишком много загрузок. Попробуйте ещё раз.'});
  activeUploads++;
  try {
    const bytes = await body(req,photoStorage.maxPhotoBytes,false,true);
    if (!await repository.findSession(hash,Date.now())) return json(res,401,{error:'Войдите в семейную книгу.'});
    return json(res,200,await photoService.upload(id,bytes,mime,hash));
  } finally {
    activeUploads--;
  }
}

let readinessProbe;
let readinessCache;
async function isReady() {
  if (stopping || !cloud) return !stopping;
  if (readinessCache && Date.now() < readinessCache.expires) return readinessCache.ready;
  readinessProbe ??= repository.ready().catch(()=>false).then(ready => {
    readinessCache = {ready,expires:Date.now()+2000};
    return ready;
  }).finally(()=>{readinessProbe=undefined;});
  let deadline;
  try {
    return await Promise.race([readinessProbe,new Promise(resolve=>{deadline=setTimeout(()=>resolve(false),3500);})]);
  } finally {
    clearTimeout(deadline);
  }
}

async function cloudLogin(req,res) {
  const input = await body(req,4096,false,false,true);
  if (activeLogins >= 2) {
    res.setHeader('Retry-After','2');
    return json(res,429,{error:'Слишком много одновременных запросов. Попробуйте ещё раз.'});
  }
  activeLogins++;
  try {
    if (!await repository.reserveLoginAttempt()) {
      res.setHeader('Retry-After','900');
      return json(res,429,{error:'Слишком много попыток. Попробуйте через 15 минут.'});
    }
    const passwordHash = await repository.getPasswordHash();
    if (!/^[a-f0-9]{32}:[a-f0-9]{128}$/.test(passwordHash ?? '') || typeof input.password !== 'string' || input.password.length > 128) {
      return json(res,401,{error:'Неверный пароль.'});
    }
    const [salt,expected] = passwordHash.split(':');
    if (!timingSafeEqual(await derivePassword(input.password,salt,64),Buffer.from(expected,'hex'))) {
      return json(res,401,{error:'Неверный пароль.'});
    }
    return await login(res,passwordHash);
  } finally {
    activeLogins--;
  }
}

const server=http.createServer(async(req,res)=>{
  res.setHeader('X-Content-Type-Options','nosniff'); res.setHeader('Referrer-Policy','same-origin'); res.setHeader('X-Frame-Options','DENY');
  if (production) res.setHeader('Strict-Transport-Security','max-age=31536000');
  try {
    const url=new URL(req.url,'http://localhost');
    if (url.pathname==='/healthz' && req.method==='GET') return json(res,200,{app:'kroshka',version:2});
    if (url.pathname==='/readyz' && req.method==='GET') {
      const ready = await isReady() && !stopping;
      return json(res,ready?200:503,{ready});
    }
    if (cloud && url.pathname.startsWith('/api/photos/')) return await handlePhoto(req,res,url.pathname.slice('/api/photos/'.length));
    if (url.pathname.startsWith('/api/')) {
      if (!['GET','HEAD'].includes(req.method)) {
        if (publicOrigin) {
          if (req.headers.origin !== publicOrigin) return json(res,403,{error:'Запрос с другого сайта запрещён.'});
        } else {
          let origin; try { origin=req.headers.origin ? new URL(req.headers.origin).host : null; } catch { return json(res,403,{error:'Недопустимый источник запроса.'}); }
          if (origin && origin!==req.headers.host && req.headers.origin!==process.env.PUBLIC_URL) return json(res,403,{error:'Запрос с другого сайта запрещён.'});
        }
        if (!jsonContentType(req.headers['content-type'])) return json(res,415,{error:'Ожидаются данные application/json в кодировке UTF-8.'});
      }
      const hash = sessionHash(req);
      if (url.pathname==='/api/session' && req.method==='GET') {
        const authenticated = hash !== null && await repository.findSession(hash, Date.now());
        return json(res,200,{authenticated,needsSetup:!await repository.getPasswordHash(),canSetup:setupAllowed(req),
          ...(cloud ? {mode:'cloud'} : {}),
          ...(photoService ? {photosEnabled:true} : {})});
      }
      if (url.pathname==='/api/setup' && req.method==='POST') {
        if (cloud) return json(res,403,{error:'Первичная настройка через сайт отключена.'});
        if (await repository.getPasswordHash()) return json(res,409,{error:'Пароль уже задан. Войдите в книгу.'});
        if (!setupAllowed(req)) return json(res,403,{error:'Для первого запуска откройте книгу на самом Mac через localhost.'});
        const input=await body(req,4096);
        if (typeof input.password!=='string' || input.password.length<8 || input.password.length>128) return json(res,400,{error:'Придумайте пароль от 8 до 128 символов.'});
        // Recheck after the asynchronous body read, before changing shared state.
        if (await repository.getPasswordHash() || !await repository.setPasswordIfAbsent(hashPassword(input.password))) {
          return json(res,409,{error:'Пароль уже задан. Войдите в книгу.'});
        }
        return await login(res);
      }
      if (url.pathname==='/api/login' && req.method==='POST') {
        if (cloud) return await cloudLogin(req,res);
        const address=req.socket.remoteAddress; const now=Date.now();
        if (limits.size>1000) for (const [key,value] of limits) if (now-value.since>900000) limits.delete(key);
        let count=limits.get(address); if (!count || now-count.since>900000) { count={since:now,attempts:0}; limits.set(address,count); }
        if (++count.attempts>20) return json(res,429,{error:'Слишком много попыток. Попробуйте через 15 минут.'});
        const input=await body(req,4096); const passwordHash=await repository.getPasswordHash();
        if (!passwordHash || typeof input.password!=='string' || input.password.length>128) return json(res,401,{error:'Неверный пароль.'});
        const [salt,expected]=passwordHash.split(':');
        if (!timingSafeEqual(scryptSync(input.password,salt,64),Buffer.from(expected,'hex'))) return json(res,401,{error:'Неверный пароль.'});
        await login(res); limits.delete(address); return;
      }
      if (!hash || !await repository.findSession(hash, Date.now())) return json(res,401,{error:'Войдите в семейную книгу.'});
      if (url.pathname==='/api/logout' && req.method==='POST') {
        await body(req,4096,true,false,cloud);
        await repository.deleteSession(hash);
        cookie(res,'',true); return json(res,200,{ok:true});
      }
      if (url.pathname==='/api/catalog/art' && req.method==='GET') return json(res,200,{images:catalogArt});
      if (url.pathname==='/api/catalog' && req.method==='GET') return json(res,200,{total:catalog.length,counts:catalogCounts});
      if (url.pathname==='/api/catalog/random' && req.method==='GET') {
        const kind=url.searchParams.get('kind')||'',query=url.searchParams.get('q')||'';
        const excluded=(url.searchParams.get('exclude')||'').split(',').filter(Boolean);
        if (!['','dish','mocktail','cocktail'].includes(kind) || query.length>150 || excluded.length>100 || excluded.some(id=>!/^[\w-]{1,80}$/.test(id))) return json(res,400,{error:'Проверьте поиск и раздел каталога.'});
        return json(res,200,randomCatalogRecipe({query,kind,excluded}));
      }
      if (url.pathname==='/api/catalog/search' && req.method==='GET') {
        const kind=url.searchParams.get('kind')||'',query=url.searchParams.get('q')||'';
        const rawLimit=url.searchParams.get('limit'),rawOffset=url.searchParams.get('offset');
        if (rawLimit!==null && !/^\d+$/.test(rawLimit) || rawOffset!==null && !/^\d+$/.test(rawOffset)) return json(res,400,{error:'Проверьте поиск и раздел каталога.'});
        const limit=rawLimit===null?24:Number(rawLimit),offset=rawOffset===null?0:Number(rawOffset);
        if (!['','dish','mocktail','cocktail'].includes(kind) || query.length>150 || !Number.isInteger(limit) || limit<1 || limit>60 || !Number.isInteger(offset) || offset<0 || offset>10000) return json(res,400,{error:'Проверьте поиск и раздел каталога.'});
        return json(res,200,searchCatalogRecipes({query,kind,limit,offset}));
      }
      const catalogItem=url.pathname.match(/^\/api\/catalog\/([\w-]{1,80})$/);
      if (catalogItem && req.method==='GET') {
        const original=catalogById.get(catalogItem[1]);
        if (!original) return json(res,404,{error:'Такого рецепта в каталоге нет.'});
        return json(res,200,{recipe:original});
      }
      const catalogSave=url.pathname.match(/^\/api\/catalog\/([\w-]{1,80})\/save$/);
      if (catalogSave && req.method==='POST') {
        const original=catalogById.get(catalogSave[1]);
        if (!original) return json(res,404,{error:'Такого рецепта в каталоге нет.'});
        const input=await body(req,4096,false,false,cloud);
        const destination=input.destination??'main';
        if(!['main','trial'].includes(destination))return json(res,400,{error:'Выберите книгу рецептов или блюда на пробу.'});
        const result=await repository.saveCatalogRecipe(original,destination,hash);
        return json(res,result.alreadySaved || result.moved ? 200 : 201,result);
      }
      const trialAction=url.pathname.match(/^\/api\/trials\/([\w-]{1,100})(\/promote)?$/);
      if(trialAction&&((trialAction[2]&&req.method==='POST')||(!trialAction[2]&&req.method==='DELETE'))){
        await body(req,4096,false,false,cloud);
        const result=await repository.updateTrial(trialAction[1],Boolean(trialAction[2]),hash);
        if (result.missing) return json(res,404,{error:'Рецепт уже удалён на другом устройстве.'});
        if (result.conflict) return json(res,409,{error:'Рецепт уже перенесён в основную книгу. Он не удалён.'});
        return json(res,200,result);
      }
      if (url.pathname==='/api/library' && req.method==='GET') {
        return json(res,200,await repository.readLibrary(url.searchParams.get('revision')));
      }
      if (url.pathname==='/api/library' && req.method==='PUT') {
        if (production && activeLibraryWrite) return json(res,429,{error:'Книга уже сохраняется. Повторите запрос.'});
        if (production) activeLibraryWrite = true;
        try {
          const input=await body(req,undefined,false,false,cloud);
          if (!Number.isInteger(input.revision) || !Array.isArray(input.recipes) || input.recipes.length>10000 || !input.recipes.every(recipe=>validRecipe(recipe,cloud)) || new Set(input.recipes.map(r=>r.id)).size!==input.recipes.length) return json(res,400,{error:'Проверьте название, ингредиенты, шаги, способы приготовления и числовые значения рецептов.'});
          const result=await repository.replaceLibrary(input.revision,input.recipes,hash);
          if (result.conflict) return json(res,409,{error:'Книгу уже изменили на другом устройстве. Мы загрузили обновления; проверьте рецепт и сохраните ещё раз.'});
          return json(res,200,result);
        } finally {
          if (production) activeLibraryWrite = false;
        }
      }
      if (url.pathname==='/api/connection' && req.method==='GET') {
        if (publicOrigin) return json(res,200,{urls:[publicOrigin]});
        const urls=[]; const host=process.env.KROSHKA_HOSTNAME;
        if (host && /^[a-zA-Z0-9-]+\.local$/.test(host)) urls.push(`http://${host}:${port}`);
        for (const entries of Object.values(os.networkInterfaces())) for (const entry of entries || []) if (entry.family==='IPv4' && !entry.internal && /^(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.)/.test(entry.address)) urls.push(`http://${entry.address}:${port}`);
        return json(res,200,{urls:[...new Set(urls)]});
      }
      return json(res,404,{error:'Такой функции нет.'});
    }
    if (!['GET','HEAD'].includes(req.method)) return json(res,405,{error:'Метод не поддерживается.'});
    let name; try { name=decodeURIComponent(url.pathname==='/'?'index.html':url.pathname.slice(1)); } catch { return json(res,400,{error:'Некорректный путь.'}); }
    if (!publicFiles.has(name) && !catalogSheetFiles.has(name)) return json(res,404,{error:'Страница не найдена.'});
    const ext=path.extname(name);
    const content=await readFile(path.join(root,name));
    const isAsset=name.startsWith('assets/');
    const versioned=url.searchParams.has('v') && (ext==='.css' || ext==='.js');
    const cacheHeader=(name==='sw.js' || name==='index.html' || name==='offline.html')
      ? 'no-cache'
      : versioned
        ? 'public, max-age=604800'
        : isAsset
          ? 'public, max-age=86400'
          : 'no-cache';
    const headers={'Content-Type':mime[ext] || 'application/octet-stream','Cache-Control':cacheHeader,'Vary':'Accept-Encoding'};
    const acceptGzip=/\bgzip\b/.test(req.headers['accept-encoding'] || '');
    if (acceptGzip && compressibleExt.has(ext) && content.length > 512) {
      let cached=gzipCache.get(name);
      if (!cached || cached.rawLen !== content.length) {
        const gz=await gzipAsync(content,{level:6});
        cached={rawLen:content.length,gz};
        gzipCache.set(name,cached);
      }
      headers['Content-Encoding']='gzip';
      headers['Content-Length']=cached.gz.length;
      res.writeHead(200,headers);
      res.end(req.method==='HEAD'?undefined:cached.gz);
      return;
    }
    headers['Content-Length']=content.length;
    res.writeHead(200,headers);
    res.end(req.method==='HEAD'?undefined:content);
  } catch(error) { if (!res.writableEnded && !res.destroyed) json(res,error.status || 500,{error:error.status?error.message:cloud?'Не удалось сохранить или прочитать книгу. Попробуйте ещё раз.':'Не удалось сохранить или прочитать книгу. Проверьте свободное место на Mac.'}); }
});
server.listen(port,process.env.HOST || '0.0.0.0',()=>console.log(`Крошка: http://localhost:${server.address().port}`));
function shutdown() {
  if (stopping) return;
  stopping = true;
  server.close(() => {
    repository.close().catch(() => {
      console.error('Unable to close storage connections.');
      process.exitCode = 1;
    });
  });
  if (cloud) setTimeout(() => server.closeAllConnections(), 5000).unref();
}
process.on('SIGTERM',shutdown); process.on('SIGINT',shutdown);
