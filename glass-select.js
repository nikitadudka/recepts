/* Universal Liquid Glass bottom-sheet picker for <select> on mobile/touch devices.
   Replaces ugly bright-white native Android radio dialogs while keeping native <select> intact for forms & desktop. */
(() => {
  let activeSelect = null;
  let dialog = null;

  function shouldIntercept() {
    return window.matchMedia('(pointer: coarse)').matches || window.innerWidth <= 780;
  }

  function getSelectLabel(select) {
    if (select.getAttribute('aria-label')) return select.getAttribute('aria-label');
    const lbl = select.closest('label');
    if (lbl) {
      const clone = lbl.cloneNode(true);
      clone.querySelectorAll('select, input, textarea, button, span.sr-only').forEach(el => el.remove());
      const text = clone.textContent.trim();
      if (text) return text;
    }
    return 'Выберите вариант';
  }

  function ensureDialog() {
    if (dialog) return dialog;
    dialog = document.createElement('dialog');
    dialog.id = 'glass-select-dialog';
    dialog.className = 'glass-select-dialog';
    dialog.setAttribute('aria-labelledby', 'glass-select-title');
    dialog.innerHTML = `
      <div class="gs-sheet">
        <div class="gs-handle" aria-hidden="true"></div>
        <div class="gs-header">
          <h3 id="glass-select-title"></h3>
          <button type="button" class="gs-close" aria-label="Закрыть">✕</button>
        </div>
        <div class="gs-list" role="listbox"></div>
      </div>
    `;
    document.body.append(dialog);
    dialog.addEventListener('click', event => {
      if (event.target === dialog) closeSheet();
      else if (event.target.closest('.gs-close')) closeSheet();
    });
    dialog.addEventListener('close', () => { activeSelect = null; });
    return dialog;
  }

  function closeSheet() {
    if (dialog && dialog.open) dialog.close();
  }

  function openSheet(select) {
    if (!select || select.disabled || select.multiple) return;
    const d = ensureDialog();
    activeSelect = select;
    d.querySelector('#glass-select-title').textContent = getSelectLabel(select);
    const list = d.querySelector('.gs-list');
    list.replaceChildren();

    [...select.options].forEach(opt => {
      if (opt.hidden) return;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'gs-option' + (opt.selected ? ' is-selected' : '');
      btn.setAttribute('role', 'option');
      btn.setAttribute('aria-selected', String(opt.selected));
      btn.disabled = opt.disabled;
      btn.innerHTML = `<span class="gs-option-label"></span><span class="gs-radio" aria-hidden="true"></span>`;
      btn.querySelector('.gs-option-label').textContent = opt.textContent;
      btn.addEventListener('click', () => {
        if (activeSelect) {
          activeSelect.value = opt.value;
          activeSelect.dispatchEvent(new Event('change', { bubbles: true }));
          activeSelect.dispatchEvent(new Event('input', { bubbles: true }));
        }
        closeSheet();
      });
      list.append(btn);
    });

    if (!d.open) d.showModal();
    requestAnimationFrame(() => {
      list.querySelector('.is-selected')?.scrollIntoView({ block: 'nearest' });
    });
  }

  function intercept(event) {
    const select = event.target?.closest?.('select');
    if (!select || select.disabled || select.multiple || select.hidden) return;
    if (!shouldIntercept()) return;
    event.preventDefault();
    event.stopPropagation();
    select.blur();
    openSheet(select);
  }

  // Capture on mousedown (desktop narrow viewport / DevTools) and touch/click on mobile browsers
  document.addEventListener('mousedown', event => {
    if (event.button !== 0) return;
    intercept(event);
  }, true);
  document.addEventListener('pointerdown', event => {
    if (event.pointerType === 'touch') intercept(event);
  }, true);
  document.addEventListener('click', intercept, true);
  window.__kroshkaOpenGlassSelect = openSheet;
})();
