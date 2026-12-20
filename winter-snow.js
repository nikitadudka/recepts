/* Interactive winter snow & scroll-locked brushable snowcaps for «Зимняя сказка».
   Snowcaps live inside <main> in a document-flow layer so they scroll at 60/120fps on the compositor thread
   with ZERO lag or drifting across photos on macOS, iOS, and Android. */
(() => {
  const reduced = window.matchMedia('(prefers-reduced-motion: reduce)');
  let canvas = null;
  let ctx = null;
  let driftsLayer = null;
  let raf = 0;
  let w = 0;
  let h = 0;
  let dpr = 1;
  let flakes = [];
  let bursts = [];
  let clumps = [];
  let banks = []; // { el, capCanvas, capCtx, capH, width, rL, rR, startX, endX, nodes, tmp, dirty, ... }
  let pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false, lastMove: 0 };
  let lastShedAt = 0;
  let gridObserver = null;
  let rebuildScheduled = false;
  let activeBrushLoop = 0;

  function isActive() {
    return document.documentElement.dataset.theme === 'winter' && !reduced.matches && !document.hidden;
  }

  function ensureCanvas() {
    if (!canvas) {
      canvas = document.createElement('canvas');
      canvas.className = 'winter-snow-canvas';
      canvas.setAttribute('aria-hidden', 'true');
      canvas.style.cssText = 'position:fixed;inset:0;width:100%;height:100%;pointer-events:none;z-index:26;';
      document.body.append(canvas);
      ctx = canvas.getContext('2d');
    }
    const main = document.querySelector('main');
    if (main && !driftsLayer) {
      driftsLayer = document.createElement('div');
      driftsLayer.className = 'winter-drifts-layer';
      driftsLayer.setAttribute('aria-hidden', 'true');
      // Lives inside <main> (position:relative;z-index:2) below sticky .topbar (z-index:12).
      // Native compositor scrolling guarantees 0px drift or lag on every browser/OS!
      driftsLayer.style.cssText = 'position:absolute;inset:0;pointer-events:none;z-index:6;overflow:visible;';
      main.append(driftsLayer);
    }
    resize();
    return canvas;
  }

  function clearDriftsLayer() {
    if (driftsLayer) driftsLayer.replaceChildren();
    banks = [];
  }

  function resize() {
    if (!canvas || !ctx) return;
    const mobile = window.innerWidth <= 680;
    dpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2);
    const r = canvas.getBoundingClientRect();
    w = r.width > 0 ? r.width : (document.documentElement.clientWidth || window.innerWidth);
    h = r.height > 0 ? r.height : (document.documentElement.clientHeight || window.innerHeight);
    canvas.width = Math.round(w * dpr);
    canvas.height = Math.round(h * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    initFlakes();
    rebuildDrifts();
  }

  function initFlakes() {
    const mobile = w <= 680;
    const count = mobile ? 56 : 160;
    flakes = Array.from({ length: count }, (_, i) => {
      const layer = i % (mobile ? 14 : 12) === 0 ? 2 : i % 3 === 0 ? 1 : 0;
      return {
        x: Math.random() * w,
        y: Math.random() * h,
        r: layer === 2 ? 5.2 + Math.random() * 4.5 : layer === 1 ? 2.1 + Math.random() * 2.2 : 1.0 + Math.random() * 1.4,
        vx: (Math.random() - 0.5) * 0.36,
        vy: layer === 2 ? 0.52 + Math.random() * 0.45 : layer === 1 ? 0.68 + Math.random() * 0.62 : 0.3 + Math.random() * 0.34,
        wobble: Math.random() * Math.PI * 2,
        wobbleSpeed: 0.008 + Math.random() * 0.018,
        angle: Math.random() * Math.PI * 2,
        spin: (Math.random() - 0.5) * 0.016,
        alpha: layer === 2 ? 0.6 + Math.random() * 0.3 : layer === 1 ? 0.52 + Math.random() * 0.34 : 0.24 + Math.random() * 0.3,
        layer,
      };
    });
  }

  function topEdgeY(x, width, rL, rR) {
    if (rL > 0 && x < rL) {
      const dx = rL - x;
      return rL - Math.sqrt(Math.max(0, rL * rL - dx * dx));
    }
    if (rR > 0 && x > width - rR) {
      const dx = x - (width - rR);
      return rR - Math.sqrt(Math.max(0, rR * rR - dx * dx));
    }
    return 0;
  }

  function scheduleRebuild() {
    if (rebuildScheduled) return;
    rebuildScheduled = true;
    requestAnimationFrame(() => {
      rebuildScheduled = false;
      if (isActive()) rebuildDrifts();
    });
  }

  function drawBank(bank) {
    const { capCtx, capH, padTop, width, rL, rR, nodes, isCard } = bank;
    const sink = isCard ? 0.65 : 0.85;
    capCtx.clearRect(0, 0, width, capH);

    let maxH = 0;
    for (let i = 0; i < nodes.length; i++) {
      const curH = nodes[i].baseH * nodes[i].fill;
      if (curH > maxH) maxH = curH;
    }
    if (maxH < 0.7) { bank.dirty = false; return; }

    const minEdgeY = padTop + sink;
    const maxEdgeY = padTop + Math.max(nodes[0].edgeY, nodes[nodes.length - 1].edgeY) + sink;
    const grad = capCtx.createLinearGradient(0, minEdgeY - maxH, 0, maxEdgeY + 0.5);
    grad.addColorStop(0, 'rgba(253, 255, 255, 0.97)');
    grad.addColorStop(0.56, 'rgba(232, 243, 253, 0.93)');
    grad.addColorStop(1, 'rgba(182, 212, 238, 0.86)');

    capCtx.fillStyle = grad;
    capCtx.lineJoin = 'round';
    capCtx.shadowColor = isCard ? 'rgba(202, 228, 252, 0.16)' : 'rgba(202, 228, 252, 0.26)';
    capCtx.shadowBlur = isCard ? 3 : 5;

    let i = 0;
    while (i < nodes.length) {
      while (i < nodes.length && nodes[i].baseH * nodes[i].fill <= 0.35) i++;
      if (i >= nodes.length) break;
      const segStart = Math.max(0, i - 1);
      while (i < nodes.length && nodes[i].baseH * nodes[i].fill > 0.35) i++;
      const segEnd = Math.min(nodes.length - 1, i);
      if (segEnd - segStart < 1) continue;

      capCtx.beginPath();
      const first = nodes[segStart];
      const last = nodes[segEnd];
      capCtx.moveTo(first.ox, padTop + first.edgeY + sink);
      for (let k = segStart; k < segEnd; k++) {
        const a = nodes[k];
        const b = nodes[k + 1];
        const ay = padTop + a.edgeY + sink - a.baseH * a.fill;
        const by = padTop + b.edgeY + sink - b.baseH * b.fill;
        capCtx.quadraticCurveTo(a.ox, ay, (a.ox + b.ox) * 0.5, (ay + by) * 0.5);
      }
      capCtx.lineTo(last.ox, padTop + last.edgeY + sink);

      for (let ox = last.ox; ox > first.ox; ox -= 1.5) {
        capCtx.lineTo(ox, padTop + topEdgeY(ox, width, rL, rR) + sink);
      }
      capCtx.lineTo(first.ox, padTop + first.edgeY + sink);
      capCtx.closePath();
      capCtx.fill();
    }
    capCtx.shadowBlur = 0;
    bank.dirty = false;
  }

  function rebuildDrifts() {
    if (!driftsLayer) return;
    const main = document.querySelector('main');
    if (!main) return;
    const mainRect = main.getBoundingClientRect();
    const prevByEl = new Map(banks.map(b => [b.el, b]));
    const next = [];
    const seen = new Set();

    const targets = main.querySelectorAll('.hero, .search-box, .filter-button, .recipe-card');
    const mobile = window.innerWidth <= 680;
    const capDpr = Math.min(window.devicePixelRatio || 1, mobile ? 1.5 : 2);

    targets.forEach((el, ti) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 56 || rect.height < 24) return;
      seen.add(el);

      const isHero = el.classList.contains('hero');
      const isSearch = el.classList.contains('search-box');
      const isCard = el.classList.contains('recipe-card');

      const cs = getComputedStyle(el);
      const halfMin = Math.min(rect.width, rect.height) * 0.5;
      const rL = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, halfMin);
      const rR = Math.min(parseFloat(cs.borderTopRightRadius) || 0, halfMin);

      const mobileScale = mobile ? 0.78 : 1.0;
      const baseMax = (isHero ? 12.0 : isSearch ? 9.5 : isCard ? 5.2 : 8.0) * mobileScale;
      const padTop = Math.ceil(baseMax + 8);
      const maxCornerY = Math.ceil(Math.max(rL, rR) * 0.55) + 4;
      const capH = padTop + maxCornerY;

      const absLeft = rect.left - mainRect.left;
      const absTop = rect.top - mainRect.top - padTop;

      const prev = prevByEl.get(el);
      if (prev && Math.abs(prev.width - rect.width) < 1 && Math.abs(prev.rL - rL) < 0.5 && Math.abs(prev.rR - rR) < 0.5 && prev.capH === capH) {
        prev.capCanvas.style.left = `${absLeft}px`;
        prev.capCanvas.style.top = `${absTop}px`;
        prev.absLeft = absLeft;
        prev.absTop = absTop;
        next.push(prev);
        return;
      }

      if (prev) prev.capCanvas.remove();

      const startX = rL > 2 ? Math.max(1.0, rL * 0.16) : 1.0;
      const endX = rect.width - (rR > 2 ? Math.max(1.0, rR * 0.16) : 1.0);
      const span = endX - startX;
      if (span < 30) return;

      const step = isCard ? 9 : 7;
      const count = Math.max(20, Math.min(140, Math.round(span / step)));
      const seed = (ti + 1) * 3.17;
      const taperL = Math.max(12, rL * 1.35);
      const taperR = Math.max(12, rR * 1.35);
      const nodes = [];
      for (let i = 0; i <= count; i++) {
        const u = i / count;
        const ox = startX + u * span;
        const edgeY = topEdgeY(ox, rect.width, rL, rR);
        const sL = Math.min(1, Math.max(0, ox - startX) / taperL);
        const sR = Math.min(1, Math.max(0, endX - ox) / taperR);
        const shoulder = Math.min(0.5 - 0.5 * Math.cos(sL * Math.PI), 0.5 - 0.5 * Math.cos(sR * Math.PI));
        const mound =
          0.74 +
          0.18 * Math.sin(u * 21.0 + seed) +
          0.12 * Math.cos(u * 39.0 + seed * 1.8) +
          0.07 * Math.sin(u * 61.0 + seed * 0.7);
        nodes.push({ ox, edgeY, baseH: Math.max(0, baseMax * mound * shoulder), fill: 1 });
      }
      nodes[0].baseH = 0;
      nodes[nodes.length - 1].baseH = 0;

      const capCanvas = document.createElement('canvas');
      capCanvas.className = 'winter-cap-canvas';
      capCanvas.width = Math.ceil(rect.width * capDpr);
      capCanvas.height = Math.ceil(capH * capDpr);
      capCanvas.style.cssText = `position:absolute;left:${absLeft}px;top:${absTop}px;width:${rect.width}px;height:${capH}px;pointer-events:none;`;
      const capCtx = capCanvas.getContext('2d');
      capCtx.setTransform(capDpr, 0, 0, capDpr, 0, 0);
      driftsLayer.append(capCanvas);

      const bank = {
        el, isHero, isCard, width: rect.width, capH, padTop, rL, rR, startX, endX,
        absLeft, absTop, capCanvas, capCtx, nodes, tmp: new Float32Array(nodes.length), dirty: true,
      };
      drawBank(bank);
      next.push(bank);
    });

    for (const [el, old] of prevByEl) {
      if (!seen.has(el)) old.capCanvas.remove();
    }
    banks = next;
  }

  function observeGrid() {
    if (gridObserver) return;
    const grid = document.getElementById('recipe-grid');
    if (!grid) return;
    gridObserver = new MutationObserver(() => scheduleRebuild());
    gridObserver.observe(grid, { childList: true });
    const filters = document.getElementById('filters');
    if (filters) {
      const fObs = new MutationObserver(() => setTimeout(scheduleRebuild, 40));
      fObs.observe(filters, { attributes: true, attributeFilter: ['hidden'] });
    }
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
      ctx.moveTo(0, 0); ctx.lineTo(0, -r);
      ctx.moveTo(0, -r * 0.58); ctx.lineTo(-r * 0.28, -r * 0.8);
      ctx.moveTo(0, -r * 0.58); ctx.lineTo(r * 0.28, -r * 0.8);
      ctx.stroke();
    }
    ctx.restore();
  }

  function spawnBurst(x, y, count = 12) {
    for (let i = 0; i < count; i++) {
      const ang = (Math.PI * 2 * i) / count + (Math.random() - 0.5) * 0.35;
      const spd = 1.4 + Math.random() * 3.6;
      bursts.push({
        x, y, vx: Math.cos(ang) * spd, vy: Math.sin(ang) * spd - 0.6,
        r: 1.6 + Math.random() * 2.5, life: 1, decay: 0.022 + Math.random() * 0.018, gold: i % 3 === 0,
      });
    }
  }

  function spawnClump(x, y, vx, vy, r, sourceEl) {
    if (clumps.length > 180) clumps.shift();
    clumps.push({ x, y, vx, vy, r, alpha: 0.82 + Math.random() * 0.14, wobble: Math.random() * Math.PI * 2, life: 1, sourceEl });
  }

  function addSnowAt(bank, rect, x, amount) {
    const nodes = bank.nodes;
    const relX = x - rect.left;
    const span = bank.endX - bank.startX;
    if (relX < bank.startX || relX > bank.endX || span <= 0) return;
    const idx = Math.max(1, Math.min(nodes.length - 2, Math.round(((relX - bank.startX) / span) * (nodes.length - 1))));
    const radius = 3;
    for (let j = Math.max(1, idx - radius); j <= Math.min(nodes.length - 2, idx + radius); j++) {
      const falloff = 1 - Math.abs(j - idx) / (radius + 1);
      nodes[j].fill = Math.min(1.22, nodes[j].fill + amount * falloff);
    }
    bank.dirty = true;
  }

  function frame(now) {
    if (!isActive()) { stop(); return; }
    if (canvas) {
      const cr = canvas.getBoundingClientRect();
      if (cr.width > 0 && (Math.abs(cr.width - w) > 0.5 || Math.abs(cr.height - h) > 0.5)) resize();
    }
    ctx.clearRect(0, 0, w, h);

    const mobile = w <= 680;
    const pointerFresh = pointer.active && (now - pointer.lastMove < 170);
    const windRadius = mobile ? 75 : 115;
    const dialogOpen = !!document.querySelector('dialog[open]');

    // 1. Falling ambient flakes (fast 2-layer arc on mobile — zero heavy radial gradients per frame!)
    for (const f of flakes) {
      f.wobble += f.wobbleSpeed;
      f.vx *= 0.96;
      const baseDrift = Math.sin(f.wobble) * (0.26 + f.layer * 0.12);

      if (pointerFresh && !mobile) {
        const dx = f.x - pointer.x;
        const dy = f.y - pointer.y;
        const distSq = dx * dx + dy * dy;
        if (distSq < windRadius * windRadius && distSq > 1) {
          const dist = Math.sqrt(distSq);
          const force = (1 - dist / windRadius) * (1.7 + f.layer * 0.65);
          f.vx += (dx / dist) * force + pointer.vx * 0.09;
          f.vy += (dy / dist) * force * 0.4 + pointer.vy * 0.05;
        }
      }

      const targetVy = f.layer === 2 ? 0.72 : f.layer === 1 ? 0.9 : 0.44;
      f.vy += (targetVy - f.vy) * 0.04;
      f.x += f.vx + baseDrift;
      f.y += f.vy;
      f.angle += f.spin;

      if (f.y > h + 16) { f.y = -14; f.x = Math.random() * w; f.vx = 0; }
      if (f.x < -16) f.x = w + 14;
      else if (f.x > w + 16) f.x = -14;

      if (f.layer === 2) {
        drawCrystal(f.x, f.y, f.r, f.angle, f.alpha);
      } else if (f.layer === 1 && !mobile) {
        ctx.fillStyle = `rgba(240,247,252,${f.alpha * 0.25})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 1.9, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255,253,246,${f.alpha})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r * 0.9, 0, Math.PI * 2); ctx.fill();
      } else {
        ctx.fillStyle = `rgba(244,249,252,${f.alpha})`;
        ctx.beginPath(); ctx.arc(f.x, f.y, f.r, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 2. Brush / relax / gently shed snowcaps ONLY when pointer moves or a bank is dirty — zero scroll lag!
    if (!dialogOpen && banks.length && (pointerFresh || now - lastShedAt > 260 || activeBrushLoop > 0)) {
      const topbarEl = document.querySelector('.topbar');
      const minY = topbarEl ? topbarEl.getBoundingClientRect().bottom : 0;
      const shouldShed = now - lastShedAt > 260;
      if (shouldShed) lastShedAt = now;
      let anyActive = false;

      if (shouldShed && !mobile) {
        const shedders = banks.filter(b => !b.isCard && b.el.isConnected);
        if (shedders.length) {
          const pick = shedders[Math.floor(Math.random() * shedders.length)];
          const r = pick.el.getBoundingClientRect();
          if (r.top >= minY && r.top < h) {
            const idx = 1 + Math.floor(Math.random() * (pick.nodes.length - 2));
            const node = pick.nodes[idx];
            if (node && node.fill > 0.45 && node.baseH > 1.5) {
              spawnClump(r.left + node.ox, r.top + node.edgeY + 1 - node.baseH * 0.3, (Math.random() - 0.5) * 0.6, 0.5 + Math.random() * 0.8, 1.3 + Math.random() * 1.4, pick.el);
            }
          }
        }
      }

      if (pointerFresh || activeBrushLoop > 0) {
        for (const bank of banks) {
          if (!bank.el.isConnected) continue;
          const rect = bank.el.getBoundingClientRect();
          if (rect.bottom < minY || rect.top > h + 24) continue;
          const nodes = bank.nodes;
          const tmp = bank.tmp;
          const brushR = bank.isCard ? (mobile ? 34 : 44) : (mobile ? 46 : 62);
          const nearPointer = pointerFresh && pointer.y >= rect.top - brushR && pointer.y <= rect.top + 36 + brushR && pointer.x >= rect.left - brushR && pointer.x <= rect.right + brushR;
          let changed = false;

          if (nearPointer) {
            const sigma = brushR * 0.52;
            const invTwoSigmaSq = 1 / (2 * sigma * sigma);
            for (let i = 1; i < nodes.length - 1; i++) {
              const n = nodes[i];
              const nx = rect.left + n.ox;
              const baseY = rect.top + n.edgeY + 0.85;
              const dx = nx - pointer.x;
              const dy = baseY - pointer.y;
              const distSq = dx * dx + dy * dy;
              if (distSq < brushR * brushR && n.fill > 0.02) {
                const take = Math.min(n.fill, 0.14 * Math.exp(-distSq * invTwoSigmaSq));
                n.fill = Math.max(0, n.fill - take);
                if (n.fill < 0.03) n.fill = 0;
                changed = true;
                if (take > 0.02 && Math.random() < 0.34) {
                  spawnClump(nx + (Math.random() - 0.5) * 6, baseY - n.baseH * Math.min(1.2, n.fill) * 0.55, pointer.vx * 0.16 + (Math.random() - 0.5) * 2.0, -0.4 + Math.random() * 1.3, 1.4 + Math.random() * 2.0, bank.el);
                }
              }
            }
          }

          let needsSmooth = false;
          for (let i = 1; i < nodes.length - 1; i++) {
            const n = nodes[i];
            if (n.fill > 0 && n.fill < 1) { n.fill = Math.min(1, n.fill + 0.0005); needsSmooth = true; changed = true; }
            else if (n.fill === 0 && Math.random() < 0.0006) { n.fill = 0.05; needsSmooth = true; changed = true; }
            else if (n.fill > 1) { n.fill = Math.max(1, n.fill - 0.0014); needsSmooth = true; changed = true; }
            if (n.fill !== 1) anyActive = true;
          }
          if (needsSmooth) {
            tmp[0] = nodes[0].fill; tmp[nodes.length - 1] = nodes[nodes.length - 1].fill;
            for (let i = 1; i < nodes.length - 1; i++) {
              tmp[i] = nodes[i].fill === 0 ? 0 : nodes[i].fill * 0.8 + (nodes[i - 1].fill + nodes[i + 1].fill) * 0.1;
            }
            for (let i = 1; i < nodes.length - 1; i++) nodes[i].fill = tmp[i] < 0.035 ? 0 : tmp[i];
          }
          if (changed || bank.dirty) drawBank(bank);
        }
        activeBrushLoop = anyActive ? 1 : 0;
      }
    }

    // 3. Falling brushed/shed clumps settling onto lower cards
    if (clumps.length) {
      for (let i = clumps.length - 1; i >= 0; i--) {
        const c = clumps[i];
        c.wobble += 0.08;
        c.vy += 0.085;
        c.vx *= 0.97;
        c.x += c.vx + Math.sin(c.wobble) * 0.3;
        c.y += c.vy;

        let landed = false;
        if (c.vy > 0.2 && !dialogOpen && banks.length) {
          for (const bank of banks) {
            if (bank.el === c.sourceEl || !bank.el.isConnected) continue;
            const rect = bank.el.getBoundingClientRect();
            const relX = c.x - rect.left;
            if (relX < bank.startX || relX > bank.endX) continue;
            const surfaceY = rect.top + topEdgeY(relX, bank.width, bank.rL, bank.rR) + 1;
            if (c.y >= surfaceY - 3 && c.y <= surfaceY + 12) {
              addSnowAt(bank, rect, c.x, 0.08);
              activeBrushLoop = 1;
              landed = true;
              break;
            }
          }
        }
        c.life -= 0.01;
        if (landed || c.life <= 0 || c.y > h + 16 || c.x < -20 || c.x > w + 20) {
          clumps.splice(i, 1);
          continue;
        }
        const r = c.r * Math.min(1, c.life * 1.8);
        const a = c.alpha * Math.min(1, c.life * 1.5);
        ctx.fillStyle = `rgba(235, 245, 255, ${a * 0.45})`;
        ctx.beginPath(); ctx.arc(c.x, c.y, r * 1.55, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = `rgba(255, 255, 255, ${a})`;
        ctx.beginPath(); ctx.arc(c.x, c.y, r * 0.85, 0, Math.PI * 2); ctx.fill();
      }
    }

    // 4. Sparkle bursts
    for (let i = bursts.length - 1; i >= 0; i--) {
      const b = bursts[i];
      b.x += b.vx; b.y += b.vy; b.vy += 0.06; b.vx *= 0.96; b.life -= b.decay;
      if (b.life <= 0) { bursts.splice(i, 1); continue; }
      ctx.beginPath(); ctx.arc(b.x, b.y, b.r * b.life, 0, Math.PI * 2);
      ctx.fillStyle = b.gold ? `rgba(248,214,132,${b.life})` : `rgba(255,253,246,${b.life * 0.9})`;
      ctx.fill();
    }

    raf = requestAnimationFrame(frame);
  }

  function start() {
    if (!isActive()) return;
    ensureCanvas();
    observeGrid();
    if (!raf) {
      if (!flakes.length) initFlakes();
      rebuildDrifts();
      raf = requestAnimationFrame(frame);
    }
  }

  function stop() {
    if (raf) { cancelAnimationFrame(raf); raf = 0; }
    if (ctx) ctx.clearRect(0, 0, w, h);
    clearDriftsLayer();
  }

  function handlePointer(x, y) {
    pointer.vx = Math.max(-28, Math.min(28, x - (pointer.x < -1000 ? x : pointer.x)));
    pointer.vy = Math.max(-28, Math.min(28, y - (pointer.y < -1000 ? y : pointer.y)));
    pointer.x = x; pointer.y = y; pointer.active = true; pointer.lastMove = performance.now();
  }

  window.addEventListener('pointermove', e => { if (isActive()) handlePointer(e.clientX, e.clientY); }, { passive: true });
  window.addEventListener('pointerdown', e => {
    if (!isActive()) return;
    handlePointer(e.clientX, e.clientY);
    if (!e.target.closest?.('button, a, input, select, textarea, dialog')) spawnBurst(e.clientX, e.clientY, 10);
  }, { passive: true });
  window.addEventListener('pointerleave', () => { pointer.active = false; });
  window.addEventListener('resize', () => { if (canvas) resize(); });
  document.addEventListener('visibilitychange', () => { if (isActive()) start(); else stop(); });
  reduced.addEventListener('change', () => { if (isActive()) start(); else stop(); });

  const observer = new MutationObserver(() => { if (isActive()) start(); else stop(); });
  observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme'] });

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
  window.addEventListener('load', () => { if (isActive()) rebuildDrifts(); });
  window.__kroshkaSnowBurst = spawnBurst;
})();
