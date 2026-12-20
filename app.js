'use strict';
(async function startKroshka() {
const $ = (selector, scope = document) => scope.querySelector(selector);
const $$ = (selector, scope = document) => [...scope.querySelectorAll(selector)];
const CATALOG_ENABLED = false;
const icon = (name) => `<svg aria-hidden="true"><use href="#i-${name}"/></svg>`;
const escapeHTML = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[char]));
const storageKey = 'kroshka-recipes-v1';
const ingredient = (name, amount, unit = 'г') => ({name, amount, unit});
const seeds = [
  {id:'lentil-soup',title:'Чечевичный суп с овощами',time:35,servings:4,meal:'Обед',size:'Полноценное',macro:'Углеводное',meat:'Без мяса',calories:78,protein:4.2,fat:2.1,carbs:11.5,image:'sample:soup',ingredients:[ingredient('Красная чечевица',200),ingredient('Лук',100),ingredient('Морковь',120),ingredient('Томаты',200),ingredient('Оливковое масло',15),ingredient('Вода',1000,'мл'),ingredient('Соль и паприка','','по вкусу')],instructions:'Промойте чечевицу. Нарежьте лук, морковь и томаты.\nВ кастрюле разогрейте масло. Обжарьте лук и морковь 5 минут, добавьте томаты и паприку.\nВсыпьте чечевицу, залейте водой. Доведите до кипения и варите 20–25 минут до мягкости.\nПосолите по вкусу. Подавайте с зеленью и ломтиком лимона.',favorite:false,createdAt:8},
  {id:'avocado-toast',title:'Тост с авокадо и яйцом',time:15,servings:1,meal:'Завтрак',size:'Лёгкое',macro:'Жирное',meat:'Без мяса',calories:196,protein:7.8,fat:12.4,carbs:13.2,image:'sample:toast',ingredients:[ingredient('Цельнозерновой хлеб',60),ingredient('Авокадо',80),ingredient('Яйцо',1,'шт'),ingredient('Лимонный сок',5,'мл'),ingredient('Соль и перец','','по вкусу')],instructions:'Поджарьте хлеб на сухой сковороде или в тостере.\nРазомните авокадо вилкой с лимонным соком, солью и перцем.\nПриготовьте яйцо на сковороде 3–4 минуты или сварите пашот.\nНамажьте авокадо на тост, сверху положите яйцо. Подавайте сразу.',favorite:true,createdAt:7},
  {id:'chicken-bowl',title:'Боул с курицей и киноа',time:30,servings:2,meal:'Обед',size:'Полноценное',macro:'Белковое',meat:'С мясом',calories:145,protein:14.6,fat:4.3,carbs:12.1,image:'sample:bowl',ingredients:[ingredient('Куриное филе',250),ingredient('Киноа',100),ingredient('Огурец',120),ingredient('Помидоры черри',100),ingredient('Салат',50),ingredient('Оливковое масло',10),ingredient('Соль и специи','','по вкусу')],instructions:'Промойте киноа, залейте водой в соотношении 1:2 и варите под крышкой 15 минут.\nНарежьте курицу, посолите и приправьте. Обжаривайте на масле 8–10 минут до полной готовности, температура внутри — не менее 74 °C.\nНарежьте огурец и помидоры, промойте салат.\nРазложите киноа, курицу и овощи по мискам. Добавьте любимую заправку.',favorite:false,createdAt:6},
  {id:'berry-oats',title:'Овсянка с ягодами',time:10,servings:1,meal:'Завтрак',size:'Полноценное',macro:'Углеводное',meat:'Без мяса',calories:112,protein:3.5,fat:3.1,carbs:17.8,image:'sample:oats',ingredients:[ingredient('Овсяные хлопья',50),ingredient('Молоко',200,'мл'),ingredient('Ягоды',70),ingredient('Мёд',10),ingredient('Миндаль',10)],instructions:'Налейте молоко в небольшую кастрюлю и доведите до слабого кипения.\nДобавьте хлопья и варите 5–7 минут, помешивая.\nПереложите в тарелку, добавьте ягоды, мёд и рубленый миндаль.',favorite:false,createdAt:5},
  {id:'green-salad',title:'Зелёный салат с фетой',time:15,servings:2,meal:'Ужин',size:'Лёгкое',macro:'Жирное',meat:'Без мяса',calories:121,protein:4.7,fat:9.2,carbs:4.6,image:'sample:salad',ingredients:[ingredient('Листья салата',100),ingredient('Огурец',150),ingredient('Фета',100),ingredient('Авокадо',100),ingredient('Оливковое масло',10),ingredient('Лимонный сок',10,'мл')],instructions:'Промойте и обсушите листья салата. Порвите крупными кусочками.\nНарежьте огурец и авокадо, раскрошите фету.\nСмешайте масло с лимонным соком. Аккуратно перемешайте салат с заправкой перед подачей.',favorite:true,createdAt:4},
  {id:'salmon',title:'Лосось с овощами',time:25,servings:2,meal:'Ужин',size:'Полноценное',macro:'Белковое',meat:'Без мяса',calories:156,protein:15.3,fat:8.6,carbs:4.2,image:'sample:salmon',ingredients:[ingredient('Филе лосося',300),ingredient('Брокколи',200),ingredient('Кабачок',150),ingredient('Лимон',50),ingredient('Оливковое масло',10),ingredient('Соль и перец','','по вкусу')],instructions:'Разогрейте духовку до 200 °C. Разберите брокколи на соцветия, нарежьте кабачок.\nВыложите овощи и лосось в форму, сбрызните маслом, приправьте и добавьте ломтики лимона.\nЗапекайте 18–20 минут до готовности рыбы (температура внутри — 63 °C).',favorite:false,createdAt:3},
  {id:'lentil-cutlets',title:'Котлетки из чечевицы',time:40,servings:3,meal:'Ужин',size:'Полноценное',macro:'Белковое',meat:'Без мяса',calories:134,protein:8.2,fat:3.6,carbs:17.1,image:'sample:cutlets',ingredients:[ingredient('Зелёная чечевица',200),ingredient('Лук',100),ingredient('Морковь',80),ingredient('Овсяная мука',30),ingredient('Оливковое масло',15),ingredient('Соль и зира','','по вкусу')],instructions:'Отварите чечевицу до мягкости, слейте воду и дайте немного остыть.\nМелко нарежьте лук, натрите морковь. Обжарьте 5 минут с половиной масла.\nРазомните чечевицу, смешайте с овощами, мукой и специями. Сформируйте небольшие котлетки.\nОбжарьте на оставшемся масле по 4–5 минут с каждой стороны.',favorite:false,createdAt:2},
  {id:'cottage-cheese',title:'Творожный боул с ягодами',time:5,servings:1,meal:'Перекус',size:'Лёгкое',macro:'Белковое',meat:'Без мяса',calories:128,protein:12.8,fat:4.2,carbs:9.4,image:'sample:curd',ingredients:[ingredient('Творог 5%',150),ingredient('Натуральный йогурт',50),ingredient('Клубника',70),ingredient('Мёд',10)],instructions:'Смешайте творог с йогуртом до нежной консистенции.\nНарежьте ягоды и выложите сверху. Добавьте мёд по вкусу.',favorite:false,createdAt:1}
];
let recipes = [];
let catalogArt = {};
let revision = 0;
let libraryGeneration = 0;
let legacyRecipes = [];
let lastSaveError = '';
let authState;
let formDirty = false;
let editingSnapshot = null;
let syncingGeneration;
let libraryRenderPending = false;
let libraryFocusTarget = null;
let viewedRecipe = null;
let detailServings = null;
let checkedIngredients = new Set();
let checkedSteps = new Set();
let cookingMode = false;
let cookingStepIndex = 0;
let wakeLockSentinel = null;
let wakeLockNote = '';
let draftUpload = null;
let photoRequests = new AbortController();
const isCloudMode = () => authState?.mode === 'cloud';
const connectionErrorMessage = () => isCloudMode()
  ? 'Не удаётся связаться с сервером. Проверьте интернет и попробуйте ещё раз.'
  : 'Не удаётся связаться с Mac. Проверьте Wi-Fi и убедитесь, что Mac включён и не спит.';
