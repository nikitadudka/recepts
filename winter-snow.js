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
  let clumps = []; // cascading brushed/shed snow clumps that land on lower windows & cards
  let drifts = []; // rounded-corner snowcaps on hero, search bar, filter button & recipe cards
  let pointer = { x: -9999, y: -9999, vx: 0, vy: 0, active: false, lastMove: 0 };
  let lastDriftUpdate = 0;
  let lastShedAt = 0;
  let gridObserver = null;
  let rebuildScheduled = false;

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
    // Measure actual CSS box of the fixed canvas (NOT window.innerWidth, which includes classic macOS scrollbars and shifts all coordinates left!).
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

  // Exact top border Y offset relative to rect.top for a rounded rectangle with top radii (rL, rR).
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

  function rebuildDrifts() {
    const prevByEl = new Map(drifts.map(d => [d.el, d]));
    const targets = document.querySelectorAll('.hero, .search-box, .filter-button, .recipe-card');
    const next = [];

    targets.forEach((el, ti) => {
      const rect = el.getBoundingClientRect();
      if (rect.width < 56 || rect.height < 24) return;
      const isHero = el.classList.contains('hero');
      const isSearch = el.classList.contains('search-box');
      const isCard = el.classList.contains('recipe-card');
      const kind = isHero ? 'hero' : isSearch ? 'search' : isCard ? 'card' : 'filter';

      const cs = getComputedStyle(el);
      const halfMin = Math.min(rect.width, rect.height) * 0.5;
      const rL = Math.min(parseFloat(cs.borderTopLeftRadius) || 0, halfMin);
      const rR = Math.min(parseFloat(cs.borderTopRightRadius) || 0, halfMin);

      // Start/end cleanly along the rounded corner shoulder — zero sharp tips or boxy overhang.
      const startX = rL > 2 ? Math.max(1.0, rL * 0.16) : 1.0;
      const endX = rect.width - (rR > 2 ? Math.max(1.0, rR * 0.16) : 1.0);
      const span = endX - startX;
      if (span < 30) return;

      const prev = prevByEl.get(el);
      if (prev && Math.abs(prev.width - rect.width) < 1.5 && Math.abs(prev.rL - rL) < 0.5 && Math.abs(prev.rR - rR) < 0.5) {
        next.push(prev);
        return;
      }

      const mobileScale = w <= 680 ? 0.78 : 1.0;
      const step = isCard ? 9 : 7;
      const count = Math.max(20, Math.min(140, Math.round(span / step)));
      const seed = (ti + 1) * 3.17;
      const taperL = Math.max(12, rL * 1.35);
      const taperR = Math.max(12, rR * 1.35);
      const baseMax = (isHero ? 12.0 : isSearch ? 9.5 : isCard ? 5.2 : 8.0) * mobileScale;

      const nodes = [];
      for (let i = 0; i <= count; i++) {
        const u = i / count;
        const ox = startX + u * span;
        const edgeY = topEdgeY(ox, rect.width, rL, rR);
        const distL = Math.max(0, ox - startX);
        const distR = Math.max(0, endX - ox);
        const sL = Math.min(1, distL / taperL);
        const sR = Math.min(1, distR / taperR);
        // Zero-slope cosine ease melts tangentially onto the curved border with no pointy wing tips.
        const shoulder = Math.min(
          0.5 - 0.5 * Math.cos(sL * Math.PI),
          0.5 - 0.5 * Math.cos(sR * Math.PI)
        );

        const mound =
          0.74 +
          0.18 * Math.sin(u * 21.0 + seed) +
          0.12 * Math.cos(u * 39.0 + seed * 1.8) +
          0.07 * Math.sin(u * 61.0 + seed * 0.7);

        const cap = Math.max(0, baseMax * mound * shoulder);
        nodes.push({ ox, edgeY, baseH: cap, fill: 1 });
      }

      // Guarantee razor-clean zero tips flush on the rounded border arc.
      nodes[0].baseH = 0;
      nodes[nodes.length - 1].baseH = 0;
      next.push({ el, kind, isHero, isCard, width: rect.width, rL, rR, startX, endX, nodes, tmp: new Float32Array(nodes.length) });
    });

    drifts = next;
  }

  function observeGrid() {
    if (gridObserver) return;
    const grid = document.getElementById('recipe-grid');
    if (!grid) return;
    gridObserver = new MutationObserver(() => scheduleRebuild());
    gridObserver.observe(grid, { childList: true });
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

  function spawnClump(x, y, vx, vy, r, sourceEl) {
    if (clumps.length > 260) clumps.shift();
    clumps.push({
      x, y, vx, vy, r,
      alpha: 0.82 + Math.random() * 0.16,
      wobble: Math.random() * Math.PI * 2,
      life: 1,
      sourceEl,
      settled: false,
    });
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
  }

  function frame(now) {
    if (!isActive()) {
      stop();
      return;
    }
    // Keep canvas bitmap locked 1:1 to its actual rendered CSS box even if a scrollbar appears/disappears.
    if (canvas) {
      const cr = canvas.getBoundingClientRect();
      if (cr.width > 0 && (Math.abs(cr.width - w) > 0.5 || Math.abs(cr.height - h) > 0.5)) {
        resize();
      }
    }
    if (now - lastDriftUpdate > 1400) {
      lastDriftUpdate = now;
      observeGrid();
      if (!drifts.length) rebuildDrifts();
    }
    ctx.clearRect(0, 0, w, h);

    const pointerFresh = pointer.active && (now - pointer.lastMove < 170);
    const windRadius = w <= 680 ? 85 : 120;
    const dialogOpen = !!document.querySelector('dialog[open]');
    const topbarEl = document.querySelector('.topbar');
    const minY = topbarEl ? topbarEl.getBoundingClientRect().bottom : 0;

    // Gather visible snowbanks once for drawing, brushing, shedding & clump collisions.
    const visibleBanks = [];
    if (!dialogOpen) {
      for (const bank of drifts) {
        if (!bank.el.isConnected) continue;
        const rect = bank.el.getBoundingClientRect();
        if (rect.width < 56 || rect.bottom < minY || rect.top > h + 24 || rect.top + 18 < minY) continue;
        visibleBanks.push({ bank, rect });
      }
    }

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

      // Tiny chance a real falling flake tops up a brushed snowbank
      if (f.layer === 1 && visibleBanks.length && Math.random() < 0.06) {
        for (const vb of visibleBanks) {
          if (f.y >= vb.rect.top - 4 && f.y <= vb.rect.top + 4 && f.x >= vb.rect.left + vb.bank.startX && f.x <= vb.rect.left + vb.bank.endX) {
            addSnowAt(vb.bank, vb.rect, f.x, 0.03);
            break;
          }
        }
      }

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

    // 2. Gentle ambient shedding from upper snowcaps (hero, search, filter) down onto windows & cards below
    if (visibleBanks.length && now - lastShedAt > 140) {
      lastShedAt = now;
      const shedders = visibleBanks.filter(vb => !vb.bank.isCard && vb.rect.top >= minY - 4);
      if (shedders.length) {
        const pick = shedders[Math.floor(Math.random() * shedders.length)];
        const { bank, rect } = pick;
        const idx = 1 + Math.floor(Math.random() * (bank.nodes.length - 2));
        const node = bank.nodes[idx];
        if (node && node.fill > 0.35 && node.baseH > 1.5) {
          const sx = rect.left + node.ox;
          const sy = rect.top + node.edgeY + 1.0 - node.baseH * Math.min(1, node.fill) * 0.35;
          spawnClump(sx, sy, (Math.random() - 0.5) * 0.7, 0.5 + Math.random() * 0.9, 1.3 + Math.random() * 1.6, bank.el);
        }
      }
    }

    // 3. Rounded-corner hugging snowcaps — clipped smoothly beneath sticky topbar
    if (visibleBanks.length) {
      ctx.save();
      ctx.beginPath();
      ctx.rect(0, minY, w, Math.max(0, h - minY));
      ctx.clip();

      for (const { bank, rect } of visibleBanks) {
        const nodes = bank.nodes;
        const tmp = bank.tmp;
        const brushR = bank.isCard ? (w <= 680 ? 34 : 44) : (w <= 680 ? 46 : 62);
        const sigma = brushR * 0.52;
        const invTwoSigmaSq = 1 / (2 * sigma * sigma);
        let needsSmooth = false;
        let maxH = 0;
        const sink = bank.isCard ? 0.65 : 0.85;

        for (let i = 0; i < nodes.length; i++) {
          const n = nodes[i];
          const nx = rect.left + n.ox;
          const baseY = rect.top + n.edgeY + sink;

          if (i > 0 && i < nodes.length - 1 && pointerFresh) {
            const dx = nx - pointer.x;
            const dy = baseY - pointer.y;
            const distSq = dx * dx + dy * dy;
            if (distSq < brushR * brushR && n.fill > 0.02) {
              const g = Math.exp(-distSq * invTwoSigmaSq);
              const take = Math.min(n.fill, 0.14 * g);
              n.fill = Math.max(0, n.fill - take);
              needsSmooth = true;

              if (take > 0.02 && Math.random() < 0.36) {
                spawnClump(
                  nx + (Math.random() - 0.5) * 6,
                  baseY - n.baseH * Math.min(1.2, n.fill) * 0.55,
                  pointer.vx * 0.16 + (Math.random() - 0.5) * 2.1,
                  -0.4 + Math.random() * 1.4,
                  1.5 + Math.random() * 2.2,
                  bank.el
                );
              }
            }
          }

          if (n.fill < 0.03) n.fill = 0;
          if (n.fill > 0 && n.fill < 1) n.fill = Math.min(1, n.fill + 0.00045);
          else if (n.fill === 0 && Math.random() < 0.0008) n.fill = 0.05;
          else if (n.fill > 1) n.fill = Math.max(1, n.fill - 0.0012);
          if (Math.abs(n.fill - 1) > 0.015 && n.fill > 0) needsSmooth = true;
        }

        // Smooth Gaussian/Laplacian relaxation removes jagged step cliffs while keeping cleared gaps empty.
        if (needsSmooth) {
          tmp[0] = nodes[0].fill;
          tmp[nodes.length - 1] = nodes[nodes.length - 1].fill;
          for (let i = 1; i < nodes.length - 1; i++) {
            tmp[i] = nodes[i].fill === 0 ? 0 : nodes[i].fill * 0.8 + (nodes[i - 1].fill + nodes[i + 1].fill) * 0.1;
          }
          for (let i = 1; i < nodes.length - 1; i++) {
            nodes[i].fill = tmp[i] < 0.035 ? 0 : tmp[i];
          }
        }

        for (let i = 0; i < nodes.length; i++) {
          const curH = nodes[i].baseH * nodes[i].fill;
          if (curH > maxH) maxH = curH;
        }
        if (maxH < 0.7) continue;

        const minEdgeY = rect.top + sink;
        const maxEdgeY = rect.top + Math.max(nodes[0].edgeY, nodes[nodes.length - 1].edgeY) + sink;
        const grad = ctx.createLinearGradient(0, minEdgeY - maxH, 0, maxEdgeY + 0.5);
        grad.addColorStop(0, 'rgba(253, 255, 255, 0.97)');
        grad.addColorStop(0.56, 'rgba(232, 243, 253, 0.93)');
        grad.addColorStop(1, 'rgba(182, 212, 238, 0.86)');

        ctx.fillStyle = grad;
        ctx.lineJoin = 'round';
        ctx.shadowColor = bank.isCard ? 'rgba(202, 228, 252, 0.18)' : 'rgba(202, 228, 252, 0.28)';
        ctx.shadowBlur = bank.isCard ? 4 : 6;

        // Draw each contiguous snow pillow separately — brushed gaps stay 100% clean (no white line left behind!).
        let i = 0;
        while (i < nodes.length) {
          while (i < nodes.length && nodes[i].baseH * nodes[i].fill <= 0.35) i++;
          if (i >= nodes.length) break;
          const segStart = Math.max(0, i - 1);
          while (i < nodes.length && nodes[i].baseH * nodes[i].fill > 0.35) i++;
          const segEnd = Math.min(nodes.length - 1, i);
          if (segEnd - segStart < 1) continue;

          ctx.beginPath();
          const first = nodes[segStart];
          const last = nodes[segEnd];
          ctx.moveTo(rect.left + first.ox, rect.top + first.edgeY + sink);
          for (let k = segStart; k < segEnd; k++) {
            const a = nodes[k];
            const b = nodes[k + 1];
            const ax = rect.left + a.ox;
            const ay = rect.top + a.edgeY + sink - a.baseH * a.fill;
            const bx = rect.left + b.ox;
            const by = rect.top + b.edgeY + sink - b.baseH * b.fill;
            ctx.quadraticCurveTo(ax, ay, (ax + bx) * 0.5, (ay + by) * 0.5);
          }
          ctx.lineTo(rect.left + last.ox, rect.top + last.edgeY + sink);

          // Trace bottom edge along the exact analytical rounded-corner arc only across this snow segment.
          const stepBack = 1.5;
          for (let ox = last.ox; ox > first.ox; ox -= stepBack) {
            ctx.lineTo(rect.left + ox, rect.top + topEdgeY(ox, bank.width, bank.rL, bank.rR) + sink);
          }
          ctx.lineTo(rect.left + first.ox, rect.top + first.edgeY + sink);
          ctx.closePath();
          ctx.fill();
        }
        ctx.shadowBlur = 0;
      }

      ctx.restore();
    }

    // 4. Cascading falling snow clumps — bounce & settle onto lower windows and recipe cards!
    for (let i = clumps.length - 1; i >= 0; i--) {
      const c = clumps[i];
      c.wobble += 0.08;
      c.vy += 0.085;
      c.vx *= 0.97;
      c.x += c.vx + Math.sin(c.wobble) * 0.32;
      c.y += c.vy;

      let landed = false;
      if (c.vy > 0.2 && visibleBanks.length) {
        for (const { bank, rect } of visibleBanks) {
          if (bank.el === c.sourceEl) continue;
          const relX = c.x - rect.left;
          if (relX < bank.startX || relX > bank.endX) continue;
          const surfaceY = rect.top + topEdgeY(relX, rect.width, bank.rL, bank.rR) + 1;
          if (c.y >= surfaceY - 3 && c.y <= surfaceY + 12) {
            addSnowAt(bank, rect, c.x, 0.08);
            // Tiny landing splash puff
            for (let k = 0; k < 2; k++) {
              bursts.push({
                x: c.x,
                y: surfaceY,
                vx: (Math.random() - 0.5) * 1.4,
                vy: -0.6 - Math.random() * 1.0,
                r: 1.2 + Math.random() * 1.4,
                life: 0.72,
                decay: 0.045,
                gold: false,
              });
            }
            landed = true;
            break;
          }
        }
      }

      c.life -= 0.008;
      if (landed || c.life <= 0 || c.y > h + 16 || c.x < -20 || c.x > w + 20) {
        clumps.splice(i, 1);
        continue;
      }

      const r = c.r * Math.min(1, c.life * 1.8);
      const a = c.alpha * Math.min(1, c.life * 1.5);
      const g = ctx.createRadialGradient(c.x, c.y, 0, c.x, c.y, r * 1.8);
      g.addColorStop(0, `rgba(255, 255, 255, ${a})`);
      g.addColorStop(0.6, `rgba(226, 240, 252, ${a * 0.55})`);
      g.addColorStop(1, 'rgba(210, 232, 248, 0)');
      ctx.fillStyle = g;
      ctx.beginPath();
      ctx.arc(c.x, c.y, r * 1.8, 0, Math.PI * 2);
      ctx.fill();
    }

    // 5. Sparkle / impact splash bursts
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
