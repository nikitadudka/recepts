/* Kitchen tools for «Крошка»: smart step cooking timers, shopping list & 7-day meal planner.
   Persisted locally on the device (zero DB schema changes; cleanly swappable to cloud sync later). */
(() => {
  const STORAGE_KEY = 'kroshka-kitchen-v1';
  const DAYS = [
    { key: 'mon', label: 'Понедельник', short: 'Пн' },
    { key: 'tue', label: 'Вторник', short: 'Вт' },
    { key: 'wed', label: 'Среда', short: 'Ср' },
    { key: 'thu', label: 'Четверг', short: 'Чт' },
    { key: 'fri', label: 'Пятница', short: 'Пт' },
    { key: 'sat', label: 'Суббота', short: 'Сб' },
    { key: 'sun', label: 'Воскресенье', short: 'Вс' },
  ];
  const SLOTS = [
    { key: 'breakfast', label: 'Завтрак' },
    { key: 'lunch', label: 'Обед' },
    { key: 'dinner', label: 'Ужин' },
  ];

  const host = () => window.__kroshkaKitchenHost || { getRecipes: () => [], getRecipeById: () => null, openRecipe: () => {}, toast: () => {} };
  const esc = v => String(v ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const norm = s => String(s || '').toLowerCase().replaceAll('ё', 'е').replace(/[^\p{L}\p{N}\s]/gu, ' ').replace(/\s+/g, ' ').trim();

  function loadState() {
    try {
      const raw = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
      if (raw && Array.isArray(raw.shopping) && raw.plan && typeof raw.plan === 'object') return raw;
    } catch {}
    return { shopping: [], plan: {} };
  }
  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
    updateBadges();
  }

  const state = loadState();
  let timers = []; // { id, label, totalSec, endAt, pausedSec, done, alerted }
  let timerInterval = 0;
  let pickerTarget = null; // { day, slot }
  let pickerQuery = '';

  /* -------------------- 1. Smart Russian step timers -------------------- */
  function parseStepTimers(text) {
    const s = String(text || '');
    const results = [];
    const seen = new Set();
    const push = (seconds, label) => {
      if (!seconds || seconds < 5 || seconds > 24 * 3600 || seen.has(seconds)) return;
      seen.add(seconds);
      results.push({ seconds: Math.round(seconds), label });
    };

    // Pattern: "1 час 20 минут" / "2 ч 30 мин"
    for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:ч|час\p{L}*)\s*(?:(\d+)\s*(?:мин\p{L}*))?/giu)) {
      const hrs = Number(m[1].replace(',', '.'));
      const mins = m[2] ? Number(m[2]) : 0;
      const total = hrs * 3600 + mins * 60;
      const lbl = mins ? `${m[1]} ч ${mins} мин` : `${m[1]} ч`;
      push(total, lbl);
    }
    // Pattern: "20–25 минут" / "5 мин" / "3–4 минуты"
    for (const m of s.matchAll(/(\d+(?:[.,]\d+)?)(?:\s*[-–—]\s*(\d+(?:[.,]\d+)?))?\s*(мин(?:ут\p{L}*)?|сек(?:унд\p{L}*)?)(?![а-яё])/giu)) {
      const num = Number(m[1].replace(',', '.'));
      const isSec = /^сек/i.test(m[3]);
      const secs = isSec ? num : num * 60;
      const label = m[2] ? `${m[1]}–${m[2]} ${isSec ? 'сек' : 'мин'}` : `${m[1]} ${isSec ? 'сек' : 'мин'}`;
      push(secs, label);
    }
    return results.slice(0, 3);
  }

  function formatClock(sec) {
    const s = Math.max(0, Math.ceil(sec));
    const h = Math.floor(s / 3600);
    const m = Math.floor((s % 3600) / 60);
    const r = s % 60;
    const p = n => String(n).padStart(2, '0');
    return h > 0 ? `${h}:${p(m)}:${p(r)}` : `${p(m)}:${p(r)}`;
  }

  function playChime() {
    try {
      const AudioCtx = window.AudioContext || window.webkitAudioContext;
      if (!AudioCtx) return;
      const ctx = new AudioCtx();
      [0, 0.28, 0.56].forEach((offset, i) => {
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.value = i === 2 ? 1046.5 : 880;
        gain.gain.setValueAtTime(0.001, ctx.currentTime + offset);
        gain.gain.exponentialRampToValueAtTime(0.18, ctx.currentTime + offset + 0.03);
        gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + offset + 0.5);
        osc.connect(gain);
        gain.connect(ctx.destination);
        osc.start(ctx.currentTime + offset);
        osc.stop(ctx.currentTime + offset + 0.55);
      });
    } catch {}
    try { navigator.vibrate?.([200, 100, 200, 100, 300]); } catch {}
  }

  function ensureTimerDock() {
    let dock = document.getElementById('kitchen-timer-dock');
    if (!dock) {
      dock = document.createElement('div');
      dock.id = 'kitchen-timer-dock';
      dock.className = 'kitchen-timer-dock';
      dock.setAttribute('aria-live', 'polite');
      document.body.append(dock);
      dock.addEventListener('click', handleTimerClick);
    }
    return dock;
  }

  function handleTimerClick(event) {
        const btn = event.target.closest('[data-timer-action]');
        if (!btn) return;
        const id = btn.dataset.timerId;
        const t = timers.find(x => x.id === id);
        if (!t) return;
        const action = btn.dataset.timerAction;
        if (action === 'toggle') {
          if (t.done) { removeTimer(id); return; }
          if (t.pausedSec !== null) {
            t.endAt = Date.now() + t.pausedSec * 1000;
            t.pausedSec = null;
          } else {
            t.pausedSec = Math.max(1, (t.endAt - Date.now()) / 1000);
          }
          renderTimers();
        } else if (action === 'plus') {
          t.done = false;
          t.alerted = false;
          if (t.pausedSec !== null) t.pausedSec += 60;
          else t.endAt = Math.max(Date.now(), t.endAt) + 60000;
          renderTimers();
        } else if (action === 'stop') {
          removeTimer(id);
        }
  }

  function removeTimer(id) {
    timers = timers.filter(t => t.id !== id);
    renderTimers();
    if (!timers.length && timerInterval) {
      clearInterval(timerInterval);
      timerInterval = 0;
    }
  }

  function startTimer(seconds, label) {
    const id = `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    timers.push({ id, label: String(label || 'Таймер'), totalSec: seconds, endAt: Date.now() + seconds * 1000, pausedSec: null, done: false, alerted: false });
    if (!timerInterval) timerInterval = setInterval(tickTimers, 500);
    renderTimers();
    host().toast(`Таймер запущен: ${formatClock(seconds)}`);
  }

  function tickTimers() {
    const now = Date.now();
    for (const t of timers) {
      if (t.pausedSec !== null || t.done) continue;
      if (t.endAt <= now) {
        t.done = true;
        if (!t.alerted) {
          t.alerted = true;
          playChime();
          host().toast(`Время вышло: ${t.label}`);
        }
      }
    }
    renderTimers();
  }

  function renderTimers() {
    const dock = ensureTimerDock();
    const cookSlot = document.getElementById('cooking-active-timers');
    const now = Date.now();
    const html = timers.map(t => {
      const rem = t.done ? 0 : t.pausedSec !== null ? t.pausedSec : Math.max(0, (t.endAt - now) / 1000);
      const isPaused = t.pausedSec !== null && !t.done;
      return `<div class="timer-pill ${t.done ? 'is-done' : ''}">
        <div class="timer-pill-info">
          <span class="timer-pill-label">${esc(t.label)}</span>
          <span class="timer-pill-time">${t.done ? 'Готово!' : formatClock(rem)}</span>
        </div>
        ${t.done ? '' : `<button type="button" class="timer-pill-btn" data-timer-action="plus" data-timer-id="${esc(t.id)}" aria-label="Добавить минуту">+1м</button>`}
        <button type="button" class="timer-pill-btn" data-timer-action="toggle" data-timer-id="${esc(t.id)}" aria-label="${t.done ? 'Закрыть' : isPaused ? 'Продолжить' : 'Пауза'}">${t.done ? '✓' : isPaused ? '▶' : '❚❚'}</button>
        <button type="button" class="timer-pill-btn" data-timer-action="stop" data-timer-id="${esc(t.id)}" aria-label="Удалить таймер">✕</button>
      </div>`;
    }).join('');
    if (dock) dock.innerHTML = timers.length ? html : '';
    if (cookSlot) {
      cookSlot.innerHTML = timers.length ? html : '';
      cookSlot.hidden = !timers.length;
    }
  }

  /* -------------------- 2. Shared-style Shopping List -------------------- */
  function mergeKey(name, unit) {
    return `${norm(name)}|${norm(unit || '')}`;
  }

  function formatQty(amount, unit) {
    if (unit === 'по вкусу' || amount === '' || amount === null || amount === undefined) return unit === 'по вкусу' ? 'по вкусу' : '';
    const num = Number(amount);
    if (!Number.isFinite(num) || num <= 0) return unit || '';
    const rounded = Math.round(num * 100) / 100;
    return `${rounded.toLocaleString('ru-RU', { maximumFractionDigits: 2 })}${unit ? ' ' + unit : ''}`;
  }

  function addIngredients(ingredients, sourceTitle = '', factor = 1) {
    let added = 0;
    for (const ing of ingredients || []) {
      const name = String(ing.name || '').trim();
      if (!name) continue;
      const unit = String(ing.unit || '').trim();
      const rawNum = unit === 'по вкусу' || ing.amount === '' || ing.amount === null || ing.amount === undefined
        ? null
        : Number(ing.amount) * factor;
      const amount = rawNum !== null && Number.isFinite(rawNum) && rawNum > 0 ? Math.round(rawNum * 100) / 100 : null;
      const key = mergeKey(name, unit);
      const existing = state.shopping.find(item => !item.checked && mergeKey(item.name, item.unit) === key);
      if (existing) {
        if (amount !== null) {
          existing.amount = existing.amount === null ? amount : Math.round((Number(existing.amount) + amount) * 100) / 100;
        }
        if (sourceTitle && !existing.sources.includes(sourceTitle)) existing.sources.push(sourceTitle);
      } else {
        state.shopping.unshift({
          id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
          name,
          amount,
          unit,
          checked: false,
          sources: sourceTitle ? [sourceTitle] : [],
        });
      }
      added++;
    }
    saveState();
    renderShopping();
    return added;
  }

  function addRecipeToShopping(recipe, servingsOverride) {
    if (!recipe) return;
    const base = Number(recipe.servings) || 1;
    const target = Number(servingsOverride) || base;
    const factor = base > 0 ? target / base : 1;
    const count = addIngredients(recipe.ingredients, recipe.title, factor);
    host().toast(`В список покупок добавлено: ${count}`);
  }

  function parseQuickItem(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed) return null;
    const m = /^(.+?)\s+(\d+(?:[.,]\d+)?)\s*(г|гр|кг|мл|л|шт|ст\.\s*л\.?|ч\.\s*л\.?|уп|пач|бан|зуб|пуч)?\.?$/iu.exec(trimmed);
    if (m) {
      let amount = Number(m[2].replace(',', '.'));
      let unit = (m[3] || 'шт').toLowerCase().trim();
      if (unit === 'кг') { amount *= 1000; unit = 'г'; }
      else if (unit === 'л') { amount *= 1000; unit = 'мл'; }
      else if (unit === 'гр') unit = 'г';
      return { name: m[1].trim(), amount, unit };
    }
    return { name: trimmed, amount: '', unit: '' };
  }

  function renderShopping() {
    const list = document.getElementById('shopping-list');
    const empty = document.getElementById('shopping-empty');
    const summary = document.getElementById('shopping-summary');
    const clearDone = document.getElementById('shopping-clear-done');
    const copyBtn = document.getElementById('shopping-copy');
    const clearAll = document.getElementById('shopping-clear-all');
    if (!list) return;

    const total = state.shopping.length;
    const done = state.shopping.filter(i => i.checked).length;
    const left = total - done;

    if (summary) summary.textContent = total ? `Осталось купить: ${left} из ${total}` : 'Пока пусто';
    if (empty) empty.hidden = total > 0;
    if (clearDone) clearDone.disabled = done === 0;
    if (copyBtn) copyBtn.disabled = total === 0;
    if (clearAll) clearAll.disabled = total === 0;

    const ordered = [...state.shopping].sort((a, b) => Number(a.checked) - Number(b.checked));
    list.innerHTML = ordered.map(item => {
      const qty = formatQty(item.amount, item.unit);
      return `<li class="shop-row ${item.checked ? 'is-checked' : ''}">
        <button type="button" class="shop-toggle" data-shop-toggle="${esc(item.id)}" aria-pressed="${item.checked}">
          <span class="shop-check" aria-hidden="true"><svg><use href="#i-check"/></svg></span>
          <span class="shop-text">
            <span class="shop-name">${esc(item.name)}</span>
            ${item.sources?.length ? `<span class="shop-meta">${esc(item.sources.slice(0, 3).join(', '))}</span>` : ''}
          </span>
          ${qty ? `<span class="shop-qty">${esc(qty)}</span>` : ''}
        </button>
        <button type="button" class="shop-del" data-shop-del="${esc(item.id)}" aria-label="Удалить ${esc(item.name)}"><svg><use href="#i-close"/></svg></button>
      </li>`;
    }).join('');
  }

  function openShopping() {
    const d = document.getElementById('shopping-dialog');
    if (!d) return;
    renderShopping();
    if (!d.open) d.showModal();
  }

  /* -------------------- 3. 7-day Weekly Meal Planner -------------------- */
  function todayKey() {
    const d = new Date().getDay(); // 0=Sun..6=Sat
    return ['sun', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat'][d];
  }

  function plannedCount() {
    let n = 0;
    for (const day of DAYS) {
      const entry = state.plan[day.key];
      if (!entry) continue;
      for (const s of SLOTS) if (entry[s.key]) n++;
    }
    return n;
  }

  function renderPlanner() {
    const grid = document.getElementById('planner-grid');
    const pickerWrap = document.getElementById('planner-picker-wrap');
    const toShopBtn = document.getElementById('planner-to-shopping');
    const clearBtn = document.getElementById('planner-clear');
    const summary = document.getElementById('planner-summary');
    if (!grid) return;

    const count = plannedCount();
    if (summary) summary.textContent = count ? `Запланировано блюд: ${count}` : 'Выберите блюда на неделю';
    if (toShopBtn) toShopBtn.disabled = count === 0;
    if (clearBtn) clearBtn.disabled = count === 0;

    const today = todayKey();
    const recipes = host().getRecipes();

    if (pickerWrap) {
      if (!pickerTarget) {
        pickerWrap.innerHTML = '';
        pickerWrap.hidden = true;
      } else {
        const dayObj = DAYS.find(d => d.key === pickerTarget.day);
        const slotObj = SLOTS.find(s => s.key === pickerTarget.slot);
        const q = norm(pickerQuery);
        const matches = recipes.filter(r => r.shelf !== 'trial' && (!q || norm(r.title).includes(q)));
        pickerWrap.hidden = false;
        pickerWrap.innerHTML = `<div class="planner-picker">
          <div class="planner-picker-head">
            <strong>${esc(dayObj?.label || '')} · ${esc(slotObj?.label || '')}</strong>
            <button type="button" class="icon-button" data-picker-close aria-label="Закрыть выбор"><svg><use href="#i-close"/></svg></button>
          </div>
          <input type="search" id="planner-search" placeholder="Найти рецепт…" value="${esc(pickerQuery)}">
          <div class="planner-picker-list">${matches.length ? matches.map(r => `<button type="button" class="planner-pick-item" data-pick-recipe="${esc(r.id)}">${esc(r.title)}<small>${esc(r.meal)} · ${esc(r.time)} мин</small></button>`).join('') : '<p style="font-size:12px;color:var(--muted);margin:6px">Ничего не найдено</p>'}</div>
        </div>`;
      }
    }

    grid.innerHTML = DAYS.map(day => {
      const entry = state.plan[day.key] || {};
      const isToday = day.key === today;
      return `<section class="planner-day ${isToday ? 'is-today' : ''}">
        <div class="planner-day-head"><span>${esc(day.label)}</span>${isToday ? '<span class="planner-today-tag">Сегодня</span>' : ''}</div>
        ${SLOTS.map(slot => {
          const id = entry[slot.key];
          const recipe = id ? host().getRecipeById(id) : null;
          return `<div class="planner-slot">
            <span class="planner-slot-label">${esc(slot.label)}</span>
            ${recipe
              ? `<div class="planner-slot-filled">
                  <button type="button" class="planner-slot-open" data-plan-open="${esc(recipe.id)}">${esc(recipe.title)}<small>${esc(recipe.time)} мин · ${esc(recipe.servings)} порц.</small></button>
                  <button type="button" class="planner-slot-del" data-plan-del="${esc(day.key)}:${esc(slot.key)}" aria-label="Убрать"><svg><use href="#i-close"/></svg></button>
                </div>`
              : `<button type="button" class="planner-slot-empty" data-plan-pick="${esc(day.key)}:${esc(slot.key)}">+ Выбрать блюдо</button>`}
          </div>`;
        }).join('')}
      </section>`;
    }).join('');
  }

  function openPlanner() {
    const d = document.getElementById('planner-dialog');
    if (!d) return;
    pickerTarget = null;
    pickerQuery = '';
    renderPlanner();
    if (!d.open) d.showModal();
  }

  function updateBadges() {
    const left = state.shopping.filter(i => !i.checked).length;
    document.querySelectorAll('[data-shopping-count]').forEach(el => {
      el.textContent = String(left);
      el.hidden = left === 0;
    });
    const planned = plannedCount();
    document.querySelectorAll('[data-planner-count]').forEach(el => {
      el.textContent = String(planned);
      el.hidden = planned === 0;
    });
  }

  function wire() {
    updateBadges();
    document.querySelectorAll('[data-open-shopping]').forEach(btn => btn.addEventListener('click', openShopping));
    document.querySelectorAll('[data-open-planner]').forEach(btn => btn.addEventListener('click', openPlanner));

    // Close backdrop clicks for kitchen dialogs
    for (const id of ['shopping-dialog', 'planner-dialog']) {
      const dlg = document.getElementById(id);
      if (!dlg) continue;
      dlg.addEventListener('click', e => {
        if (e.target === dlg) {
          const r = dlg.getBoundingClientRect();
          if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) dlg.close();
        }
      });
    }

    // Shopping list interactions
    document.getElementById('shop-add-form')?.addEventListener('submit', e => {
      e.preventDefault();
      const input = document.getElementById('shop-add-input');
      const item = parseQuickItem(input.value);
      if (!item) return;
      addIngredients([item], '');
      input.value = '';
      input.focus();
    });
    document.getElementById('shopping-list')?.addEventListener('click', e => {
      const tog = e.target.closest('[data-shop-toggle]');
      if (tog) {
        const item = state.shopping.find(i => i.id === tog.dataset.shopToggle);
        if (item) { item.checked = !item.checked; saveState(); renderShopping(); }
        return;
      }
      const del = e.target.closest('[data-shop-del]');
      if (del) {
        state.shopping = state.shopping.filter(i => i.id !== del.dataset.shopDel);
        saveState(); renderShopping();
      }
    });
    document.getElementById('shopping-clear-done')?.addEventListener('click', () => {
      state.shopping = state.shopping.filter(i => !i.checked);
      saveState(); renderShopping();
    });
    document.getElementById('shopping-clear-all')?.addEventListener('click', () => {
      if (!confirm('Очистить весь список покупок?')) return;
      state.shopping = [];
      saveState(); renderShopping();
    });
    document.getElementById('shopping-copy')?.addEventListener('click', async () => {
      const lines = state.shopping.map(i => `${i.checked ? '☑' : '☐'} ${i.name}${formatQty(i.amount, i.unit) ? ' — ' + formatQty(i.amount, i.unit) : ''}`);
      const text = lines.join('\n');
      try {
        await navigator.clipboard.writeText(text);
        host().toast('Список скопирован — можно отправить в мессенджер');
      } catch {
        host().toast('Не удалось скопировать список');
      }
    });

    // Weekly meal planner interactions
    const plannerDlg = document.getElementById('planner-dialog');
    plannerDlg?.addEventListener('click', e => {
      const pick = e.target.closest('[data-plan-pick]');
      if (pick) {
        const [day, slot] = pick.dataset.planPick.split(':');
        pickerTarget = { day, slot };
        pickerQuery = '';
        renderPlanner();
        document.getElementById('planner-search')?.focus();
        document.querySelector('#planner-dialog .kitchen-dialog-body')?.scrollTo({ top: 0, behavior: 'smooth' });
        return;
      }
      if (e.target.closest('[data-picker-close]')) { pickerTarget = null; renderPlanner(); return; }
      const chosen = e.target.closest('[data-pick-recipe]');
      if (chosen && pickerTarget) {
        if (!state.plan[pickerTarget.day]) state.plan[pickerTarget.day] = {};
        state.plan[pickerTarget.day][pickerTarget.slot] = chosen.dataset.pickRecipe;
        pickerTarget = null;
        saveState();
        renderPlanner();
        return;
      }
      const del = e.target.closest('[data-plan-del]');
      if (del) {
        const [day, slot] = del.dataset.planDel.split(':');
        if (state.plan[day]) delete state.plan[day][slot];
        saveState();
        renderPlanner();
        return;
      }
      const openBtn = e.target.closest('[data-plan-open]');
      if (openBtn) {
        plannerDlg.close();
        host().openRecipe(openBtn.dataset.planOpen);
      }
    });
    plannerDlg?.addEventListener('input', e => {
      if (e.target.id === 'planner-search') {
        pickerQuery = e.target.value;
        const sel = e.target.selectionStart;
        renderPlanner();
        const next = document.getElementById('planner-search');
        if (next) { next.focus(); try { next.setSelectionRange(sel, sel); } catch {} }
      }
    });
    document.getElementById('planner-clear')?.addEventListener('click', () => {
      if (!confirm('Очистить всё меню на неделю?')) return;
      state.plan = {};
      saveState();
      renderPlanner();
    });
    document.getElementById('planner-to-shopping')?.addEventListener('click', () => {
      let totalIng = 0;
      let dishes = 0;
      for (const day of DAYS) {
        const entry = state.plan[day.key];
        if (!entry) continue;
        for (const s of SLOTS) {
          const r = entry[s.key] ? host().getRecipeById(entry[s.key]) : null;
          if (r) {
            totalIng += addIngredients(r.ingredients, r.title, 1);
            dishes++;
          }
        }
      }
      plannerDlg?.close();
      openShopping();
      host().toast(`Собрано из ${dishes} блюд (${totalIng} позиций)`);
    });

    // Global delegation for step timer chips inside recipe detail & cooking mode
    document.addEventListener('click', e => {
      if (e.target.closest('[data-timer-action]') && !e.target.closest('#kitchen-timer-dock')) {
        handleTimerClick(e);
        return;
      }
      const chip = e.target.closest('[data-start-timer]');
      if (!chip) return;
      startTimer(Number(chip.dataset.startTimer), chip.dataset.timerLabel || 'Таймер');
    });
  }

  window.__kroshkaKitchen = {
    parseStepTimers,
    addRecipeToShopping,
    openShopping,
    openPlanner,
    startTimer,
    syncTimers: renderTimers,
    updateBadges,
  };

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wire);
  else wire();
})();