const savedStatusText = () => isCloudMode() ? 'Семейная книга · облако, всё сохранено' : 'Семейная книга · всё сохранено';
const offlineStatusText = () => isCloudMode() ? 'Нет связи с сервером' : 'Нет связи с Mac';
async function releaseWakeLock() {
  if (!wakeLockSentinel) return;
  const sentinel = wakeLockSentinel;
  wakeLockSentinel = null;
  try { await sentinel.release(); } catch {}
}
function resetDetailState(recipe = null) {
  detailServings = recipe ? recipe.servings : null;
  checkedIngredients = new Set();
  checkedSteps = new Set();
  cookingMode = false;
  cookingStepIndex = 0;
  wakeLockNote = '';
  releaseWakeLock();
}
function formatScaledAmount(amount, unit, factor) {
  if (unit === 'по вкусу' || amount === '' || amount === null || amount === undefined) return String(amount ?? '');
  const numeric = Number(amount);
  if (!Number.isFinite(numeric)) return String(amount);
  const scaled = Math.round(numeric * factor * 100) / 100;
  return scaled.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
}
function recipeStepsList(recipe) {
  return (Array.isArray(recipe.steps) ? recipe.steps : String(recipe.instructions || '').split('\n')).filter(s => s.trim());
}
const photoMime = new Set(['image/jpeg','image/png','image/webp']);
const maxBackupBytes = 64 * 1024 * 1024;
const maxInlinePhotoLength = 3 * 1024 * 1024;
const photoReference = /^photo:([a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})$/;
const inlinePhoto = /^data:image\/(?:png|jpeg|webp);base64,[A-Za-z0-9+/=\s]+$/;
function photoPath(image) {
  const match = typeof image === 'string' && photoReference.exec(image);
  return match ? '/api/photos/' + match[1] : '';
}
function cardFocusTarget(element) {
  const button = element?.closest('[data-open], [data-favorite], [data-promote-trial], [data-delete-trial]');
  if (!button?.closest('#recipe-grid')) return null;
  const attribute = [...button.attributes].find(attribute => ['data-open','data-favorite','data-promote-trial','data-delete-trial'].includes(attribute.name));
  return {attribute:attribute.name,id:attribute.value};
}
function applyPendingLibraryRender() {
  if (document.querySelector('dialog[open]')) return;
  const target = cardFocusTarget(document.activeElement) || libraryFocusTarget;
  const {scrollX,scrollY} = window;
  if (libraryRenderPending) render();
  if (target) {
    const button = $(`[${target.attribute}="${CSS.escape(target.id)}"]`, $('#recipe-grid'));
    const fallback = $('#collection-title');
    fallback.tabIndex = -1;
    (button || fallback).focus({preventScroll:true});
    window.scrollTo(scrollX,scrollY);
  }
  libraryFocusTarget = null;
}
function updateRecipeSyncNotice() {
  if (!viewedRecipe || !$('#recipe-dialog').open) return;
  const current = recipes.find(recipe => recipe.id === viewedRecipe.id);
  const changed = JSON.stringify(current) !== JSON.stringify(viewedRecipe);
  if ($('#recipe-sync-notice').hidden !== !changed) $('#recipe-sync-notice').hidden = !changed;
  const message = !changed ? '' : current ? 'Рецепт изменён на другом устройстве' : 'Этот рецепт удалён на другом устройстве';
  if ($('#recipe-sync-message').textContent !== message) $('#recipe-sync-message').textContent = message;
  const action = current ? 'Обновить просмотр' : 'Вернуться к книге';
  if ($('#recipe-sync-action').textContent !== action) $('#recipe-sync-action').textContent = action;
  $$('[data-edit], [data-delete], [data-favorite], [data-delete-trial], [data-promote-trial]', $('#recipe-detail')).forEach(button => {
    button.disabled = !current || (button.matches('[data-delete-trial], [data-promote-trial]') && current.shelf !== 'trial');
  });
}
async function api(url,options={}) {
  const generation = libraryGeneration;
  let response;
  try { response = await fetch(url,{...options,headers:{'Content-Type':'application/json',...options.headers},cache:'no-store'}); }
  catch { throw new Error(connectionErrorMessage()); }
  if (response.status === 401 && url !== '/api/login' && url !== '/api/setup') endSession(generation);
  let result;
  try { result = await response.json(); } catch { throw new Error('Не удалось открыть книгу. Откройте её через приложение «Крошка», а не файл index.html.'); }
  if (!response.ok) { const error = new Error(result.error || 'Не удалось сохранить изменения.'); error.status=response.status; throw error; }
  return result;
}
async function refreshLibrary(force=false, generation=libraryGeneration) {
  if (generation !== libraryGeneration) return;
  const result=await api('/api/library'+(force?'':`?revision=${revision}`));
  // Reads may finish after a newer snapshot, a confirmed write or a session change.
  if (generation !== libraryGeneration || result.revision < revision) return;
  if (!result.unchanged) {
    recipes=result.recipes; revision=result.revision; libraryRenderPending=true;
    updateRecipeSyncNotice();updateCatalogSave();applyPendingLibraryRender();
  }
  $('#connection-status').textContent=savedStatusText();
}
async function connect() {
  const generation = ++libraryGeneration;
  revision = 0;
  $('#app-shell').hidden = true;
  try {
    const session = await api('/api/session');
    if (generation !== libraryGeneration) return;
    authState = session;
    $('#retry-connection').hidden=true;
    if (!authState.authenticated) { endSession(generation); return; }
    if (CATALOG_ENABLED) {
      const art = await api('/api/catalog/art');
      if (generation !== libraryGeneration) return;
      catalogArt = art.images;
    } else {
      catalogArt = {};
    }
    await refreshLibrary(true, generation);
    if (generation !== libraryGeneration) return;
    $('#auth-screen').hidden=true; $('#app-shell').hidden=false;
    if (isCloudMode()) {
      const sub = $('.sidebar-footer small');
      if (sub) sub.textContent = 'Общая книга в облаке';
      const openBtn = $('#open-connection');
      if (openBtn) openBtn.textContent = 'Ссылка для телефона';
    }
    await findLegacyRecipes(generation);
    applyStartupShortcut();
  } catch(error) {
    if (generation !== libraryGeneration) return;
    $('#auth-screen').hidden=false; $('#app-shell').hidden=true; $('#auth-description').textContent=error.message; $('#retry-connection').hidden=false;
  }
}
function endSession(generation) {
  if (generation !== libraryGeneration) return;
  libraryGeneration++;
  catalogRequest++;
  imageRevision++;
  photoRequests.abort();
  photoRequests = new AbortController();
  if (exportUrl) URL.revokeObjectURL(exportUrl);
  exportUrl = undefined;
  authState = {...authState,authenticated:false};
  $('#app-shell').hidden = true;
  clearTimeout(catalogSearchTimer);
  clearTimeout(resultsTimer);
  clearTimeout(toastTimer);
  recipes = [];
  legacyRecipes = [];
  catalogArt = {};
  catalogSeen = [];
  state.collection = 'all';
  state.quick = 'all';
  state.query = '';
  currentCatalogRecipe = null;
  catalogMode = 'random';
  catalogResults = [];
  catalogOffset = 0;
  catalogMatched = 0;
  catalogViewingFromList = false;
  catalogListScroll = 0;
  viewedRecipe = null;
  resetDetailState(null);
  editingId = null;
  editingSnapshot = null;
  draftImage = '';
  draftUpload = null;
  formDirty = false;
  libraryRenderPending = false;
  libraryFocusTarget = null;
  revision = 0;
  lastSaveError = '';
  resultsSignature = '';
  writeQueue = Promise.resolve();
  $$('dialog[open]').forEach(dialog => dialog.close());
  $('#recipe-form').reset();
  $('#auth-form').reset();
  clearFieldErrors();
  for (const id of ['recipe-grid','recipe-detail','ingredient-rows','step-rows','catalog-content','catalog-summary','connection-links','recipe-sync-message','search-results-status','form-error','photo-error','auth-error','announcements','toast']) {
    document.getElementById(id).textContent = '';
  }
  for (const id of ['family-password','confirm-password','search','catalog-search','import-file','image-upload']) {
    document.getElementById(id).value = '';
  }
  for (const id of ['all-count','favorite-count','trial-count','result-count','filter-count']) {
    document.getElementById(id).textContent = '0';
  }
  $$('.filters select').forEach(field => { field.value = ''; });
  $$('[data-announcement]').forEach(region => { region.textContent = ''; });
  $('#toast').classList.remove('visible');
  $('#recipe-sync-notice').hidden = true;
  $('#legacy-banner').hidden = true;
  $('#save-copy').hidden = true;
  $('#export-data').disabled = false;
  $('#logout').disabled = false;
  $('[type=submit]',$('#recipe-form')).disabled = false;
  updateImagePreview();
  showAuth();
  $('#family-password').focus();
}
function showAuth() {
  $('#app-shell').hidden=true; $('#auth-screen').hidden=false;
  const setup=authState.needsSetup;
  $('#auth-title').textContent=setup?'Давайте откроем вашу кухню':'С возвращением на кухню';
  $('#auth-description').textContent=setup?'Придумайте общий пароль от 8 символов. Вы и ваши близкие будете входить с ним в одну книгу.':'Введите семейный пароль. Все ваши любимые рецепты уже здесь.';
  $('#auth-form').hidden=setup&&!authState.canSetup;
  $('#confirm-password-label').hidden=!setup;
  $('#confirm-password').required=setup;
  $('#family-password').minLength=setup?8:1;
  $('#family-password').autocomplete=setup?'new-password':'current-password';
  $('#auth-submit').textContent=setup?'Создать семейную книгу':'Войти в книгу';
  if (setup&&!authState.canSetup) $('#auth-description').textContent='Сначала откройте приложение «Крошка» на домашнем Mac и задайте семейный пароль. После этого вход будет доступен на телефоне.';
}
function legacyFingerprint(recipe){const text=JSON.stringify(recipe);let hash=2166136261;for(let i=0;i<text.length;i++){hash^=text.charCodeAt(i);hash=Math.imul(hash,16777619);}return `${recipe.id}:${hash>>>0}`;}
async function findLegacyRecipes(generation=libraryGeneration) {
  try {
    const legacy=await new Promise(resolve=>{
      const request=indexedDB.open(storageKey);
      request.onupgradeneeded=()=>{request.transaction.abort();resolve(null);};
      request.onerror=()=>resolve(null);
      request.onsuccess=()=>{const db=request.result;if(!db.objectStoreNames.contains('library')){db.close();resolve(null);return;}const read=db.transaction('library').objectStore('library').get('recipes');read.onsuccess=()=>{resolve(read.result);db.close();};read.onerror=()=>{db.close();resolve(null);};};
    });
    if (generation !== libraryGeneration) return;
    let local=legacy;
    if (!local) { try { const text=localStorage.getItem(storageKey); local=text?JSON.parse(text):null; } catch {} }
    let migrated=[];try{migrated=JSON.parse(localStorage.getItem('kroshka-migrated-v2')||'[]');if(!Array.isArray(migrated))migrated=[];}catch{}
    legacyRecipes=Array.isArray(local)?local.filter(r=>r&&r.id&&!migrated.includes(legacyFingerprint(r))&&Array.isArray(r.ingredients)&&typeof r.instructions==='string'&&!seeds.some(seed=>JSON.stringify(seed)===JSON.stringify(r))&&!recipes.some(current=>JSON.stringify(current)===JSON.stringify(r))):[];
    $('#legacy-banner').hidden=!legacyRecipes.length;
  } catch { /* Existing browser data is never modified during migration. */ }
}
const state = {collection:'all',quick:'all',query:'',sort:'newest',view:'grid'};
let currentCatalogRecipe=null;
let catalogRequest=0;
let catalogSeen=[];
let catalogSearchTimer;
let catalogMode='random';
let catalogResults=[];
let catalogOffset=0;
let catalogMatched=0;
let catalogViewingFromList=false;
let catalogListScroll=0;
const catalogPageSize=24;
let editingId = null;
let editingShelf = 'main';
let draftImage = '';
let toastTimer;
let imageRevision = 0;
function announce(message) {
  const dialog = $$('dialog[open]').at(-1);
  const region = dialog ? $('[data-announcement]',dialog) : $('#announcements');
  region.textContent = message;
}
function toast(message) { announce(message); $('#toast').textContent = message; $('#toast').classList.add('visible'); clearTimeout(toastTimer); toastTimer = setTimeout(() => $('#toast').classList.remove('visible'), 4000); }
let writeQueue=Promise.resolve();
function persist(update) {
  const generation = libraryGeneration;
  const operation=writeQueue.then(async()=>{
    if (generation !== libraryGeneration) return false;
    const next=typeof update==='function'?update(recipes):update;
    if (next === null) return false;
    $('#connection-status').textContent='Сохраняем…';
    try {
      const result=await api('/api/library',{method:'PUT',body:JSON.stringify({revision,recipes:next})});
      if (generation !== libraryGeneration) return false;
      if (result.revision >= revision) { recipes=next;revision=result.revision; }
      lastSaveError='';$('#connection-status').textContent=savedStatusText();return true;
    } catch(error) {
      if (generation !== libraryGeneration) return false;
      lastSaveError=error.message;
      if (error.status===409) await refreshLibrary(true, generation);
      if (generation !== libraryGeneration) return false;
      $('#connection-status').textContent='Изменения не сохранены';if (!$('#editor-dialog').open) toast(lastSaveError);return false;
    }
  }).catch(error=>{if (generation === libraryGeneration) {lastSaveError=error.message;if (!$('#editor-dialog').open) toast(lastSaveError);}return false;});
  writeQueue=operation.then(()=>{});return operation;
}
function normalized(text) { return String(text).toLowerCase().replaceAll('ё','е').replace(/[^\p{L}\p{N}\s]/gu,' ').replace(/\s+/g,' ').trim(); }
function stem(word) { return word.length > 4 ? word.replace(/(?:ами|ями|ого|ому|ов|ев|ей|ой|ый|ий|ая|яя|ое|ее|ую|юю|ам|ям|ах|ях|ом|ем|а|я|ы|и|у|ю|е|о)$/u,'') : word; }
function matchesQuery(recipe, query) {
  const tokens = normalized(query).split(' ').filter(t => t && !['и','с','из'].includes(t));
  const haystack = normalized(recipe.title + ' ' + recipe.ingredients.map(i => i.name).join(' ')).split(' ').map(stem);
  return tokens.every(token => haystack.some(word => word.includes(stem(token))));
}
function format(value) { return value === null || value === undefined || value === '' ? '—' : Number(value).toLocaleString('ru-RU',{maximumFractionDigits:1}); }
const sampleCrops = {hero:[0,0,418,389],soup:[418,0,418,389],toast:[836,0,418,389],bowl:[0,389,418,390],oats:[418,389,418,390],salad:[836,389,418,390],salmon:[0,779,418,475],cutlets:[418,779,418,475],curd:[836,779,418,475]};
function safeImage(source) { return typeof source === 'string' && (source.startsWith('art:')&&Object.hasOwn(catalogArt,source.slice(4)) || Object.hasOwn(sampleCrops,source.replace('sample:','')) && source.startsWith('sample:') || inlinePhoto.test(source) || photoReference.test(source)) ? source : ''; }
function photo(source, title, loading = 'lazy', recipeKind='dish') {
  const image = safeImage(source);
  if(image.startsWith('art:')){
    const art=catalogArt[image.slice(4)];
    return `<svg class="food-photo generated-food-photo" style="--art-ratio:${art.width}/${art.height}" viewBox="${art.x} ${art.y} ${art.width} ${art.height}" preserveAspectRatio="xMidYMid slice" role="img" aria-label="Сгенерированная иллюстрация: ${escapeHTML(title)}"><image href="assets/catalog-sheets/${escapeHTML(art.sheet)}.webp" width="${art.fullWidth}" height="${art.fullHeight}"/></svg>`;
  }
  if (image.startsWith('sample:')) {
    const sample = image.slice(7);
    return `<img class="food-photo" src="assets/recipes/${escapeHTML(sample)}.webp" alt="${escapeHTML(title)}" loading="${loading}" decoding="async">`;
  }
  return image ? `<img src="${escapeHTML(photoPath(image) || image)}" alt="${escapeHTML(title)}" loading="${loading}">` : `<div class="image-placeholder">${icon(recipeKind==='dish'?'bowl':'drink')}</div>`;
}
function macroClass(macro) { return ({'Белковое':'protein','Углеводное':'carbs','Жирное':'fat'})[macro] || ''; }
function favoriteButton(recipe) { return `<button class="favorite-button ${recipe.favorite ? 'is-favorite' : ''}" data-favorite="${escapeHTML(recipe.id)}" aria-label="${recipe.favorite ? 'Убрать из избранного' : 'В избранное'}: ${escapeHTML(recipe.title)}" aria-pressed="${!!recipe.favorite}">${icon('heart')}</button>`; }
const legacyMethods={"Сковородка": "Жарить", "Духовка": "Запекать", "Аэрогриль": "В аэрогриле", "На пару": "Готовить на пару", "Кастрюля (варка)": "Варить"};
function recipeMethods(recipe) {return [...new Set((Array.isArray(recipe.cookingMethods)?recipe.cookingMethods:[]).map(m=>legacyMethods[m]||m))];}
function recipeEquipment(recipe) {return Array.isArray(recipe.equipment)?recipe.equipment:[];}
function sourceNote(recipe) {
  if(!recipe.sourceTitle)return '';
  const url=typeof recipe.sourceUrl==='string'&&/^https?:\/\//.test(recipe.sourceUrl)?recipe.sourceUrl:'';
  return `<p class="source-note">Источник: ${url?`<a href="${escapeHTML(url)}" target="_blank" rel="noopener noreferrer">${escapeHTML(recipe.sourceTitle)}</a>`:escapeHTML(recipe.sourceTitle)}</p>`;
}
function catalogSavedRecipe(recipe=currentCatalogRecipe){return recipe&&recipes.find(r=>r.catalogId===recipe.id||r.id==='catalog-'+recipe.id);}
function catalogSaved(recipe=currentCatalogRecipe){return !!catalogSavedRecipe(recipe);}
function updateCatalogSave(){
  const saved=catalogSavedRecipe();
  const trial=saved?.shelf==='trial';
  $('#catalog-save').disabled=!currentCatalogRecipe||!!saved&&!trial;
  $('#catalog-save').innerHTML=icon(saved?'book':'plus')+(saved&&!trial?'Уже в вашей книге':trial?'В книгу рецептов':'Добавить к себе');
  $('#catalog-save-trial').disabled=!currentCatalogRecipe||!!saved;
  $('#catalog-save-trial').innerHTML=icon('spark')+(trial?'Уже на пробе':saved?'Уже в вашей книге':'На пробу');
}
function renderCatalogRecipe(recipe){
  const kind=({'dish':'Рецепт для вашей кухни','mocktail':'Безалкогольный коктейль','cocktail':'Алкогольный коктейль'})[recipe.recipeKind];
  $('#catalog-content').innerHTML=`<article class="catalog-recipe">${recipe.image?`<div class="catalog-recipe-art ${recipe.recipeKind!=='dish'?'catalog-drink-art':''}">${photo(recipe.image,recipe.title,'eager',recipe.recipeKind)}<span>Иллюстрация блюда</span></div>`:''}<div class="catalog-recipe-heading"><span class="catalog-emblem">${icon(recipe.recipeKind==='dish'?'bowl':'drink')}</span><div><div class="catalog-recipe-kind">${escapeHTML(kind)}</div><h3>${escapeHTML(recipe.title)}</h3></div></div><div class="catalog-recipe-stats"><span>${icon('clock')}${format(recipe.time)} мин</span><span>${icon('bowl')}Порций: ${format(recipe.servings)}</span>${recipe.cookingMethods.length?`<span>${escapeHTML(recipeMethods(recipe).join(' · '))}</span>`:''}</div><div class="catalog-columns"><section><h4>Что понадобится</h4><ul class="detail-ingredients">${recipe.ingredients.map(i=>`<li><span>${escapeHTML(i.name)}</span><span>${escapeHTML(i.amount)} ${escapeHTML(i.unit)}</span></li>`).join('')}</ul></section><section><h4>Как приготовить</h4><ol class="detail-steps">${recipe.steps.map(step=>`<li>${escapeHTML(step)}</li>`).join('')}</ol></section></div>${sourceNote(recipe)}<p class="catalog-recipe-note">После добавления можно изменить рецепт и категории под себя. Пищевая ценность не указана.</p></article>`;
}
async function loadCatalogRecipe(reset=false){
  const request=++catalogRequest;
  if(reset)catalogSeen=[];
  const params=new URLSearchParams({q:$('#catalog-search').value.trim(),kind:$('#catalog-kind').value,exclude:catalogSeen.slice(-80).join(',')});
  currentCatalogRecipe=null;updateCatalogSave();$('#catalog-next').disabled=true;
  $('#catalog-content').setAttribute('aria-busy','true');
  $('#catalog-content').innerHTML='<div class="catalog-loading">Подбираем что-нибудь интересное…</div>';
  $('#catalog-summary').textContent='Открываем каталог…';
  try{
    const result=await api('/api/catalog/random?'+params);
    if(request!==catalogRequest)return;
    $('#catalog-summary').textContent=`В каталоге: ${result.total.toLocaleString('ru-RU')} · По вашим условиям: ${result.matched.toLocaleString('ru-RU')}`;
    currentCatalogRecipe=result.recipe;
    if(result.recipe){catalogSeen.push(result.recipe.id);renderCatalogRecipe(result.recipe);$('#catalog-next').disabled=false;}
    else $('#catalog-content').innerHTML=`<div class="catalog-empty">${icon('book')}<h3>Пока нет такой идеи</h3><p>Попробуйте другой ингредиент или раздел каталога.</p></div>`;
    $('#catalog-content').scrollTop=0;updateCatalogSave();
  }catch(error){
    if(request!==catalogRequest)return;
    $('#catalog-summary').textContent='Не удалось открыть каталог';
    $('#catalog-content').innerHTML=`<div class="catalog-empty"><h3>Попробуем ещё раз?</h3><p>${escapeHTML(error.message)}</p></div>`;
    $('#catalog-next').disabled=false;
  }finally{if(request===catalogRequest)$('#catalog-content').setAttribute('aria-busy','false');}
}
function syncCatalogControls(){
  $$('[data-catalog-mode]').forEach(button=>{
    const active=button.dataset.catalogMode===catalogMode;
    button.classList.toggle('active',active);
    button.setAttribute('aria-pressed',String(active));
  });
  const showList=catalogMode==='list'&&!catalogViewingFromList;
  $('#catalog-next').hidden=catalogMode==='list';
  $('#catalog-back').hidden=!(catalogMode==='list'&&catalogViewingFromList);
  $('#catalog-save').hidden=showList;
  $('#catalog-save-trial').hidden=showList;
}
function renderCatalogResultsList(){
  const kindLabel=kind=>({'dish':'Блюдо','mocktail':'Б/а коктейль','cocktail':'Коктейль'})[kind]||'Блюдо';
  if(!catalogResults.length){
    $('#catalog-content').innerHTML=`<div class="catalog-empty">${icon('book')}<h3>Пока нет такой идеи</h3><p>Попробуйте другой ингредиент или раздел каталога.</p></div>`;
    return;
  }
  const hasMore=catalogResults.length<catalogMatched;
  $('#catalog-content').innerHTML=`<div class="catalog-results-grid">${catalogResults.map(item=>{
    const saved=recipes.find(r=>r.catalogId===item.id||r.id==='catalog-'+item.id);
    const badge=saved?(saved.shelf==='trial'?'На пробе':'В книге'):'';
    return `<button type="button" class="catalog-result-card" data-catalog-open="${escapeHTML(item.id)}"><div class="catalog-result-thumb ${item.recipeKind!=='dish'?'catalog-drink-art':''}">${photo(item.image,item.title,'lazy',item.recipeKind)}</div><div class="catalog-result-body"><div class="catalog-result-title">${escapeHTML(item.title)}</div><div class="catalog-result-meta"><span>${escapeHTML(kindLabel(item.recipeKind))}</span><span>${format(item.time)} мин</span>${badge?`<span class="catalog-result-badge">${badge}</span>`:''}</div></div></button>`;
  }).join('')}</div>${hasMore?`<div class="catalog-load-more"><button type="button" class="button" id="catalog-load-more">Показать ещё (${Math.min(catalogPageSize,catalogMatched-catalogResults.length)} из ${catalogMatched-catalogResults.length})</button></div>`:''}`;
}
async function loadCatalogSearch(reset=false){
  const request=++catalogRequest;
  if(reset){catalogResults=[];catalogOffset=0;catalogMatched=0;}
  catalogViewingFromList=false;
  currentCatalogRecipe=null;
  updateCatalogSave();
  syncCatalogControls();
  const params=new URLSearchParams({q:$('#catalog-search').value.trim(),kind:$('#catalog-kind').value,limit:String(catalogPageSize),offset:String(catalogOffset)});
  $('#catalog-content').setAttribute('aria-busy','true');
  if(reset){
    $('#catalog-content').innerHTML='<div class="catalog-loading">Ищем подходящие рецепты…</div>';
    $('#catalog-summary').textContent='Поиск в каталоге…';
  }
  try{
    const result=await api('/api/catalog/search?'+params);
    if(request!==catalogRequest)return;
    catalogMatched=result.matched;
    catalogResults=reset?result.items:[...catalogResults,...result.items];
    catalogOffset=catalogResults.length;
    $('#catalog-summary').textContent=`В каталоге: ${result.total.toLocaleString('ru-RU')} · Найдено: ${result.matched.toLocaleString('ru-RU')}`;
    renderCatalogResultsList();
    if(reset)$('#catalog-content').scrollTop=0;
  }catch(error){
    if(request!==catalogRequest)return;
    $('#catalog-summary').textContent='Не удалось выполнить поиск';
    $('#catalog-content').innerHTML=`<div class="catalog-empty"><h3>Попробуем ещё раз?</h3><p>${escapeHTML(error.message)}</p></div>`;
  }finally{if(request===catalogRequest)$('#catalog-content').setAttribute('aria-busy','false');}
}
async function openCatalogItem(id){
  const request=++catalogRequest;
  catalogListScroll=$('#catalog-content').scrollTop;
  catalogViewingFromList=true;
  currentCatalogRecipe=null;
  updateCatalogSave();
  syncCatalogControls();
  $('#catalog-content').setAttribute('aria-busy','true');
  $('#catalog-content').innerHTML='<div class="catalog-loading">Открываем рецепт…</div>';
  try{
    const result=await api('/api/catalog/'+encodeURIComponent(id));
    if(request!==catalogRequest)return;
    currentCatalogRecipe=result.recipe;
    renderCatalogRecipe(result.recipe);
    $('#catalog-content').scrollTop=0;
    updateCatalogSave();
  }catch(error){
    if(request!==catalogRequest)return;
    $('#catalog-content').innerHTML=`<div class="catalog-empty"><h3>Не удалось открыть рецепт</h3><p>${escapeHTML(error.message)}</p></div>`;
  }finally{if(request===catalogRequest)$('#catalog-content').setAttribute('aria-busy','false');}
}
function loadCatalogCurrent(reset=false){
  if(catalogMode==='list')return loadCatalogSearch(reset);
  return loadCatalogRecipe(reset);
}
function openCatalog(){
  if(!CATALOG_ENABLED){toast('Каталог временно скрыт — скоро вернём его обновлённым');return;}
  if(!$('#catalog-dialog').open)$('#catalog-dialog').showModal();
  clearTimeout(catalogSearchTimer);
  catalogViewingFromList=false;
  syncCatalogControls();
  loadCatalogCurrent(true);
}
$$('[data-catalog-mode]').forEach(button=>button.addEventListener('click',()=>{
  const next=button.dataset.catalogMode;
  if(next===catalogMode&&!catalogViewingFromList)return;
  catalogMode=next;
  catalogViewingFromList=false;
  clearTimeout(catalogSearchTimer);
  syncCatalogControls();
  loadCatalogCurrent(true);
}));
$('#catalog-back').addEventListener('click',()=>{
  catalogViewingFromList=false;
  currentCatalogRecipe=null;
  updateCatalogSave();
  syncCatalogControls();
  renderCatalogResultsList();
  $('#catalog-content').scrollTop=catalogListScroll;
});
$('#catalog-content').addEventListener('click',event=>{
  const card=event.target.closest('[data-catalog-open]');
  if(card){openCatalogItem(card.dataset.catalogOpen);return;}
  if(event.target.closest('#catalog-load-more')){loadCatalogSearch(false);}
});
$('#catalog-next').addEventListener('click',()=>{clearTimeout(catalogSearchTimer);loadCatalogRecipe();});
$('#catalog-kind').addEventListener('change',()=>{clearTimeout(catalogSearchTimer);loadCatalogCurrent(true);});
$('#catalog-search').addEventListener('input',()=>{
  clearTimeout(catalogSearchTimer);catalogRequest++;currentCatalogRecipe=null;updateCatalogSave();$('#catalog-next').disabled=true;
  catalogSearchTimer=setTimeout(()=>loadCatalogCurrent(true),250);
});
$('#catalog-dialog').addEventListener('close',()=>{clearTimeout(catalogSearchTimer);catalogRequest++;catalogViewingFromList=false;});
async function saveCatalogTo(destination){
  const generation = libraryGeneration;
  const recipe=currentCatalogRecipe,saved=catalogSavedRecipe(recipe);
  if(!recipe||(saved&&(destination==='trial'||saved.shelf!=='trial')))return;
  $('#catalog-save').disabled=true;$('#catalog-save-trial').disabled=true;
  const operation=writeQueue.then(async()=>{
    if (generation !== libraryGeneration) return;
    const result=await api('/api/catalog/'+encodeURIComponent(recipe.id)+'/save',{method:'POST',body:JSON.stringify({destination})});
    await refreshLibrary(true, generation);
    if (generation !== libraryGeneration) return;
    render();
    toast(result.alreadySaved?'Этот рецепт уже сохранён':destination==='trial'?'Сохранено в «Блюда на пробу»':result.moved?'Рецепт перенесён в основную книгу':'Рецепт добавлен в вашу семейную книгу');
  });
  writeQueue=operation.catch(()=>{});
  try{await operation;}catch(error){if (generation === libraryGeneration) toast(error.message);}finally{if (generation === libraryGeneration) updateCatalogSave();}
}
$('#catalog-save').addEventListener('click',()=>saveCatalogTo('main'));
$('#catalog-save-trial').addEventListener('click',()=>saveCatalogTo('trial'));
async function trialAction(id,promote){
  const generation = libraryGeneration;
  const operation=writeQueue.then(async()=>{
    if (generation !== libraryGeneration) return;
    await api('/api/trials/'+encodeURIComponent(id)+(promote?'/promote':''),{method:promote?'POST':'DELETE',body:'{}'});
    await refreshLibrary(true, generation);
    if (generation !== libraryGeneration) return;
    $('#recipe-dialog').close();render();updateCatalogSave();
    toast(promote?'Рецепт теперь во «Все рецепты»':'Блюдо удалено из списка на пробу');
  });
  writeQueue=operation.catch(()=>{});
  try{await operation;}catch(error){
    await refreshLibrary(true, generation).catch(()=>{});
    if (generation !== libraryGeneration) return;
    if(!recipes.some(r=>r.id===id&&r.shelf==='trial'))$('#recipe-dialog').close();render();toast(error.message);
  }
}
function filteredRecipes() {
  return recipes.filter(r => (state.collection==='trial'?r.shelf==='trial':r.shelf!=='trial') && (state.collection !== 'favorites' || r.favorite) && matchesQuery(r,state.query) &&
    (!$('#filter-equipment').value || recipeEquipment(r).includes($('#filter-equipment').value)) && (!$('#filter-preparation').value || !!r.isPreparation===($('#filter-preparation').value==='yes')) &&
    (!$('#filter-meal').value || r.meal === $('#filter-meal').value) && (!$('#filter-size').value || r.size === $('#filter-size').value) &&
    (!$('#filter-macro').value || r.macro === $('#filter-macro').value) && (!$('#filter-meat').value || r.meat === $('#filter-meat').value) &&
    (!$('#filter-cooking-method').value || ($('#filter-cooking-method').value==='unassigned' ? recipeMethods(r).length===0 : recipeMethods(r).includes($('#filter-cooking-method').value))) &&
    (state.quick !== 'preparation' || !!r.isPreparation) && (state.quick !== 'fast' || r.time <= 30) && (state.quick !== 'vegetarian' || r.meat === 'Без мяса') && (state.quick !== 'protein' || r.macro === 'Белковое'))
    .sort((a,b) => {
      if (state.sort === 'newest') return b.createdAt - a.createdAt;
      if (state.sort === 'time') return a.time - b.time;
      const av = a[state.sort], bv = b[state.sort];
      if (av === null || av === undefined || av === '') return (bv === null || bv === undefined || bv === '') ? 0 : 1;
      if (bv === null || bv === undefined || bv === '') return -1;
      return bv - av;
    });
}
let resultsTimer;
let resultsSignature = '';
function scheduleResultsAnnouncement(visible) {
  clearTimeout(resultsTimer);
  const signature = JSON.stringify([state.collection,state.query,state.quick,$$('.filters select').map(el=>el.value),visible.map(r=>r.id)]);
  resultsTimer = setTimeout(() => {
    if (signature === resultsSignature || document.querySelector('dialog[open]')) return;
    resultsSignature = signature;
    const message = `Найдено рецептов: ${visible.length}${state.query ? `. Поиск: ${state.query}` : ''}`;
    const region = $('#search-results-status');
    if (region.textContent !== message) region.textContent = message;
  },400);
}
function selectButton(button,selected) {
  button.classList.toggle('active',selected);
  button.setAttribute('aria-pressed',String(selected));
}
function render() {
  libraryRenderPending = false;
  const visible = filteredRecipes();
  $('.recipe-section').dataset.collectionView=state.collection;
  $('.collection-hint').textContent=state.collection==='trial'?'Идеи, которые хочется приготовить':document.documentElement.dataset.theme==='winter'?'Уютные рецепты для тёплых вечеров':document.documentElement.dataset.theme==='halloween'?'Проверенные семейные заклинания':'Маленькая коллекция больших удовольствий';
  const mainRecipes=recipes.filter(r=>r.shelf!=='trial'),trialRecipes=recipes.filter(r=>r.shelf==='trial');
  $('#all-count').textContent = mainRecipes.length;
  $('#favorite-count').textContent = mainRecipes.filter(r => r.favorite).length;
  $('#trial-count').textContent=trialRecipes.length;
  const meal = $('#filter-meal').value;
  $('#collection-title').innerHTML = `${state.collection==='trial'?'Блюда на пробу':state.collection === 'favorites' ? 'Избранное' : ({'Завтрак':'Завтраки','Обед':'Обеды','Ужин':'Ужины','Перекус':'Перекусы','Напиток':'Напитки'}[meal] || 'Все рецепты')} <span id="result-count">${visible.length}</span>`;
  $('#recipe-grid').innerHTML = visible.map(r => `<article class="recipe-card" data-id="${escapeHTML(r.id)}"><button class="card-open" data-open="${escapeHTML(r.id)}" aria-label="Открыть рецепт: ${escapeHTML(r.title)}"><div class="card-image">${photo(r.image,r.title,'lazy',r.recipeKind)}<span class="meal-badge">${escapeHTML(r.meal)}</span></div><div class="card-content"><h3 class="card-title">${escapeHTML(r.title)}</h3><p class="card-ingredients">${escapeHTML(r.ingredients.slice(0,3).map(i => i.name).join(' · '))}</p><div class="card-tags">${r.isPreparation?'<span class="recipe-tag preparation-tag">Заготовка</span>':''}${r.recipeKind&&r.recipeKind!=='dish'?`<span class="recipe-tag">${r.recipeKind==='cocktail'?'Алкогольный':'Без алкоголя'}</span>`:`<span class="recipe-tag">${escapeHTML(r.meat)}</span>${r.macro!=='Не указан'?`<span class="recipe-tag ${macroClass(r.macro)}">${escapeHTML(r.macro)}</span>`:''}`}</div>${recipeMethods(r).length?`<p class="card-methods">${escapeHTML(recipeMethods(r).join(' · '))}</p>`:''}<div class="card-meta"><span class="card-time">${icon('clock')}${format(r.time)} мин</span><span class="card-macros"><span>Б <b>${format(r.protein)}</b></span><span>Ж <b>${format(r.fat)}</b></span><span>У <b>${format(r.carbs)}</b></span></span></div><div class="macro-label">на 100 г</div></div></button>${r.shelf==='trial'?`<div class="trial-card-actions"><button type="button" class="button" data-promote-trial="${escapeHTML(r.id)}">В книгу рецептов</button><button type="button" class="trial-delete" title="Убрать из блюд на пробу" data-delete-trial="${escapeHTML(r.id)}" aria-label="Удалить из блюд на пробу: ${escapeHTML(r.title)}">${icon('close')}</button></div>`:favoriteButton(r)}</article>`).join('');
  $('#empty-state').hidden = visible.length > 0;
  const hasConditions=!!(state.query||state.quick!=='all'||$$('.filters select').some(el=>el.value));
  const sectionName=({'Завтрак':'завтраков','Обед':'обедов','Ужин':'ужинов','Перекус':'перекусов','Напиток':'напитков'})[meal];
  $('#empty-title').textContent=state.collection==='trial'&&!trialRecipes.length?'Что хочется приготовить?':!mainRecipes.length&&state.collection!=='trial'?'Начнём вашу семейную книгу':state.collection==='favorites'&&!mainRecipes.some(r=>r.favorite)?'Здесь будут ваши любимые рецепты':meal&&!state.query&&state.quick==='all'&&$$('.filters select').filter(el=>el.value).length===1?`Пока нет ${sectionName}`:'Подходящих рецептов пока нет';
  $('#empty-message').textContent=state.collection==='trial'&&!trialRecipes.length?(CATALOG_ENABLED?'Сохраняйте сюда идеи из каталога. Когда попробуете блюдо, перенесите его в основную книгу или удалите.':'Добавьте сюда рецепты, которые хотите попробовать — переключите «На пробу» в редакторе.'):!mainRecipes.length&&state.collection!=='trial'?'Добавьте свой рецепт, чтобы начать коллекцию.':state.collection==='favorites'&&!hasConditions?'Нажмите сердечко на понравившемся рецепте — и он появится здесь.':meal&&!state.query?'Добавьте рецепт в этот раздел или посмотрите всю семейную книгу.':'Попробуйте другие ингредиенты или сбросьте выбранные условия.';
  $('#empty-action').textContent=state.collection==='trial'&&trialRecipes.length?'Сбросить поиск и фильтры':'Показать все рецепты';
  $('#empty-action').hidden=state.collection==='trial'?!trialRecipes.length&&!mainRecipes.length:!mainRecipes.length;
  $('#empty-add').textContent=(state.collection==='trial'&&CATALOG_ENABLED)?'Найти идею в каталоге':'Добавить рецепт';

  const filterCount = $$('.filters select').filter(el => el.value).length;
  $('#filter-count').textContent = filterCount;
  $('#filter-count').hidden = !filterCount;
  $$('[data-collection]').forEach(el => {
    el.classList.toggle('active',el.dataset.collection === state.collection && (!meal||state.collection==='trial'));
    el.setAttribute('aria-pressed',String(el.dataset.collection === state.collection));
  });
  $$('[data-mbn-collection]').forEach(el => {
    const active = el.dataset.mbnCollection === state.collection;
    el.classList.toggle('active', active);
    el.setAttribute('aria-pressed', String(active));
  });
  $$('[data-meal]').forEach(el => selectButton(el,state.collection!=='trial'&&el.dataset.meal === meal));
  $$('[data-quick]').forEach(el => selectButton(el,el.dataset.quick === state.quick));
  scheduleResultsAnnouncement(visible);
}
function resetFilters() { $$('.filters select').forEach(el => el.value = ''); state.quick = 'all'; render(); }
async function toggleFavorite(id) {
  if (await persist(current => current.map(r => r.id === id ? {...r,favorite:!r.favorite} : r))) {
    render();
    if ($('#recipe-dialog').open) {
      const r = recipes.find(r => r.id === id), button = $('[data-favorite]', $('#recipe-dialog'));
      if (button && r && viewedRecipe?.id === id) {
        const updated = document.createElement('template');updated.innerHTML = favoriteButton(r);
        for (const name of ['class','aria-label','aria-pressed']) button.setAttribute(name,updated.content.firstElementChild.getAttribute(name));
        viewedRecipe = {...viewedRecipe,favorite:r.favorite};
        updateRecipeSyncNotice();
      }
    }
    applyPendingLibraryRender();
  }
}
function renderRecipeDetail(r) {
  const steps = recipeStepsList(r);
  const currentServings = detailServings ?? r.servings;
  const factor = r.servings ? currentServings / r.servings : 1;
  const scaled = currentServings !== r.servings;
  const hasChecks = checkedIngredients.size > 0 || checkedSteps.size > 0;
  if (cookingMode && steps.length) {
    const safeIndex = Math.min(Math.max(0, cookingStepIndex), steps.length - 1);
    cookingStepIndex = safeIndex;
    const progress = Math.round(((safeIndex + 1) / steps.length) * 100);
    const stepTimers = window.__kroshkaKitchen?.parseStepTimers(steps[safeIndex]) || [];
    const timerMarkup = stepTimers.length ? `<div class="step-timers">${stepTimers.map(t => `<button type="button" class="step-timer-chip is-cooking" data-start-timer="${t.seconds}" data-timer-label="${escapeHTML(r.title + ' · шаг ' + (safeIndex + 1))}">${icon('timer')}Таймер ${escapeHTML(t.label)}</button>`).join('')}</div>` : '';
    $('#recipe-detail').innerHTML = `<div class="cooking-mode"><div class="cooking-mode-header"><h2 id="recipe-title" tabindex="-1" autofocus>${escapeHTML(r.title)}</h2><button type="button" class="icon-button" data-exit-cooking aria-label="Выйти из режима готовки">${icon('close')}</button></div><div class="cooking-step-meta"><span>Шаг ${safeIndex + 1} из ${steps.length}</span><button type="button" class="button wake-lock-btn" data-toggle-wakelock aria-pressed="${Boolean(wakeLockSentinel)}">${wakeLockSentinel ? 'Экран не гаснет' : 'Не гасить экран'}</button></div>${wakeLockNote ? `<p class="wake-lock-note" role="status">${escapeHTML(wakeLockNote)}</p>` : ''}<div id="cooking-active-timers" class="cooking-active-timers" hidden></div><div class="cooking-progress-track" aria-hidden="true"><div class="cooking-progress-bar" style="width:${progress}%"></div></div><div class="cooking-step-card"><p>${escapeHTML(steps[safeIndex])}</p>${timerMarkup}</div><details class="cooking-ingredients-panel"><summary>Ингредиенты (${r.ingredients.length} · ${format(currentServings)} порц.)</summary><ul class="detail-ingredients">${r.ingredients.map((i, idx) => `<li class="has-check"><button type="button" class="check-ingredient-btn" data-check-ingredient="${idx}" aria-pressed="${checkedIngredients.has(idx)}"><span class="check-ingredient-main"><span class="check-box" aria-hidden="true">${icon('check')}</span><span class="check-label">${escapeHTML(i.name)}</span></span><span class="check-qty">${escapeHTML(formatScaledAmount(i.amount, i.unit, factor))} ${escapeHTML(i.unit)}</span></button></li>`).join('')}</ul></details><div class="cooking-nav"><button type="button" class="button" data-cooking-prev ${safeIndex === 0 ? 'disabled' : ''}>← Назад</button>${safeIndex === steps.length - 1 ? `<button type="button" class="button primary" data-exit-cooking>Готово</button>` : `<button type="button" class="button primary" data-cooking-next>Дальше →</button>`}</div></div>`;
    window.__kroshkaKitchen?.syncTimers?.();
    return;
  }
  const renderStepTimerChips = (text, idx) => {
    const found = window.__kroshkaKitchen?.parseStepTimers(text) || [];
    if (!found.length) return '';
    return `<div class="step-timers">${found.map(t => `<button type="button" class="step-timer-chip" data-start-timer="${t.seconds}" data-timer-label="${escapeHTML(r.title + ' · шаг ' + (idx + 1))}">${icon('timer')}Таймер ${escapeHTML(t.label)}</button>`).join('')}</div>`;
  };
  $('#recipe-detail').innerHTML = `<div class="recipe-mobile-bar"><button type="button" class="recipe-mobile-back close-dialog" aria-label="Назад к рецептам">${icon('back')}<span>Рецепты</span></button><span class="recipe-mobile-bar-title">${escapeHTML(r.title)}</span><button type="button" class="icon-button close-dialog recipe-mobile-x" aria-label="Закрыть">${icon('close')}</button></div><div class="detail-photo ${r.recipeKind&&r.recipeKind!=='dish'?'drink-detail-photo':''}">${photo(r.image,r.title,'eager',r.recipeKind)}<button class="icon-button close-dialog" aria-label="Закрыть">${icon('close')}</button></div><div class="detail-body"><div class="detail-heading"><h2 id="recipe-title" tabindex="-1" autofocus>${escapeHTML(r.title)}</h2>${favoriteButton(r)}</div>${r.shelf==='trial'?'<p class="trial-detail-note">Блюдо на пробу · ещё не в основной книге</p>':''}<div class="detail-categories">${[r.meal,r.size,r.macro,r.meat,...(r.isPreparation?['Заготовка']:[]),...(r.recipeKind==='cocktail'?['Алкогольный коктейль']:r.recipeKind==='mocktail'?['Безалкогольный коктейль']:[])].map(tag => `<span class="recipe-tag ${tag === r.macro ? macroClass(r.macro) : ''}">${escapeHTML(tag)}</span>`).join('')}</div><p class="detail-methods"><span>Способ приготовления</span><strong>${escapeHTML(recipeMethods(r).join(' · ')||'Не указан')}</strong></p>${recipeEquipment(r).length?`<p class="detail-methods"><span>Инвентарь</span><strong>${escapeHTML(recipeEquipment(r).join(' · '))}</strong></p>`:''}<div class="detail-stats"><span>${icon('clock')}${format(r.time)} мин</span><span class="serving-stepper">${icon('bowl')}<button type="button" class="serving-btn" data-serving-delta="-1" aria-label="Меньше порций" ${currentServings<=1?'disabled':''}>−</button><span aria-live="polite">Порций: ${format(currentServings)}</span><button type="button" class="serving-btn" data-serving-delta="1" aria-label="Больше порций" ${currentServings>=100?'disabled':''}>+</button>${scaled?`<button type="button" class="serving-reset" data-serving-reset>Исходно: ${format(r.servings)}</button>`:''}</span></div><div class="detail-utility-actions">${steps.length?`<button type="button" class="button" data-start-cooking>${icon('play')}Готовить по шагам</button>`:''}<button type="button" class="button" data-add-to-shopping>${icon('cart')}В покупки</button><button type="button" class="button" data-print-recipe>${icon('print')}Печать</button></div><div class="detail-section-head"><h3>Ингредиенты</h3>${hasChecks?`<button type="button" class="checklist-reset" data-reset-checks>Сбросить отметки</button>`:''}</div><ul class="detail-ingredients">${r.ingredients.map((i, idx) => `<li class="has-check"><button type="button" class="check-ingredient-btn" data-check-ingredient="${idx}" aria-pressed="${checkedIngredients.has(idx)}"><span class="check-ingredient-main"><span class="check-box" aria-hidden="true">${icon('check')}</span><span class="check-label">${escapeHTML(i.name)}</span></span><span class="check-qty">${escapeHTML(formatScaledAmount(i.amount, i.unit, factor))} ${escapeHTML(i.unit)}</span></button></li>`).join('')}</ul><h3>Готовим с удовольствием</h3><ol class="detail-steps">${steps.map((s, idx) => `<li class="has-check"><button type="button" class="check-step-btn" data-check-step="${idx}" aria-pressed="${checkedSteps.has(idx)}"><span class="check-box" aria-hidden="true">${icon('check')}</span><span class="check-step-text">${escapeHTML(s)}</span></button>${renderStepTimerChips(s, idx)}</li>`).join('')}</ol><h3>На 100 г готового блюда</h3><div class="detail-nutrition">${[['calories','ккал'],['protein','белки, г'],['fat','жиры, г'],['carbs','углеводы, г']].map(([key,label]) => `<div><strong>${format(r[key])}</strong><span>${label}</span></div>`).join('')}</div><p class="field-hint" style="margin-top:12px">Значения указаны автором рецепта, автоматически не рассчитываются.</p>${sourceNote(r)}</div><div class="dialog-footer"><button class="detail-delete" ${r.shelf==='trial'?'data-delete-trial':'data-delete'}="${escapeHTML(r.id)}">${r.shelf==='trial'?'Убрать из списка':'Удалить рецепт'}</button><button class="button ${r.shelf==='trial'?'':'primary'}" data-edit="${escapeHTML(r.id)}">${icon('edit')}Редактировать</button>${r.shelf==='trial'?`<button class="button primary" data-promote-trial="${escapeHTML(r.id)}">В книгу рецептов</button>`:''}</div>`;
}
function showRecipe(id) {
  const r = recipes.find(r => r.id === id); if (!r) return;
  viewedRecipe = r;
  resetDetailState(r);
  $('#recipe-sync-notice').hidden = true;
  $('#recipe-sync-message').textContent = '';
  renderRecipeDetail(r);
  if (!$('#recipe-dialog').open) $('#recipe-dialog').showModal();
  $('#recipe-dialog').scrollTop = 0;
}
function addIngredientRow(data = {name:'',amount:'',unit:'г'}) {
  const row = document.createElement('div'); row.className = 'ingredient-row';
  row.innerHTML = `<input class="ingredient-name" aria-label="Ингредиент" placeholder="Например, чечевица" maxlength="100" value="${escapeHTML(data.name)}"><input class="ingredient-amount" aria-label="Количество" type="number" min="0.1" max="100000" step="0.001" inputmode="decimal" placeholder="100" value="${escapeHTML(data.amount)}"><select class="ingredient-unit" aria-label="Единица измерения">${['г','мл','шт','ч. л.','ст. л.','стакан','зубчик','пучок','щепотка','головка','банка','пакетик','упаковка','пачка','горсть','веточка','ломтик','стебель','капля','по вкусу'].map(unit => `<option ${unit === data.unit ? 'selected' : ''}>${unit}</option>`).join('')}</select><button type="button" class="delete-ingredient" aria-label="Удалить ингредиент">${icon('close')}</button>`;
  $('#ingredient-rows').append(row);
  updateIngredientRequirement(row);
  updateIngredientCount();
}
function updateIngredientRequirement(row) {
  const byTaste = $('.ingredient-unit',row).value === 'по вкусу';
  const amount = $('.ingredient-amount',row);
  amount.required = false;
  amount.disabled = byTaste;
  amount.placeholder = byTaste ? '—' : '100';
  if (byTaste) amount.value = '';
}
function autoResizeStep(textarea) {
  if (!textarea) return;
  textarea.style.height = 'auto';
  textarea.style.height = Math.max(66, textarea.scrollHeight) + 'px';
}
function syncEditorControls() {
  const form = $('#recipe-form');
  if (!form) return;
  const meal = form.elements.meal.value;
  $$('[data-meal-pill]').forEach(btn => btn.setAttribute('aria-checked', String(btn.dataset.mealPill === meal)));
  $$('[data-shelf-choice]').forEach(btn => btn.setAttribute('aria-pressed', String(btn.dataset.shelfChoice === editingShelf)));
  const saveHint = $('#editor-save-hint');
  if (saveHint) saveHint.textContent = editingShelf === 'trial' ? 'Сохранится в «Блюда на пробу»' : 'Сохранится в семейной книге';
  const timeVal = form.elements.time.value;
  $$('[data-time-preset]').forEach(btn => btn.classList.toggle('active', btn.dataset.timePreset === timeVal));
  const basicsDone = !!form.elements.title.value.trim() && Number(timeVal) >= 1;
  const ingDone = $$('.ingredient-name').some(el => el.value.trim());
  const stepDone = $$('.step-text').some(el => el.value.trim());
  const detailsDone = !!draftImage || $$('input[name=cookingMethods]:checked, input[name=equipment]:checked', form).length > 0 || form.elements.isPreparation.checked;
  const doneMap = { 'recipe-basics': basicsDone, 'recipe-ingredients': ingDone, 'recipe-steps': stepDone, 'recipe-settings': detailsDone };
  $$('[data-editor-section]').forEach(btn => btn.classList.toggle('is-done', !!doneMap[btn.dataset.editorSection]));
}
const allowedUnits = ['г','мл','шт','ч. л.','ст. л.','стакан','зубчик','пучок','щепотка','головка','банка','пакетик','упаковка','пачка','горсть','веточка','ломтик','стебель','капля','по вкусу'];
function mapUnitToken(raw) {
  const u = String(raw || '').toLowerCase().replace(/\s+/g,' ').trim().replace(/\.$/,'');
  if (/^(?:г|гр|грамм\p{L}*)$/u.test(u)) return 'г';
  if (/^(?:кг|килограмм\p{L}*)$/u.test(u)) return { unit: 'г', mult: 1000 };
  if (/^(?:мл|миллилитр\p{L}*)$/u.test(u)) return 'мл';
  if (/^(?:л|литр\p{L}*)$/u.test(u)) return { unit: 'мл', mult: 1000 };
  if (/^(?:шт|штук\p{L}*)$/u.test(u)) return 'шт';
  if (/^(?:ч\.?\s*л|чайн\p{L}*\s*лож\p{L}*)$/u.test(u)) return 'ч. л.';
  if (/^(?:ст\.?\s*л|столов\p{L}*\s*лож\p{L}*)$/u.test(u)) return 'ст. л.';
  if (/^стакан\p{L}*$/u.test(u)) return 'стакан';
  if (/^зубч\p{L}*|^зуб\p{L}*$/u.test(u)) return 'зубчик';
  if (/^пуч\p{L}*$/u.test(u)) return 'пучок';
  if (/^щепот\p{L}*$/u.test(u)) return 'щепотка';
  if (/^голов\p{L}*$/u.test(u)) return 'головка';
  if (/^бан\p{L}*$/u.test(u)) return 'банка';
  if (/^пакет\p{L}*$/u.test(u)) return 'пакетик';
  if (/^упак\p{L}*$/u.test(u)) return 'упаковка';
  if (/^пач\p{L}*$/u.test(u)) return 'пачка';
  if (/^горст\p{L}*$/u.test(u)) return 'горсть';
  if (/^веточ\p{L}*|^ветк\p{L}*$/u.test(u)) return 'веточка';
  if (/^ломт\p{L}*|^кусоч\p{L}*$/u.test(u)) return 'ломтик';
  if (/^стебл\p{L}*|^стебел\p{L}*$/u.test(u)) return 'стебель';
  if (/^кап\p{L}*$/u.test(u)) return 'капля';
  return null;
}
function parseNumericAmount(token) {
  const s = String(token || '').replace('½','0.5').replace('¼','0.25').replace('¾','0.75').replace(',','.').trim();
  const range = /^(\d+(?:\.\d+)?)\s*[-–—]\s*(\d+(?:\.\d+)?)$/.exec(s);
  if (range) return Number(range[1]);
  const num = Number(s);
  return Number.isFinite(num) && num > 0 ? num : null;
}
function parseIngredientsText(raw) {
  const lines = String(raw || '').split('\n').map(l => l.replace(/^[\s•·\-–—*]+/, '').trim()).filter(Boolean);
  const parsed = [];
  for (const line of lines) {
    if (/по\s+вкусу/i.test(line)) {
      const name = line.replace(/\s*[-–—:,]?\s*по\s+вкусу\.?\s*$/i, '').trim().slice(0,100);
      if (name) parsed.push({ name, amount: '', unit: 'по вкусу' });
      continue;
    }
    const unitPat = '(?:ч\\.?\\s*л\\.?|ст\\.?\\s*л\\.?|гр\\.?|кг\\.?|мл\\.?|литр\\p{L}*|миллилитр\\p{L}*|килограмм\\p{L}*|грамм\\p{L}*|шт\\.?|штук\\p{L}*|стакан\\p{L}*|зубч\\p{L}*|пуч\\p{L}*|щепот\\p{L}*|голов\\p{L}*|бан\\p{L}*|пакет\\p{L}*|упак\\p{L}*|пач\\p{L}*|горст\\p{L}*|веточ\\p{L}*|ветк\\p{L}*|ломт\\p{L}*|кусоч\\p{L}*|стебел\\p{L}*|стебл\\p{L}*|кап\\p{L}*|г|л)';
    const reTrailing = new RegExp(`^(.+?)\\s*(?:[-–—:,]|\\s)\\s*([\\d½¼¾.,–—-]+)\\s*(${unitPat})?\\.?$`, 'iu');
    const reLeading = new RegExp(`^([\\d½¼¾.,–—-]+)\\s*(${unitPat})\\.?\\s+(.+)$`, 'iu');
    let m = reLeading.exec(line);
    if (m) {
      const val = parseNumericAmount(m[1]);
      const mapped = mapUnitToken(m[2]);
      const unit = mapped && typeof mapped === 'object' ? mapped.unit : (mapped || 'г');
      const amount = val !== null ? (mapped && typeof mapped === 'object' ? val * mapped.mult : val) : '';
      const name = m[3].replace(/^[-–—:,\s]+/, '').trim().slice(0,100);
      if (name) { parsed.push({ name, amount: amount === '' ? '' : String(Math.round(amount * 1000) / 1000), unit }); continue; }
    }
    m = reTrailing.exec(line);
    if (m) {
      const name = m[1].trim().slice(0,100);
      const val = parseNumericAmount(m[2]);
      const mapped = m[3] ? mapUnitToken(m[3]) : null;
      const unit = mapped && typeof mapped === 'object' ? mapped.unit : (mapped || (val !== null ? 'шт' : 'по вкусу'));
      const amount = val !== null && unit !== 'по вкусу' ? (mapped && typeof mapped === 'object' ? val * mapped.mult : val) : '';
      if (name) { parsed.push({ name, amount: amount === '' ? '' : String(Math.round(amount * 1000) / 1000), unit: allowedUnits.includes(unit) ? unit : 'г' }); continue; }
    }
    parsed.push({ name: line.slice(0,100), amount: '', unit: 'по вкусу' });
  }
  return parsed;
}
function parseStepsText(raw) {
  return String(raw || '')
    .split(/\n+/)
    .map(l => l.replace(/^\s*(?:\d+[.)]\s*|шаг\s*\d+[:.)]?\s*|[•·\-–—*]\s*)/i, '').trim())
    .filter(Boolean);
}
function updateImagePreview() {
  $('#image-preview').innerHTML = draftImage ? photo(draftImage,'Фото рецепта','eager') : icon('bowl');
  $('#remove-image').hidden = !draftImage;
  $('#photo-action-label').textContent=draftImage?'Заменить фотографию':'Добавить фотографию';
}
function readIngredients() { return $$('.ingredient-row').map(row => ({name:$('.ingredient-name',row).value.trim(),amount:$('.ingredient-amount',row).value,unit:$('.ingredient-unit',row).value})); }
function updateIngredientCount() { const count=$$('.ingredient-row').length;$('#ingredient-count').textContent=`${count} ${count%10===1&&count%100!==11?'ингредиент':count%10>=2&&count%10<=4&&!(count%100>=12&&count%100<=14)?'ингредиента':'ингредиентов'}`; }
function addStep(value='') {
  const row=document.createElement('div');row.className='step-row';
  row.innerHTML=`<span class="step-number"></span><textarea class="step-text" aria-label="Описание шага" maxlength="15000" rows="2" placeholder="Что нужно сделать? Например, промойте чечевицу и нарежьте овощи.">${escapeHTML(value)}</textarea><div class="step-actions"><button type="button" data-step-action="up" aria-label="Переместить шаг выше">↑</button><button type="button" data-step-action="down" aria-label="Переместить шаг ниже">↓</button><button type="button" data-step-action="delete" aria-label="Удалить шаг">${icon('close')}</button></div>`;
  $('#step-rows').append(row);renumberSteps();autoResizeStep($('.step-text',row));
}
function renumberSteps() { $$('.step-row').forEach((row,index,rows)=>{ $('.step-number',row).textContent=String(index+1).padStart(2,'0');$('.step-text',row).setAttribute('aria-label',`Шаг ${index+1}`);$('[data-step-action=up]',row).disabled=index===0;$('[data-step-action=down]',row).disabled=index===rows.length-1;$('[data-step-action=delete]',row).disabled=rows.length===1;}); }
function closeEditor() { if(formDirty&&!confirm('Закрыть рецепт без сохранения изменений?'))return; $('#editor-dialog').close(); }
function openEditor(id=null) {
  const recipe=recipes.find(r=>r.id===id);editingShelf=recipe?.shelf??(state.collection==='trial'?'trial':'main');editingId=recipe?id:null;editingSnapshot=recipe?JSON.stringify(recipe):null;imageRevision++;
  $('#recipe-form').reset();clearFieldErrors();$('#photo-error').textContent='';$('[data-announcement]',$('#editor-dialog')).textContent='';$('#form-error').textContent='';$('#save-copy').hidden=true;
  $('#paste-ingredients-box').hidden=true;$('#toggle-paste-ingredients').setAttribute('aria-expanded','false');$('#paste-ingredients-text').value='';
  $('#paste-steps-box').hidden=true;$('#toggle-paste-steps').setAttribute('aria-expanded','false');$('#paste-steps-text').value='';
  $('#editor-title').textContent=recipe?'Редактировать рецепт':'Новый рецепт';
  $('#ingredient-rows').replaceChildren();$('#step-rows').replaceChildren();
  if(recipe){for(const key of ['title','time','servings','meal','size','macro','meat','calories','protein','fat','carbs'])$('#recipe-form').elements[key].value=recipe[key]??'';recipe.ingredients.forEach(addIngredientRow);(Array.isArray(recipe.steps)?recipe.steps:recipe.instructions.split('\n')).filter(step=>step.trim()).forEach(addStep);}
  else {addIngredientRow();addStep();}
  $$('input[name=cookingMethods]').forEach(input=>input.checked=!!recipe&&recipeMethods(recipe).includes(input.value));
  $$('input[name=equipment]').forEach(input=>input.checked=!!recipe&&recipeEquipment(recipe).includes(input.value));
  $('#recipe-form').elements.isPreparation.checked=!!recipe?.isPreparation;
  $('#nutrition-details').open=!!recipe&&['calories','protein','fat','carbs'].some(key=>recipe[key]!==null&&recipe[key]!==undefined);
  draftImage=recipe?.image||'';draftUpload=null;updateImagePreview();formDirty=false;
  $('#recipe-dialog').close();$('#editor-dialog').showModal();
  const layout=$('.editor-layout');if(layout)layout.scrollTop=0;
  $$('.step-text').forEach(autoResizeStep);
  syncEditorControls();
  $$('[data-editor-section]').forEach((btn,idx)=>btn.classList.toggle('is-active',idx===0));
}
$('#add-recipe').addEventListener('click',() => openEditor());
$('#empty-add').addEventListener('click',()=>{if(state.collection==='trial'&&CATALOG_ENABLED){openCatalog();return;}const meal=$('#filter-meal').value;openEditor();if(meal){$('#recipe-form').elements.meal.value=meal;syncEditorControls();}});
$('.brand').addEventListener('click',event => { event.preventDefault(); state.collection = 'all'; state.query = ''; $('#search').value = ''; resetFilters(); window.scrollTo({top:0,behavior:'smooth'}); });
$('.mobile-brand').addEventListener('click',event => { event.preventDefault(); window.scrollTo({top:0,behavior:'smooth'}); });
$('#search').addEventListener('input',event => { state.query = event.target.value; render(); });
$('#sort').addEventListener('change',event => { state.sort = event.target.value; render(); });
$('#filter-toggle').addEventListener('click',() => { $('#filters').hidden = !$('#filters').hidden; $('#filter-toggle').setAttribute('aria-expanded',!$('#filters').hidden); });
$$('.filters select').forEach(el => el.addEventListener('change',render));
$('#reset-filters').addEventListener('click',resetFilters);
$$('[data-collection]').forEach(el => el.addEventListener('click',() => { state.collection = el.dataset.collection; $('#filter-meal').value = ''; render(); }));
$$('[data-meal]').forEach(el => el.addEventListener('click',() => { state.collection = 'all'; $('#filter-meal').value = $('#filter-meal').value === el.dataset.meal ? '' : el.dataset.meal; render(); $('.recipe-section').scrollIntoView({behavior:'smooth',block:'start'}); }));
$$('[data-quick]').forEach(el => el.addEventListener('click',() => { state.quick = el.dataset.quick; render(); }));
for (const view of ['grid','list']) $(`#${view}-view`).addEventListener('click',() => { state.view = view; $('#recipe-grid').classList.toggle('list-view',view === 'list'); for (const option of ['grid','list']) { $(`#${option}-view`).classList.toggle('active',option === view); $(`#${option}-view`).setAttribute('aria-pressed',option === view); } });
$('#empty-action').addEventListener('click',() => { if (!recipes.length) openEditor(); else { state.collection = state.collection==='trial'&&recipes.some(r=>r.shelf==='trial')?'trial':'all'; state.query = ''; $('#search').value = ''; resetFilters(); } });
$('#inspire').addEventListener('click',openCatalog);
$('#add-ingredient').addEventListener('click',() => { addIngredientRow();formDirty=true; $$('.ingredient-name').at(-1).focus(); });
$('#ingredient-rows').addEventListener('change',event => { if (event.target.matches('.ingredient-unit')) updateIngredientRequirement(event.target.closest('.ingredient-row')); syncEditorControls(); });
$('#ingredient-rows').addEventListener('click',event => { const button = event.target.closest('.delete-ingredient'); if (!button) return; if ($$('.ingredient-row').length > 1) {button.closest('.ingredient-row').remove();formDirty=true;updateIngredientCount();syncEditorControls();} else toast('Оставьте хотя бы один ингредиент'); });
document.addEventListener('click',async event => {
  const close = event.target.closest('.close-dialog'); if (close) { const dialog=close.closest('dialog');if(dialog.id==='editor-dialog')closeEditor();else dialog.close();return; }
  const promoteTrial=event.target.closest('[data-promote-trial]');if(promoteTrial){trialAction(promoteTrial.dataset.promoteTrial,true);return;}
  const removeTrial=event.target.closest('[data-delete-trial]');if(removeTrial){if(confirm('Удалить блюдо из списка на пробу?'))trialAction(removeTrial.dataset.deleteTrial,false);return;}
  const favorite = event.target.closest('[data-favorite]'); if (favorite) { toggleFavorite(favorite.dataset.favorite); return; }
  const open = event.target.closest('[data-open]'); if (open) { showRecipe(open.dataset.open); return; }
  const edit = event.target.closest('[data-edit]'); if (edit) { openEditor(edit.dataset.edit); return; }
  const remove = event.target.closest('[data-delete]'); if (remove && confirm('Удалить рецепт из вашей книги? Это действие нельзя отменить.')) { if (await persist(current => current.filter(r => r.id !== remove.dataset.delete))) { $('#recipe-dialog').close(); render(); toast('Рецепт удалён'); } }
});
document.addEventListener('focusin',event => {
  const target = cardFocusTarget(event.target);
  if (target) libraryFocusTarget = target;
  else if (!document.querySelector('dialog[open]')) libraryFocusTarget = null;
});
$$('dialog').forEach(dialog => {
  dialog.addEventListener('close',() => {
    if (dialog.id === 'recipe-dialog' && !dialog.open) { viewedRecipe = null; resetDetailState(null); }
    applyPendingLibraryRender();
  });
  dialog.addEventListener('click',event => { const rect = dialog.getBoundingClientRect(); if (event.target === dialog && (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom)) {if(dialog.id==='editor-dialog')closeEditor();else dialog.close();} });
});
$('#recipe-dialog').addEventListener('cancel',event => {
  if (cookingMode && viewedRecipe) {
    event.preventDefault();
    cookingMode = false;
    releaseWakeLock();
    renderRecipeDetail(viewedRecipe);
    updateRecipeSyncNotice();
    $('#recipe-detail [data-start-cooking]')?.focus();
  }
});
$('#recipe-detail').addEventListener('click',async event => {
  if (!viewedRecipe) return;
  const dialog = $('#recipe-dialog');
  const scrollTop = dialog.scrollTop;
  const deltaBtn = event.target.closest('[data-serving-delta]');
  if (deltaBtn) {
    const next = Math.min(100, Math.max(1, (detailServings ?? viewedRecipe.servings) + Number(deltaBtn.dataset.servingDelta)));
    detailServings = next;
    renderRecipeDetail(viewedRecipe);
    updateRecipeSyncNotice();
    dialog.scrollTop = scrollTop;
    announce(`Порций: ${next}`);
    $(`[data-serving-delta="${deltaBtn.dataset.servingDelta}"]`, $('#recipe-detail'))?.focus();
    return;
  }
  if (event.target.closest('[data-serving-reset]')) {
    detailServings = viewedRecipe.servings;
    renderRecipeDetail(viewedRecipe);
    updateRecipeSyncNotice();
    dialog.scrollTop = scrollTop;
    announce(`Исходное число порций: ${viewedRecipe.servings}`);
    return;
  }
  const ingBtn = event.target.closest('[data-check-ingredient]');
  if (ingBtn) {
    const idx = Number(ingBtn.dataset.checkIngredient);
    if (checkedIngredients.has(idx)) checkedIngredients.delete(idx); else checkedIngredients.add(idx);
    renderRecipeDetail(viewedRecipe);
    updateRecipeSyncNotice();
    dialog.scrollTop = scrollTop;
    $(`[data-check-ingredient="${idx}"]`, $('#recipe-detail'))?.focus();
    return;
  }
  const stepBtn = event.target.closest('[data-check-step]');
  if (stepBtn) {
    const idx = Number(stepBtn.dataset.checkStep);
    if (checkedSteps.has(idx)) checkedSteps.delete(idx); else checkedSteps.add(idx);
    renderRecipeDetail(viewedRecipe);
    updateRecipeSyncNotice();
    dialog.scrollTop = scrollTop;
    $(`[data-check-step="${idx}"]`, $('#recipe-detail'))?.focus();
    return;
  }
  if (event.target.closest('[data-reset-checks]')) {
    checkedIngredients.clear();
    checkedSteps.clear();
    renderRecipeDetail(viewedRecipe);
    updateRecipeSyncNotice();
    dialog.scrollTop = scrollTop;
    announce('Отметки сброшены');
    return;
  }
  if (event.target.closest('[data-start-cooking]')) {
    cookingMode = true;
    cookingStepIndex = 0;
    wakeLockNote = '';
    renderRecipeDetail(viewedRecipe);
    dialog.scrollTop = 0;
    $('#recipe-detail [data-cooking-next], #recipe-detail [data-exit-cooking]')?.focus();
    return;
  }
  if (event.target.closest('[data-exit-cooking]')) {
    cookingMode = false;
    await releaseWakeLock();
    if (!viewedRecipe || !$('#recipe-dialog').open) return;
    renderRecipeDetail(viewedRecipe);
    updateRecipeSyncNotice();
    dialog.scrollTop = 0;
    $('#recipe-detail [data-start-cooking]')?.focus();
    return;
  }
  if (event.target.closest('[data-cooking-prev]')) {
    if (cookingStepIndex > 0) cookingStepIndex--;
    renderRecipeDetail(viewedRecipe);
    dialog.scrollTop = 0;
    $('#recipe-detail [data-cooking-prev]')?.focus();
    return;
  }
  if (event.target.closest('[data-cooking-next]')) {
    const total = recipeStepsList(viewedRecipe).length;
    if (cookingStepIndex < total - 1) cookingStepIndex++;
    renderRecipeDetail(viewedRecipe);
    dialog.scrollTop = 0;
    $('#recipe-detail [data-cooking-next], #recipe-detail .cooking-nav .primary')?.focus();
    return;
  }
  if (event.target.closest('[data-toggle-wakelock]')) {
    if (wakeLockSentinel) {
      await releaseWakeLock();
      wakeLockNote = '';
    } else if ('wakeLock' in navigator && window.isSecureContext) {
      try {
        const sentinel = await navigator.wakeLock.request('screen');
        if (!cookingMode || !$('#recipe-dialog').open) { await sentinel.release().catch(()=>{}); return; }
        wakeLockSentinel = sentinel;
        wakeLockNote = '';
        sentinel.addEventListener('release', () => { if (wakeLockSentinel === sentinel) { wakeLockSentinel = null; if (cookingMode && viewedRecipe) renderRecipeDetail(viewedRecipe); } });
      } catch {
        wakeLockNote = 'Не удалось удержать экран включённым в этом браузере.';
      }
    } else {
      wakeLockNote = 'Удержание экрана доступно в браузере по HTTPS.';
    }
    if (cookingMode && viewedRecipe) {
      renderRecipeDetail(viewedRecipe);
      $('#recipe-detail [data-toggle-wakelock]')?.focus();
    }
    return;
  }
  if (event.target.closest('[data-add-to-shopping]')) {
    window.__kroshkaKitchen?.addRecipeToShopping(viewedRecipe, detailServings ?? viewedRecipe.servings);
    return;
  }
  if (event.target.closest('[data-print-recipe]')) {
    window.print();
  }
});
document.addEventListener('keydown',event => {
  if (!cookingMode || !viewedRecipe || !$('#recipe-dialog').open || ['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName)) return;
  if (event.key === 'ArrowRight') {
    const total = recipeStepsList(viewedRecipe).length;
    if (cookingStepIndex < total - 1) { event.preventDefault(); cookingStepIndex++; renderRecipeDetail(viewedRecipe); }
  } else if (event.key === 'ArrowLeft') {
    if (cookingStepIndex > 0) { event.preventDefault(); cookingStepIndex--; renderRecipeDetail(viewedRecipe); }
  }
});
$('#recipe-sync-action').addEventListener('click',() => {
  const current = recipes.find(recipe => recipe.id === viewedRecipe?.id);
  if (!current) { $('#recipe-dialog').close(); return; }
  const dialog = $('#recipe-dialog'), scrollTop = dialog.scrollTop;
  showRecipe(current.id);
  const heading = $('#recipe-detail h2');heading.tabIndex = -1;heading.focus({preventScroll:true});
  dialog.scrollTop = scrollTop;
});
$('#editor-dialog').addEventListener('close',() => {imageRevision++;});
window.addEventListener('resize',() => { if ($('#editor-dialog').open) $$('.step-text').forEach(autoResizeStep); });
$('#editor-dialog').addEventListener('cancel',event=>{event.preventDefault();closeEditor();});
document.addEventListener('keydown',event => { if (event.key === '/' && !event.ctrlKey && !event.metaKey && !event.altKey && !['INPUT','TEXTAREA','SELECT'].includes(document.activeElement.tagName) && !document.querySelector('dialog[open]')) { event.preventDefault(); $('#search').focus(); } });
function clearFieldErrors() {
  $$('#recipe-form [aria-invalid]').forEach(field => {
    field.removeAttribute('aria-invalid');
    field.removeAttribute('aria-describedby');
  });
}
$('#recipe-form').addEventListener('input',event => {
  if (event.target.hasAttribute('aria-invalid')) {
    event.target.removeAttribute('aria-invalid');event.target.removeAttribute('aria-describedby');
  }
});
$('#recipe-form').addEventListener('submit',async event => {
  event.preventDefault();
  const form = event.currentTarget;
  const title = form.elements.title.value.trim();
  const stepInputs = $$('.step-text');
  const steps = stepInputs.map(input => input.value.trim()).filter(Boolean);
  const instructions = steps.join('\n');
  const ingRows = $$('.ingredient-row').filter(row => $('.ingredient-name',row).value.trim() || ($('.ingredient-amount',row).value && $('.ingredient-unit',row).value !== 'по вкусу'));
  const ingredients = ingRows.map(row => ({name:$('.ingredient-name',row).value.trim(),amount:$('.ingredient-amount',row).value,unit:$('.ingredient-unit',row).value}));
  clearFieldErrors();$('#form-error').textContent = '';
  const badFields = [];
  if (!title) badFields.push(form.elements.title);
  const timeNum = Number(form.elements.time.value);
  if (!form.elements.time.value || !Number.isFinite(timeNum) || timeNum < 1 || timeNum > 2880) badFields.push(form.elements.time);
  const servNum = Number(form.elements.servings.value);
  if (!form.elements.servings.value || !Number.isFinite(servNum) || servNum < 1 || servNum > 100) badFields.push(form.elements.servings);
  if (!ingredients.length) badFields.push($('.ingredient-name') || form.elements.title);
  ingRows.forEach(row => {
    const nameEl = $('.ingredient-name',row);
    const amtEl = $('.ingredient-amount',row);
    const unitEl = $('.ingredient-unit',row);
    if (!nameEl.value.trim()) badFields.push(nameEl);
    if (unitEl.value !== 'по вкусу') {
      const val = Number(amtEl.value);
      if (amtEl.value === '' || !Number.isFinite(val) || val <= 0) badFields.push(amtEl);
    }
  });
  if (!steps.length) badFields.push(stepInputs[0] || form.elements.title);
  if (badFields.length) {
    const msg = !title
      ? 'Укажите название блюда.'
      : badFields.includes(form.elements.time)
        ? 'Укажите время приготовления от 1 до 2880 минут.'
        : badFields.includes(form.elements.servings)
          ? 'Укажите количество порций от 1 до 100.'
          : !ingredients.length
            ? 'Добавьте хотя бы один ингредиент.'
            : !steps.length
              ? 'Опишите хотя бы один шаг приготовления.'
              : 'Проверьте название и количество у заполненных ингредиентов.';
    $('#form-error').textContent = msg;
    badFields.forEach(field => {field.setAttribute('aria-invalid','true');field.setAttribute('aria-describedby','form-error');});
    badFields[0].scrollIntoView({behavior:'smooth',block:'center'});
    badFields[0].focus({preventScroll:true});
    return;
  }
  const existing = recipes.find(r => r.id === editingId);
  const snapshot = editingSnapshot;
  const showConflict = () => {
    $('#form-error').textContent = 'Этот рецепт изменили на другом устройстве. Сохраните свою версию как копию, чтобы сохранить оба варианта.';
    $('#save-copy').hidden = false;
  };
  if (editingId && JSON.stringify(existing) !== snapshot) { showConflict();return; }
  const recipe = {id:editingId || (crypto.randomUUID?crypto.randomUUID():`${Date.now()}-${Math.random().toString(36).slice(2)}`),title,instructions,steps,ingredients,image:draftImage,favorite:existing?.favorite || false,createdAt:existing?.createdAt || Date.now()};
  recipe.shelf=editingShelf;
  recipe.cookingMethods=$$('input[name=cookingMethods]:checked',form).map(input=>input.value);
  recipe.equipment=$$('input[name=equipment]:checked',form).map(input=>input.value);
  recipe.isPreparation=form.elements.isPreparation.checked;
  for(const key of ['catalogId','recipeKind','sourceTitle','sourceUrl'])if(existing&&existing[key]!==undefined)recipe[key]=existing[key];
  for (const key of ['time','servings']) recipe[key] = Number(form.elements[key].value);
  for (const key of ['meal','size','macro','meat']) recipe[key] = form.elements[key].value;
  for (const key of ['calories','protein','fat','carbs']) recipe[key] = form.elements[key].value === '' ? null : Number(form.elements[key].value);
  const generation = libraryGeneration;
  const imageAttempt = imageRevision;
  const editorIsCurrent = () => generation === libraryGeneration && imageAttempt === imageRevision && $('#editor-dialog').open;
  const saveButton = $('[type=submit]',form);
  const originalSaveHtml = saveButton.innerHTML;
  const restoreSave = () => { saveButton.disabled = false; saveButton.innerHTML = originalSaveHtml; };
  saveButton.disabled = true;
  saveButton.textContent = authState.photosEnabled && draftUpload && !draftUpload.reference ? 'Загружаем фото…' : 'Сохраняем…';
  const upload = authState.photosEnabled && draftUpload;
  if (upload) {
    try {
      if (!upload.reference) {
        const blob = await (await fetch(recipe.image)).blob();
        if (!editorIsCurrent()) {
          if (generation === libraryGeneration) restoreSave();
          return;
        }
        const result = await api('/api/photos/' + upload.id, {
          method: 'PUT', headers: {'Content-Type': blob.type}, body: blob, signal: photoRequests.signal, redirect: 'error'
        });
        if (result.image !== 'photo:' + upload.id) throw new Error('Не удалось подтвердить загрузку фотографии.');
        upload.reference = result.image;
      }
      recipe.image = upload.reference;
      if (!editorIsCurrent()) { restoreSave();return; }
    } catch(error) {
      if (editorIsCurrent()) $('#form-error').textContent = error.message;
      if (generation === libraryGeneration) restoreSave();
      return;
    }
  }
  saveButton.textContent = 'Сохраняем…';
  let editConflict = false;
  const update = current => {
    if (upload && !editorIsCurrent()) return null;
    if (!existing) return [recipe,...current];
    // An intervening refresh can advance the revision while this save waits in the queue.
    editConflict = JSON.stringify(current.find(r => r.id === recipe.id)) !== snapshot;
    if (editConflict) return null;
    return current.map(r => r.id === recipe.id ? recipe : r);
  };
  const saved = await persist(update);
  if (generation !== libraryGeneration) return;
  if (upload && !editorIsCurrent()) {
    restoreSave();
    if (saved) render();
    return;
  }
  if (saved) { formDirty=false;$('#editor-dialog').close(); state.collection = recipe.shelf==='trial'?'trial':'all'; state.query = ''; $('#search').value = ''; resetFilters(); state.sort = 'newest'; $('#sort').value = 'newest'; render(); toast(existing ? 'Изменения сохранены' : recipe.shelf === 'trial' ? 'Сохранено в «Блюда на пробу»' : 'Рецепт добавлен в вашу книгу'); }
  else if (editConflict) showConflict();
  else $('#form-error').textContent = lastSaveError || (isCloudMode() ? 'Рецепт не сохранён. Проверьте интернет и попробуйте ещё раз.' : 'Рецепт не сохранён. Проверьте соединение с Mac и попробуйте ещё раз.');
  restoreSave();
});
async function handleRecipeImageFile(file) {
  if (!file) return;
  $('#photo-error').textContent = '';
  if (!photoMime.has(file.type) || file.size > 15 * 1024 * 1024) { $('#photo-error').textContent = 'Выберите JPG, PNG или WebP размером до 15 МБ'; return; }
  const rev = ++imageRevision;
  try {
    const bitmap = await createImageBitmap(file);
    const scale = Math.min(1,1000 / Math.max(bitmap.width,bitmap.height));
    const canvas = document.createElement('canvas'); canvas.width = Math.round(bitmap.width * scale); canvas.height = Math.round(bitmap.height * scale);
    const context = canvas.getContext('2d'); context.fillStyle = '#ffffff'; context.fillRect(0,0,canvas.width,canvas.height);
    context.drawImage(bitmap,0,0,canvas.width,canvas.height); bitmap.close();
    if (rev !== imageRevision || !$('#editor-dialog').open) return;
    draftImage = canvas.toDataURL('image/jpeg',.8);
    draftUpload = authState.photosEnabled ? {id: crypto.randomUUID()} : null;
    formDirty=true;updateImagePreview();syncEditorControls();announce('Фотография добавлена');
  } catch { if (rev === imageRevision && $('#editor-dialog').open) $('#photo-error').textContent = 'Не удалось открыть изображение'; }
}
$('#choose-image').addEventListener('click',() => $('#image-upload').click());
$('#choose-image').addEventListener('dragover',event => { event.preventDefault(); event.currentTarget.classList.add('is-dragover'); });
$('#choose-image').addEventListener('dragleave',event => { event.currentTarget.classList.remove('is-dragover'); });
$('#choose-image').addEventListener('drop',async event => {
  event.preventDefault();
  event.currentTarget.classList.remove('is-dragover');
  const file = event.dataTransfer?.files?.[0];
  if (file) await handleRecipeImageFile(file);
});
$('#editor-dialog').addEventListener('paste',async event => {
  if (!$('#editor-dialog').open) return;
  const item = [...(event.clipboardData?.items || [])].find(i => i.kind === 'file' && photoMime.has(i.type));
  if (!item) return;
  event.preventDefault();
  await handleRecipeImageFile(item.getAsFile());
});
$('#image-upload').addEventListener('change',async event => {
  const file = event.target.files[0]; if (!file) return;
  try { await handleRecipeImageFile(file); }
  finally { if (event.target.files[0] === file) event.target.value = ''; }
});
$('#remove-image').addEventListener('click',() => { imageRevision++;formDirty=true;draftImage = '';draftUpload = null; $('#image-upload').value = ''; updateImagePreview();syncEditorControls();$('#photo-error').textContent='';$('#choose-image').focus();announce('Фотография удалена'); });
async function downloadPhoto(image, generation) {
  if (generation !== libraryGeneration) throw new Error('Сеанс завершён.');
  const response = await fetch(photoPath(image),{cache:'no-store',signal:photoRequests.signal,redirect:'error'});
  if (response.status === 401) endSession(generation);
  const mime = response.headers.get('content-type');
  if (!response.ok || !photoMime.has(mime)) throw new Error('Не удалось получить фотографию.');
  const blob = await response.blob();
  const prefixLength = ('data:' + mime + ';base64,').length;
  if (!blob.size || 4 * Math.ceil(blob.size / 3) + prefixLength > maxInlinePhotoLength) throw new Error('Фотография не помещается в прежний формат копии.');
  return new Promise((resolve,reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(new Error('Не удалось прочитать фотографию.'));
    reader.readAsDataURL(blob);
  });
}
let exportUrl;
$('#export-data').addEventListener('click',async () => {
  const generation = libraryGeneration;
  const button = $('#export-data');
  button.disabled = true;
  try {
    const snapshot = recipes;
    const header = JSON.stringify({version:1,exportedAt:new Date().toISOString()});
    const parts = [header.slice(0,-1) + ',"recipes":['];
    const encoder = new TextEncoder();
    let size = encoder.encode(parts[0]).length + 2;
    for (const recipe of snapshot) {
      const portable = photoPath(recipe.image)
        ? {...recipe,image:await downloadPhoto(recipe.image,generation)}
        : recipe;
      if (generation !== libraryGeneration) return;
      const part = (parts.length === 1 ? '' : ',') + JSON.stringify(portable);
      size += encoder.encode(part).length;
      if (size > maxBackupBytes) throw new Error('Книга превышает 64 МБ. Полная копия не скачана.');
      parts.push(part);
    }
    parts.push(']}');
    if (exportUrl) URL.revokeObjectURL(exportUrl);
    const url = URL.createObjectURL(new Blob(parts,{type:'application/json'}));
    exportUrl = url;
    const link = document.createElement('a'); link.href = url; link.download = 'kroshka-recipes.json'; link.click();
    setTimeout(() => { URL.revokeObjectURL(url);if (exportUrl === url) exportUrl = undefined; },1000);
    toast('Книга рецептов скачана');
  } catch(error) {
    if (generation === libraryGeneration) toast(error.message);
  } finally {
    if (generation === libraryGeneration) button.disabled = false;
  }
});
$('#auth-form').addEventListener('submit',async event=>{
  event.preventDefault();$('#auth-error').textContent='';
  const password=$('#family-password').value;
  if(authState.needsSetup&&password!==$('#confirm-password').value){$('#auth-error').textContent='Пароли не совпадают.';return;}
  $('#auth-submit').disabled=true;
  try {await api(authState.needsSetup?'/api/setup':'/api/login',{method:'POST',body:JSON.stringify({password})});$('#auth-form').reset();await connect();}
  catch(error){$('#auth-error').textContent=error.message;}
  finally{$('#auth-submit').disabled=false;}
});
$('#retry-connection').addEventListener('click',connect);
$('#logout').addEventListener('click',async()=>{
  const generation = libraryGeneration;
  const button = $('#logout');
  button.disabled = true;
  try {
    await api('/api/logout',{method:'POST',body:'{}'});
    endSession(generation);
  } catch(error) { if (generation === libraryGeneration) toast(error.message); }
  finally { if (generation === libraryGeneration) button.disabled = false; }
});
$('#recipe-form').addEventListener('input',event => {
  formDirty = true;
  if (event.target.matches('.step-text')) autoResizeStep(event.target);
  syncEditorControls();
});
$('#recipe-form').addEventListener('change',() => { formDirty = true; syncEditorControls(); });
$('#editor-dialog').addEventListener('keydown',event => {
  if ((event.metaKey || event.ctrlKey) && event.key === 'Enter' && $('#editor-dialog').open) {
    event.preventDefault();
    $('#recipe-form').requestSubmit();
  }
});
$$('[data-shelf-choice]').forEach(btn => btn.addEventListener('click',() => {
  editingShelf = btn.dataset.shelfChoice === 'trial' ? 'trial' : 'main';
  formDirty = true;
  syncEditorControls();
}));
$$('[data-meal-pill]').forEach(btn => btn.addEventListener('click',() => {
  $('#recipe-form').elements.meal.value = btn.dataset.mealPill;
  formDirty = true;
  syncEditorControls();
}));
$$('[data-time-preset]').forEach(btn => btn.addEventListener('click',() => {
  $('#recipe-form').elements.time.value = btn.dataset.timePreset;
  formDirty = true;
  syncEditorControls();
}));
$$('[data-editor-servings-delta]').forEach(btn => btn.addEventListener('click',() => {
  const input = $('#recipe-form').elements.servings;
  const cur = Number(input.value) || 1;
  input.value = String(Math.min(100, Math.max(1, cur + Number(btn.dataset.editorServingsDelta))));
  formDirty = true;
  syncEditorControls();
}));
$('#toggle-paste-ingredients').addEventListener('click',() => {
  const box = $('#paste-ingredients-box');
  box.hidden = !box.hidden;
  $('#toggle-paste-ingredients').setAttribute('aria-expanded', String(!box.hidden));
  if (!box.hidden) $('#paste-ingredients-text').focus();
});
$('#cancel-paste-ingredients').addEventListener('click',() => {
  $('#paste-ingredients-box').hidden = true;
  $('#toggle-paste-ingredients').setAttribute('aria-expanded', 'false');
});
$('#apply-paste-ingredients').addEventListener('click',() => {
  const items = parseIngredientsText($('#paste-ingredients-text').value);
  if (!items.length) { toast('Сначала вставьте хотя бы одну строку'); return; }
  // Replace single empty starter row cleanly instead of leaving it blank on top
  const rows = $$('.ingredient-row');
  if (rows.length === 1 && !$('.ingredient-name',rows[0]).value.trim() && !$('.ingredient-amount',rows[0]).value) {
    rows[0].remove();
  }
  items.forEach(addIngredientRow);
  $('#paste-ingredients-text').value = '';
  $('#paste-ingredients-box').hidden = true;
  $('#toggle-paste-ingredients').setAttribute('aria-expanded', 'false');
  formDirty = true;
  syncEditorControls();
  toast(`Добавлено ингредиентов: ${items.length}`);
});
$('#toggle-paste-steps').addEventListener('click',() => {
  const box = $('#paste-steps-box');
  box.hidden = !box.hidden;
  $('#toggle-paste-steps').setAttribute('aria-expanded', String(!box.hidden));
  if (!box.hidden) $('#paste-steps-text').focus();
});
$('#cancel-paste-steps').addEventListener('click',() => {
  $('#paste-steps-box').hidden = true;
  $('#toggle-paste-steps').setAttribute('aria-expanded', 'false');
});
$('#apply-paste-steps').addEventListener('click',() => {
  const parsed = parseStepsText($('#paste-steps-text').value);
  if (!parsed.length) { toast('Сначала вставьте текст шагов'); return; }
  const rows = $$('.step-row');
  if (rows.length === 1 && !$('.step-text',rows[0]).value.trim()) rows[0].remove();
  parsed.forEach(addStep);
  $('#paste-steps-text').value = '';
  $('#paste-steps-box').hidden = true;
  $('#toggle-paste-steps').setAttribute('aria-expanded', 'false');
  formDirty = true;
  syncEditorControls();
  toast(`Добавлено шагов: ${parsed.length}`);
});
$('#save-copy').addEventListener('click',()=>{editingId=null;editingSnapshot=null;$('#recipe-form').requestSubmit();});
$('#add-step').addEventListener('click',()=>{addStep();formDirty=true;syncEditorControls();$$('.step-text').at(-1).focus();});
$('#step-rows').addEventListener('click',event=>{const button=event.target.closest('[data-step-action]');if(!button)return;const row=button.closest('.step-row');if(button.dataset.stepAction==='delete'&&$$('.step-row').length>1)row.remove();if(button.dataset.stepAction==='up'&&row.previousElementSibling)row.previousElementSibling.before(row);if(button.dataset.stepAction==='down'&&row.nextElementSibling)row.nextElementSibling.after(row);renumberSteps();formDirty=true;syncEditorControls();});
$('#ingredient-rows').addEventListener('keydown',event=>{if(event.key==='Enter'&&!event.metaKey&&!event.ctrlKey&&event.target.matches('input,select')){event.preventDefault();addIngredientRow();formDirty=true;syncEditorControls();$$('.ingredient-name').at(-1).focus();}});
$$('[data-editor-section]').forEach(button=>button.addEventListener('click',()=>{
  const target=document.getElementById(button.dataset.editorSection);
  const layout=$('.editor-layout');
  if(target&&layout){
    const layoutTop=layout.getBoundingClientRect().top;
    const targetTop=target.getBoundingClientRect().top;
    layout.scrollTo({top:Math.max(0,layout.scrollTop+(targetTop-layoutTop)-14),behavior:'smooth'});
  }
  $$('[data-editor-section]').forEach(b=>b.classList.toggle('is-active',b===button));
}));
$('.editor-layout')?.addEventListener('scroll',()=>{
  const layout=$('.editor-layout');
  const layoutTop=layout.getBoundingClientRect().top;
  const ids=['recipe-basics','recipe-ingredients','recipe-steps','recipe-settings'];
  let activeId=ids[0];
  for(const id of ids){
    const el=document.getElementById(id);
    if(el&&el.getBoundingClientRect().top-layoutTop<=90)activeId=id;
  }
  $$('[data-editor-section]').forEach(b=>b.classList.toggle('is-active',b.dataset.editorSection===activeId));
},{passive:true});
window.addEventListener('beforeunload',event=>{if(formDirty&&$('#editor-dialog').open){event.preventDefault();event.returnValue='';}});
async function importRecipes(incoming,migration=false) {
  if(!Array.isArray(incoming)||incoming.length>10000||incoming.some(r=>!r||typeof r.id!=='string'||typeof r.title!=='string'||!Array.isArray(r.ingredients)||typeof r.instructions!=='string'||photoPath(r.image))){toast('В файле нет подходящих рецептов. Выберите копию, скачанную из «Крошки».');return;}
  if(!confirm(`Добавить рецепты в семейную книгу (${incoming.length})? При совпадении изменённого рецепта будет создана копия.`))return;
  const generation = libraryGeneration;
  const matchingIds = new Set(incoming.filter(recipe => inlinePhoto.test(recipe.image)).map(recipe => recipe.id));
  const compared = new Map();
  const canonicalImage = image => image.replace(/\s/g,'').replace(/=+$/,'');
  try {
    for (const recipe of recipes) {
      if (!matchingIds.has(recipe.id) || !photoPath(recipe.image) || compared.has(recipe.image)) continue;
      compared.set(recipe.image, canonicalImage(await downloadPhoto(recipe.image,generation)));
    }
  } catch(error) {
    if (generation === libraryGeneration) toast('Не удалось сверить фотографии. Рецепты не загружены.');
    return false;
  }
  if (generation !== libraryGeneration) return false;
  let added=0;
  const success=await persist(current=>{
    const result=[...current];
    for(const recipe of incoming){
      const match=result.find(r=>r.id===recipe.id);
      let comparable = match;
      if (match && inlinePhoto.test(recipe.image)) {
        if (photoPath(match.image)) {
          if (!compared.has(match.image)) throw new Error('Книгу изменили на другом устройстве. Повторите загрузку рецептов.');
          if (compared.get(match.image) === canonicalImage(recipe.image)) comparable = {...match,image:recipe.image};
        } else if (inlinePhoto.test(match.image) && canonicalImage(match.image) === canonicalImage(recipe.image)) {
          comparable = {...match,image:recipe.image};
        }
      }
      if(comparable&&JSON.stringify(comparable)===JSON.stringify(recipe))continue;
      const copy={...recipe};
      if(match){copy.id=`${Date.now()}-${Math.random().toString(36).slice(2)}`;copy.title=(copy.title+' (копия)').slice(0,100);copy.createdAt=Date.now();}
      result.push(copy);added++;
    }
    return result;
  });
  if(success && generation === libraryGeneration){
    if(migration){try{const previous=JSON.parse(localStorage.getItem('kroshka-migrated-v2')||'[]');localStorage.setItem('kroshka-migrated-v2',JSON.stringify([...new Set([...(Array.isArray(previous)?previous:[]),...incoming.map(legacyFingerprint)])]));}catch{}}
    render();
    await findLegacyRecipes(generation);
    if (generation === libraryGeneration) toast(`Добавлено рецептов: ${added}`);
  }
  return success;
}
$('#import-data').addEventListener('click',()=>$('#import-file').click());
$('#import-file').addEventListener('change',async event=>{
  const generation = libraryGeneration;
  const file=event.target.files[0];if(!file)return;
  try{
    if(file.size>maxBackupBytes)throw new Error('size');
    const parsed=JSON.parse(await file.text());
    if (generation === libraryGeneration) await importRecipes(Array.isArray(parsed)?parsed:parsed.recipes);
  }catch{
    if (generation === libraryGeneration) toast('Не удалось прочитать файл. Нужна JSON-копия книги рецептов до 64 МБ.');
  }finally{
    if (generation === libraryGeneration && event.target.files[0] === file) event.target.value='';
  }
});
$('#migrate-recipes').addEventListener('click',()=>importRecipes(legacyRecipes,true));
$('#open-connection').addEventListener('click',async()=>{
  const generation = libraryGeneration;
  $('#connection-links').textContent=isCloudMode()?'Загружаем ссылку…':'Ищем адрес домашнего Mac…';$('#connection-dialog').showModal();
  try{const result=await api('/api/connection');if (generation !== libraryGeneration) return;const urls=result.urls.length?result.urls:[location.origin];$('#connection-links').innerHTML=urls.map(url=>`<div class="connection-address"><code>${escapeHTML(url)}</code><button class="button" data-copy-url="${escapeHTML(url)}">Скопировать</button></div>`).join('');}catch(error){if (generation === libraryGeneration) $('#connection-links').textContent=error.message;}
});
$('#connection-links').addEventListener('click',async event=>{const button=event.target.closest('[data-copy-url]');if(!button)return;try{if(navigator.clipboard&&window.isSecureContext)await navigator.clipboard.writeText(button.dataset.copyUrl);else{const field=document.createElement('textarea');field.value=button.dataset.copyUrl;$('#connection-dialog').append(field);field.select();if(!document.execCommand('copy'))throw new Error('copy');field.remove();}button.textContent='Скопировано';}catch{toast('Выделите адрес и скопируйте его вручную.');}});
setInterval(async()=>{
  const generation = libraryGeneration;
  if(syncingGeneration===generation||document.hidden||$('#app-shell').hidden)return;
  syncingGeneration = generation;
  try {await writeQueue;await refreshLibrary(false, generation);}
  catch {if (generation === libraryGeneration) $('#connection-status').textContent=offlineStatusText();}
  finally {if (syncingGeneration === generation) syncingGeneration = undefined;}
},5000);
window.addEventListener('online',()=>{if (!$('#app-shell').hidden) refreshLibrary().catch(()=>{});});
document.addEventListener('visibilitychange',()=>{
  if (!document.hidden && !$('#app-shell').hidden) refreshLibrary().catch(()=>{});
  if (document.hidden && wakeLockSentinel) releaseWakeLock();
});
const motionPreference=window.matchMedia('(prefers-reduced-motion: reduce)');
const svgCatMotion=document.documentElement.dataset.catMotion==='smil';
if(!svgCatMotion)$$('.cat-mascot, .cat-mascot>g').forEach(group=>group.removeAttribute('filter'));
function updateCatMotion(){
  $$('.cat-motion-animation').forEach(animation=>{
    const play=svgCatMotion&&!motionPreference.matches;
    if(!play)animation.parentElement.setAttribute('scale','0');
    try{if(play)animation.beginElement();else animation.endElement();}catch{/* Static artwork remains usable if SVG animation is unsupported. */}
  });
}
motionPreference.addEventListener('change',updateCatMotion);updateCatMotion();
let deferredInstallPrompt = null;
let startupShortcutApplied = false;
function isStandaloneApp() {
  return window.matchMedia('(display-mode: standalone)').matches || window.navigator.standalone === true;
}
function syncInstallButton() {
  const button = $('#install-app');
  if (button) button.hidden = isStandaloneApp() || !deferredInstallPrompt;
}
function applyStartupShortcut() {
  if (startupShortcutApplied) return;
  startupShortcutApplied = true;
  const params = new URLSearchParams(location.search);
  const action = params.get('action');
  const collection = params.get('collection');
  if (!action && !collection) return;
  if (['all', 'favorites', 'trial'].includes(collection)) {
    state.collection = collection;
    $('#filter-meal').value = '';
    render();
  }
  if (action === 'add') openEditor();
  else if (action === 'catalog') openCatalog();
  try { history.replaceState(null, '', location.pathname); } catch {}
}
window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  deferredInstallPrompt = event;
  syncInstallButton();
});
window.addEventListener('appinstalled', () => {
  deferredInstallPrompt = null;
  syncInstallButton();
  toast('«Крошка» установлена на устройство');
});
$('#install-app')?.addEventListener('click', async () => {
  if (!deferredInstallPrompt) return;
  const promptEvent = deferredInstallPrompt;
  deferredInstallPrompt = null;
  syncInstallButton();
  try { await promptEvent.prompt(); await promptEvent.userChoice; } catch {}
});
$$('[data-mbn-collection]').forEach(el => el.addEventListener('click', () => {
  state.collection = el.dataset.mbnCollection;
  $('#filter-meal').value = '';
  render();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}));
