/* Appearance is local to this device and never changes the family recipe book. */
(() => {
  const key = 'kroshka-appearance';
  const choices = ['auto', 'winter', 'halloween', 'classic'];
  let choice = 'auto';
  try { const saved = localStorage.getItem(key); if (choices.includes(saved)) choice = saved; } catch {}
  const root = document.documentElement;
  // Select before the SVG is parsed/painted. Safari and iOS WebKit use the
  // original bitmap without displacement filters (edge artifacts on devices).
  const ua = navigator.userAgent;
  const webkit = /AppleWebKit\//.test(ua) && !/(?:Chrome|Chromium|Edg|OPR|SamsungBrowser)\//.test(ua);
  root.dataset.catMotion = webkit ? 'css' : 'smil';
  let originals;
  const halloweenCopy = {
    '.page-heading .eyebrow': 'ОСЕНЬ НА КУХНЕ · 20–31 ОКТЯБРЯ',
    '.page-heading h1': 'Рецепты с щепоткой <em>волшебства</em>',
    '.page-heading p': 'Любимые блюда, тёплые вечера и немного домашних чар.',
    '.hero-tag': '<svg><use href="#i-moon"/></svg> ТЫКВЫ, ПРЯНОСТИ И НЕМНОГО МАГИИ',
    '.hero h2': 'Сварим немного<br><em>волшебства?</em>',
    '.hero-copy p': 'Пусть за окном темнеет.<br>На нашей кухне всегда тепло.',
    '.hero-link': 'Открыть книгу заклинаний <svg><use href="#i-arrow"/></svg>',
    '.sidebar-note p': 'Домашняя магия<br>начинается на кухне.',
    '.sidebar-note>span': 'Щепотка корицы.<br>И целый вечер вместе.',
    '#catalog-title': 'Книга заклинаний',
    '.collection-hint': 'Проверенные семейные заклинания',
  };
  const winterCopy = {
    '.page-heading .eyebrow': 'ЗИМА НА КУХНЕ · НОВЫЙ ГОД',
    '.page-heading h1': 'Тёплые рецепты к <em>празднику</em>',
    '.page-heading p': 'Запах мандаринов, гирлянды и уют домашнего стола.',
    '.hero-tag': '<svg><use href="#i-spark"/></svg> НОВЫЙ ГОД, СНЕГ И ТЕПЛО',
    '.hero h2': 'Что приготовим<br><em>к празднику?</em>',
    '.hero-copy p': 'За окном падает снег.<br>На кухне — мандарины и уют.',
    '.hero-link': 'Зимние идеи из каталога <svg><use href="#i-arrow"/></svg>',
    '.sidebar-note p': 'Пусть на кухне<br>живёт своя <em>магия</em>.',
    '.sidebar-note>span': 'Тёплый очаг, свечи<br>и любимые рядом.',
    '.note-illustration': '<svg class="winter-magic-crest" viewBox="0 0 64 64" aria-hidden="true"><g fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round"><path d="M12 52 L44 20"/><path d="M38 14 L50 26" opacity=".45"/><path d="M48 8 v10 M43 13 h10"/><path d="M25 18 v6 M22 21 h6"/><path d="M54 34 v6 M51 37 h6"/><path d="M14 26 a9 9 0 1 0 11 11 a7 7 0 1 1 -11 -11z" opacity=".82"/><circle cx="48" cy="13" r="1.4" fill="currentColor" stroke="none"/><circle cx="17" cy="47" r="1.6" fill="currentColor" stroke="none"/><circle cx="33" cy="31" r="1" fill="currentColor" stroke="none"/></g></svg>',
    '#catalog-title': 'Зимняя книга идей',
    '.collection-hint': 'Уютные рецепты для тёплых вечеров',
  };

  function resolveSeasonalTheme(now) {
    const month = now.getMonth();
    const day = now.getDate();
    if (month === 9 && day >= 20 && day <= 31) return 'halloween';
    if (month === 11 || (month === 0 && day <= 15)) return 'winter';
    return 'classic';
  }

  function syncSnow(theme) {
    const layer = document.querySelector('.winter-snow');
    if (layer && layer.childElementCount) layer.replaceChildren();
    // Interactive physics snow + brushable snowdrifts are rendered by winter-snow.js.
  }

  function updateCountdown(theme) {
    const el = document.querySelector('#hero-countdown-text');
    const seal = document.querySelector('.winter-seal');
    const topBanner = document.querySelector('#topbar-winter-text');
    if (theme !== 'winter') return;
    const now = new Date();
    const isNewYear = now.getMonth() === 0 && now.getDate() <= 15;
    if (topBanner) {
      const monthNames = ['Январь','Февраль','Март','Апрель','Май','Июнь','Июль','Август','Сентябрь','Октябрь','Ноябрь','Декабрь'];
      topBanner.textContent = isNewYear
        ? `${monthNames[now.getMonth()]} · Новогодние каникулы`
        : `${monthNames[now.getMonth()]} · Магия зимней кухни`;
    }
    if (seal) {
      seal.innerHTML = isNewYear
        ? `С Новым<small>${now.getFullYear()} ГОДОМ</small>`
        : `Зима<small>${now.getFullYear()}</small>`;
    }
    if (!el) return;
    if (isNewYear) {
      el.textContent = `С Новым ${now.getFullYear()} годом! Пусть будет вкусно и тепло`;
      return;
    }
    const nextYear = now.getFullYear() + 1;
    const target = new Date(nextYear, 0, 1, 0, 0, 0);
    const diff = Math.max(0, target.getTime() - now.getTime());
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    el.textContent = `До Нового года: ${days} дн · ${hours} ч · ${mins} м`;
  }

  function sparkleBurst(x, y) {
    if (root.dataset.theme !== 'winter') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
    if (typeof window.__kroshkaSnowBurst === 'function') {
      window.__kroshkaSnowBurst(x, y, 16);
      return;
    }
    for (let i = 0; i < 8; i++) {
      const dot = document.createElement('span');
      dot.className = 'spark-burst';
      const angle = (Math.PI * 2 * i) / 8 + (Math.random() * 0.25);
      const dist = 26 + Math.random() * 24;
      dot.style.cssText = `left:${x}px;top:${y}px;--dx:${Math.cos(angle) * dist}px;--dy:${Math.sin(angle) * dist}px`;
      document.body.append(dot);
      setTimeout(() => dot.remove(), 700);
    }
  }

  function apply() {
    const theme = choice === 'auto' ? resolveSeasonalTheme(new Date()) : choice;
    root.dataset.theme = theme;
    const metaColor = theme === 'winter' ? '#0f1e21' : theme === 'halloween' ? '#211a24' : '#f7f9f5';
    document.querySelector('meta[name="theme-color"]')?.setAttribute('content', metaColor);
    syncSnow(theme);
    updateCountdown(theme);
    if (!originals) return;
    const map = theme === 'winter' ? winterCopy : theme === 'halloween' ? halloweenCopy : originals;
    for (const [selector, content] of Object.entries(map)) {
      const element = document.querySelector(selector);
      if (element) element.innerHTML = selector === '.collection-hint' && document.querySelector('.recipe-section')?.dataset.collectionView === 'trial'
        ? 'Идеи, которые хочется приготовить'
        : content;
    }
    document.querySelectorAll('[data-theme-choice]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.themeChoice === choice)));
  }

  apply();
  document.addEventListener('DOMContentLoaded', () => {
    originals = Object.fromEntries(Object.keys(winterCopy).map(selector => [selector, document.querySelector(selector)?.innerHTML ?? '']));
    const dialog = document.querySelector('#theme-dialog');
    document.querySelectorAll('.theme-toggle').forEach(button => button.addEventListener('click', () => dialog.showModal()));
    document.querySelector('#close-theme')?.addEventListener('click', () => dialog.close());
    dialog?.addEventListener('click', event => { if (event.target === dialog) { const r = dialog.getBoundingClientRect(); if (event.clientX < r.left || event.clientX > r.right || event.clientY < r.top || event.clientY > r.bottom) dialog.close(); } });
    document.querySelectorAll('[data-theme-choice]').forEach(button => button.addEventListener('click', () => {
      choice = button.dataset.themeChoice;
      try { localStorage.setItem(key, choice); } catch {}
      apply();
    }));
    apply();
  });
  // Warm pointer spotlight on recipe cards & sparkle burst on favorite tap in winter theme.
  document.addEventListener('pointermove', event => {
    if (root.dataset.theme !== 'winter') return;
    const card = event.target.closest?.('.recipe-card');
    if (!card) return;
    const rect = card.getBoundingClientRect();
    card.style.setProperty('--mx', `${(event.clientX - rect.left).toFixed(1)}px`);
    card.style.setProperty('--my', `${(event.clientY - rect.top).toFixed(1)}px`);
  }, { passive: true });
  document.addEventListener('click', event => {
    const fav = event.target.closest?.('.favorite-button');
    if (!fav) return;
    const rect = fav.getBoundingClientRect();
    sparkleBurst(rect.left + rect.width / 2, rect.top + rect.height / 2);
  });
  document.addEventListener('visibilitychange', () => { if (!document.hidden) apply(); });
  window.addEventListener('storage', event => {
    if (event.key === key) { choice = choices.includes(event.newValue) ? event.newValue : 'auto'; apply(); }
  });
  setInterval(apply, 60000);
})();
