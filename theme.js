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
    '.sidebar-note p': 'Пусть дома пахнет<br>корицей и праздником.',
    '.sidebar-note>span': 'Тёплый стол.<br>Любимые рядом.',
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
    if (!layer) return;
    if (theme !== 'winter') {
      if (layer.childElementCount) layer.replaceChildren();
      return;
    }
    if (layer.childElementCount) return;
    const isMobile = window.innerWidth <= 680;
    const count = isMobile ? 28 : 54;
    const frag = document.createDocumentFragment();
    const glyphs = ['❄', '✦', '✧', '·'];
    for (let i = 0; i < count; i++) {
      const flake = document.createElement('span');
      const isCrystal = i % 9 === 0;
      const isNear = !isCrystal && i % 4 === 0;
      flake.className = 'snowflake' + (isCrystal ? ' is-crystal' : isNear ? ' is-near' : ' is-far');
      const size = isCrystal ? (11 + (i % 7)) : isNear ? (4.5 + (i % 3.5)) : (2 + (i % 2.8));
      const left = ((i * 29) % 98) + ((i % 4) * 0.4);
      const duration = isCrystal ? (12 + (i % 9)) : isNear ? (8 + (i % 7)) : (13 + (i % 11));
      const delay = -((i * 1.9) % duration);
      const drift = (i % 2 === 0 ? 1 : -1) * (12 + ((i * 7) % 28));
      const opacity = isCrystal ? (0.45 + ((i * 11) % 35) / 100) : isNear ? (0.55 + ((i * 9) % 35) / 100) : (0.22 + ((i * 13) % 35) / 100);
      flake.style.cssText = `left:${left}%;width:${size}px;height:${size}px;font-size:${size}px;opacity:${opacity.toFixed(2)};animation-duration:${duration}s;animation-delay:${delay}s;--drift:${drift}px`;
      if (isCrystal) flake.textContent = glyphs[i % glyphs.length];
      frag.append(flake);
    }
    layer.append(frag);
  }

  function updateCountdown(theme) {
    const el = document.querySelector('#hero-countdown-text');
    if (!el || theme !== 'winter') return;
    const now = new Date();
    if (now.getMonth() === 0 && now.getDate() <= 15) {
      el.textContent = `С Новым ${now.getFullYear()} годом! Пусть будет вкусно и тепло`;
      return;
    }
    const targetYear = now.getFullYear() + 1;
    const target = new Date(targetYear, 0, 1, 0, 0, 0);
    const diff = Math.max(0, target.getTime() - now.getTime());
    const days = Math.floor(diff / 86400000);
    const hours = Math.floor((diff % 86400000) / 3600000);
    const mins = Math.floor((diff % 3600000) / 60000);
    el.textContent = `До Нового ${targetYear} года: ${days} дн · ${hours} ч · ${mins} м`;
  }

  function sparkleBurst(x, y) {
    if (root.dataset.theme !== 'winter') return;
    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) return;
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
    originals = Object.fromEntries(Object.keys(halloweenCopy).map(selector => [selector, document.querySelector(selector)?.innerHTML ?? '']));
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