$('#mbn-add')?.addEventListener('click', () => openEditor());
$('#mbn-theme')?.addEventListener('click', () => $('#theme-dialog')?.showModal());
$('#mbn-catalog')?.addEventListener('click', () => openCatalog());
syncInstallButton();
if('serviceWorker' in navigator&&window.isSecureContext){
  let waitingWorker=null;
  let updateReloading=false;
  let updateDismissed=false;
  const banner=$('#update-banner');
  const showUpdate=worker=>{
    if(!worker||updateDismissed||!banner)return;
    waitingWorker=worker;
    banner.hidden=false;
  };
  $('#update-reload')?.addEventListener('click',()=>{
    if(waitingWorker)waitingWorker.postMessage({type:'SKIP_WAITING'});
    else location.reload();
  });
  $('#update-dismiss')?.addEventListener('click',()=>{
    updateDismissed=true;
    if(banner)banner.hidden=true;
  });
  navigator.serviceWorker.addEventListener('controllerchange',()=>{
    if(updateReloading)return;
    updateReloading=true;
    location.reload();
  });
  navigator.serviceWorker.register('/sw.js').then(reg=>{
    if(reg.waiting&&navigator.serviceWorker.controller)showUpdate(reg.waiting);
    reg.addEventListener('updatefound',()=>{
      const worker=reg.installing;
      if(!worker)return;
      worker.addEventListener('statechange',()=>{
        if(worker.state==='installed'&&navigator.serviceWorker.controller)showUpdate(worker);
      });
    });
    document.addEventListener('visibilitychange',()=>{ if(!document.hidden)reg.update().catch(()=>{}); });
    setInterval(()=>{ if(!document.hidden)reg.update().catch(()=>{}); },15*60*1000);
  }).catch(()=>{});
}
  // Unified Back / Android edge-swipe handler (used by Capacitor MainActivity & popstate).
  const openDialogStack = [];
  let backGuardActive = false;
  let historyPushed = false;
  let ignoringPop = false;
  function trackDialogState(dialog) {
    const idx = openDialogStack.indexOf(dialog);
    if (dialog.open && idx === -1) openDialogStack.push(dialog);
    else if (!dialog.open && idx !== -1) openDialogStack.splice(idx, 1);
    const anyOpen = openDialogStack.length > 0 || Boolean(document.querySelector('dialog[open]'));
    if (anyOpen && !historyPushed && !ignoringPop) {
      historyPushed = true;
      try { history.pushState({ kroshkaModal: true }, ''); } catch {}
    } else if (!anyOpen) {
      historyPushed = false;
    }
  }
  const dialogObserver = new MutationObserver(mutations => {
    for (const m of mutations) {
      if (m.type === 'attributes' && m.attributeName === 'open' && m.target instanceof HTMLDialogElement) {
        trackDialogState(m.target);
      }
    }
  });
  $$('dialog').forEach(d => dialogObserver.observe(d, { attributes: true, attributeFilter: ['open'] }));
  const bodyDialogObserver = new MutationObserver(mutations => {
    for (const m of mutations) {
      for (const node of m.addedNodes) {
        if (node instanceof HTMLDialogElement) {
          dialogObserver.observe(node, { attributes: true, attributeFilter: ['open'] });
          if (node.open) trackDialogState(node);
        }
      }
    }
  });
  bodyDialogObserver.observe(document.body, { childList: true });
  window.__kroshkaHandleBack = () => {
    if (backGuardActive) return true;
    backGuardActive = true;
    try {
      const glassPicker = document.getElementById('glass-select-dialog');
      if (glassPicker?.open) { glassPicker.close(); return true; }
      if ($('#recipe-dialog').open && cookingMode && viewedRecipe) {
        cookingMode = false;
        releaseWakeLock();
        renderRecipeDetail(viewedRecipe);
        updateRecipeSyncNotice();
        return true;
      }
      const pickerWrap = document.getElementById('planner-picker-wrap');
      if ($('#planner-dialog')?.open && pickerWrap && !pickerWrap.hidden) {
        pickerWrap.hidden = true;
        return true;
      }
      const top = [...openDialogStack].reverse().find(d => d.open) || $$('dialog[open]').at(-1);
      if (top) {
        if (top.id === 'editor-dialog') closeEditor();
        else top.close();
        return true;
      }
      return false;
    } finally {
      setTimeout(() => { backGuardActive = false; }, 60);
    }
  };
  window.addEventListener('popstate', () => {
    ignoringPop = true;
    const handled = window.__kroshkaHandleBack();
    if (handled && document.querySelector('dialog[open]')) {
      historyPushed = true;
      try { history.pushState({ kroshkaModal: true }, ''); } catch {}
    } else {
      historyPushed = false;
    }
    setTimeout(() => { ignoringPop = false; }, 0);
  });
  window.__kroshkaKitchenHost = {
  getRecipes: () => recipes,
  getRecipeById: id => recipes.find(r => r.id === id) || null,
  openRecipe: id => showRecipe(id),
  toast,
};
await connect();
})().catch(() => { document.querySelector('#auth-description').textContent='Не удалось открыть книгу. Запустите приложение «Крошка» на Mac и попробуйте ещё раз.';document.querySelector('#retry-connection').hidden=false; });
