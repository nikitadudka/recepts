/* Interactive winter snow & brushable snowdrifts engine for «Зимняя сказка».
   Lightweight 60fps HTML5 Canvas, zero dependencies, automatically pauses outside winter theme or reduced-motion. */
(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let canvas = null;
  let ctx = null;
  let raf = 0;
  let w = 0;
  let h = 0;
  let dpr = 1;
  let flakes = [];
  let bursts = [];
  let drifts = []; // settled snow puffs on hero & search bar
  let pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false, lastMove: 0 };
  let lastDriftUpdate = 0;

  function isActive() {
    return document.documentElement.dataset.theme === 'winter' && !reduced.matches && !document.hidden;
  }

  function ensureCanvas() {
    if (canvas) return canvas;
    canvas = document.createElement('canvas');
    canvas.className = 'winter-snow-canvas';
    canvas.setAttribute('aria-hidden', 'true');
    canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:26;';
    document.body.append(canvas);
    ctx = canvas.getContext('2d');
    resize();
    return canvas;
  }

  function resize() {
    if (!canvas || !ctx) return;
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    w = window.innerWidth;
    h = window.innerHeight;
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initFlakes();
    rebuildDrifts();
  }

  function initFlakes() {
    const mobile = w <= 680;
    const count = mobile ? 95 : 190;
    flakes = Array.from({ length: count }, (_, i) => {
      const layer = i % 12 === 0 ? 2 : i % 3 === 0 ? 1 : 0; // 0 far, 1 mid, 2 crystal
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        r: layer === 2 ? 5.5 + Math.random() * 5 : layer === 1 ? 2.2 + Math.random() * 2.4 : 1.0 + Math.random() * 1.5,
        vx: (Math.random() - 0.5) * 0.4,
        vy: layer === 2 ? 0.55 + Math.random() * 0.5 : layer === 1 ? 0.72 + Math.random() * 0.7 : 0.3 + Math.random() * 0.38,
        wobble: Math.random() * Math.PI * 2,
        wobbleSpeed: 0.008 + Math.random() * 0.02,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.018,
        alpha: layer === 2 ? 0.62 + Math.random() * 0.34 : layer === 1 ? 0.55 + Math.random() * 0.38 : 0.25 + Math.random() * 0.34,
        layer,
      };
    });
  }

  function rebuildDrifts() {
    drifts = [];
    const targets = document.querySelectorAll('.hero, .search-box, .filter-button');
    targets.forEach((el, ti) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 60 || rect.height < 20) return;
      const isHero = el.classList.contains('hero');
      const isSearch = el.classList.contains('search-box');
      const pad = isHero ? 8 : 5;
      const span = Math.max(40, rect.width - pad * 2);
      const count = Math.max(16, Math.floor(span / 14));
      const seed = (ti + 1) * 3.17;
      const nodes = [];
      for (let i = 0; i <= count; i++) {
        const t = i / count;
        const ox = pad + t * span;
        // Full-width sculpted pillow edge (only curls steeply in the last 4% at each corner)
        const edge = Math.min(1, Math.min(t, 1 - t) / 0.045);
        const cornerCurve = Math.sin((edge * Math.PI) / 2);
        // Natural rolling mounds & bumps like real piled snow
        const mound =
          0.74 +
          0.20 * Math.sin(t * 23.0 + seed) +
          0.14 * Math.cos(t * 41.0 + seed * 1.9) +
          0.08 * Math.sin(t * 67.0 + seed * 0.7);
        const baseMax = isHero ? 15.5 : isSearch ? 12.5 : 10;
        const cap = Math.max(2, baseMax * mound * cornerCurve);
        nodes.push({ ox, baseH: cap, fill: 1 });
      }
      drifts.push({ el, isHero, nodes });
    });
  }

  function drawCrystal(x, y, r, angle, alpha) {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(angle);
    ctx.strokeStyle = `rgba(255, 249, 232, ${alpha})`;
    ctx.lineWidth = Math.max(0.8, r * 0.14);
    ctx.lineCap = 'round';
    for (let i = 0; i < 6; i++) {
      ctx.rotate(Math.PI / 3);
      ctx.beginPath();
      ctx.moveTo(0, 0);
      ctx.lineTo(0, -r);
      ctx.moveTo(0, -r * 0.58);
      ctx.lineTo(-r * 0.28, -r * 0.8);
      ctx.moveTo(0, -r * 0.58);
      ctx.lineTo(r * 0.28, -r * 0.8);
      ctx.stroke();
    }
    ctx.restore();
  }

  function spawnBurst(x, y, count = 14) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = 1.4 + Math.random() * 3.8;
      bursts.push({
        x, y,
        vx: Math.cos(ang) * spd,
        vy: Math.sin(ang) * spd - 0.6,
        r: 1.8 + Math.random() * 2.8,
        life: 1,
        decay: 0.02 + Math.random() * 0.018,
        gold: i % 3 === 0,
      });
    }
  }

  function frame(now) {
    if (!isActive()) {
      stop();
      return;
    }
    if (now - lastDriftUpdate > 1800) {
      lastDriftUpdate = now;
      if (!drifts.length) rebuildDrifts();
    }
    ctx.clearRect(0, 0, w, h);
    const pointerFresh = pointer.active && (now - pointer.lastMove < 180);
    const windRadius = w <= 680 ? 85 : 120;

    // 1. Update & draw falling flakes with pointer wind repulsion
    for (const f of flakes) {
      f.wobble += f.wobbleSpeed;
      f.vx *= 0.96;
      const baseDrift = Math.sin(f.wobble) * (0.28 + f.layer * 0.14);

      if (pointerFresh) {
        const dx = f.x - pointer.x;
        const dy = f.y - pointer.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < windRadius * windRadius && distSq > 1) {
          const dist = Math.sqrt(distSq);
          const force = (1 - dist / windRadius) * (1.8 + f.layer * 0.7);
          f.vx += (dx / dist) * force + pointer.vx * 0.09;
          f.vy += (dy / dist) * force * 0.45 + pointer.vy * 0.05;
        }
      }

      const targetVy = f.layer === 2 ? 0.75 : f.layer === 1 ? 0.95 : 0.45;
      f.vy += (targetVy - f.vy) * 0.04;
      f.x += f.vx + baseDrift;
      f.y += f.vy;
      f.angle += f.spin;

      if (f.y > h + 16) {
        f.y = -14;
        f.x = Math.random() * w;
        f.vx = 0;
      }
      if (f.x < -16) f.x = w + 14;
      else if (f.x > w + 16) f.x = -14;

      if (f.layer === 2) {
        drawCrystal(f.x, f.y, f.r, f.angle, f.alpha);
      } else if (f.layer === 1) {
        const g = ctx.createRadialGradient(f.x, f.y, 0, f.x, f.y, f.r * 2.1);
        g.addColorStop(0, `rgba(255,252,244,${f.alpha})`);
        g.addColorStop(0.55, `rgba(240,247,245,${f.alpha * 0.35})`);
        g.addColorStop(1, 'rgba(235,244,242,0)');
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r * 2.1, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = `rgba(240,247,245,${f.alpha})`;
        ctx.beginPath();
        ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }

    // 2. Lush full-width sculpted icy snowcaps on hero, search bar & filter button — swipe to brush away!
    if (!document.querySelector('dialog[open]')) {
      const topbarEl = document.querySelector('.topbar');
      const minY = topbarEl ? topbarEl.getBoundingClientRect().bottom + 2 : 0;
      for (const bank of drifts) {
        const rect = bank.el.getBoundingClientRect();
        if (rect.bottom < 0 || rect.top > h || rect.top < minY || rect.width < 60) continue;
        const nodes = bank.nodes;
        const baseY = rect.top + 2.5;
        let maxH = 0;

        for (const n of nodes) {
          const nx = rect.left + n.ox;
          if (pointer.active && now - pointer.lastMove < 160) {
            const dx = nx - pointer.x;
            const dy = baseY - pointer.y;
            const brushR = w <= 680 ? 44 : 58;
            if (dx * dx + dy * dy < brushR * brushR && n.fill > 0.04) {
              n.fill = Math.max(0, n.fill - 0.3);
              if (Math.random() < 0.42) {
                bursts.push({
                  x: nx + (Math.random() - 0.5) * 8,
                  y: baseY - n.baseH * n.fill * 0.5,
                  vx: (pointer.vx * 0.2) + (Math.random() - 0.5) * 2.8,
                  vy: -1.8 - Math.random() * 2.6,
                  r: 1.6 + Math.random() * 2.8,
                  life: 0.95,
                  decay: 0.022,
                  gold: false,
                });
              }
            }
          }
          if (n.fill < 1) n.fill = Math.min(1, n.fill + 0.00042);
          const curH = n.baseH * n.fill;
          if (curH > maxH) maxH = curH;
        }
        if (maxH < 0.8) continue;

        const firstX = rect.left + nodes[0].ox;
        const lastX = rect.left + nodes[nodes.length - 1].ox;

        // Crisp sunlit snow crest fading into cool icy winter-blue shadow
        const grad = ctx.createLinearGradient(0, baseY - maxH, 0, baseY + 3);
        grad.addColorStop(0, 'rgba(252, 254, 255, 0.98)');
        grad.addColorStop(0.58, 'rgba(232, 243, 253, 0.95)');
        grad.addColorStop(1, 'rgba(186, 214, 238, 0.9)');

        ctx.beginPath();
        ctx.moveTo(firstX, baseY + 1.5);
        ctx.lineTo(firstX, baseY - nodes[0].baseH * nodes[0].fill);
        for (let i = 0; i < nodes.length - 1; i++) {
          const a = nodes[i];
          const b = nodes[i + 1];
          const ax = rect.left + a.ox;
          const ay = baseY - a.baseH * a.fill;
          const bx = rect.left + b.ox;
          const by = baseY - b.baseH * b.fill;
          ctx.quadraticCurveTo(ax, ay, (ax + bx) * 0.5, (ay + by) * 0.5);
        }
        const last = nodes[nodes.length - 1];
        ctx.lineTo(lastX, baseY - last.baseH * last.fill);
        ctx.lineTo(lastX, baseY + 1.5);
        ctx.closePath();
        ctx.fillStyle = grad;
        ctx.shadowColor = 'rgba(202, 228, 252, 0.35)';
        ctx.shadowBlur = 8;
        ctx.fill();
        ctx.shadowBlur = 0;
        // Subtle cool icy bottom lip matching the card glass border
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.45)';
        ctx.lineWidth = 0.8;
        ctx.stroke();
      }
    }

    // 3. Sparkle / brushed-snow bursts
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.x += b.vx;
      b.y += b.vy;
      b.vy += 0.06;
      b.vx *= 0.96;
      b.life -= b.decay;
      if (b.life <= 0) {
        bursts.splice(i, 1);
        continue;
      }
      ctx.beginPath();
      ctx.arc(b.x, b.y, b.r * b.life, 0, Math.PI * 2);
      ctx.fillStyle = b.gold
        ? `rgba(248, 214, 132, ${b.life})`
        : `rgba(255, 253, 246, ${b.life * 0.9})`;
      ctx.fill();
    }

    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (!isActive()) return;
    ensureCanvas();
    if (!raf) {
      if (!flakes.length) initFlakes();
      rebuildDrifts();
      raf = requestAnimationFrame(frame);
    }
  }

  function stop() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (ctx) ctx.clearRect(0, 0, w, h);
  }

  function handlePointer(x, y) {
    pointer.vx = Math.max(-28, Math.min(28, x - (pointer.x < -1000 ? x : pointer.x)));
    pointer.vy = Math.max(-28, Math.min(28, y - (pointer.y < -1000 ? y : pointer.y)));
    pointer.x = x;
    pointer.y = y;
    pointer.active = true;
    pointer.lastMove = performance.now();
  }

  window.addEventListener('pointermove', e => {
    if (!isActive()) return;
    handlePointer(e.clientX, e.clientY);
  }, { passive: true });
  window.addEventListener('pointerdown', e => {
    if (!isActive()) return;
    handlePointer(e.clientX, e.clientY);
    if (!e.target.closest?.('button, a, input, select, textarea, dialog')) {
      spawnBurst(e.clientX, e.clientY, 12);
    }
  }, { passive: true });
  window.addEventListener('pointerleave', () => { pointer.active = false; });
  window.addEventListener('resize', () => { if (canvas) resize(); });
  window.addEventListener('scroll', () => { /* rects update dynamically every frame */ }, { passive: true });
  document.addEventListener('visibilitychange', () => { if (isActive()) start(); else stop(); });
  reduced.addEventListener('change', () => { if (isActive()) start(); else stop(); });

  const observer = new MutationObserver(() => { if (isActive()) start(); else stop(); });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  window.addEventListener('load', () => { if (isActive()) rebuildDrifts(); });
  window.__kroshkaSnowBurst = spawnBurst;
})();
