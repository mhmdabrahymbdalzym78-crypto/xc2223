'use strict';
/* NEXUS Galaxy: خلفية مجرة متحركة + مؤثرات. تقلل جودتها تلقائيًا لو الجهاز بطيء. */
(() => {
  const root = document.documentElement, KEY = 'nexus_fx';
  let on = true;
  try { on = localStorage.getItem(KEY) !== 'off'; } catch {}
  root.classList.add('galaxy'); root.classList.toggle('fx-off', !on);

  const cv = document.createElement('canvas'); cv.id = 'galaxy'; cv.setAttribute('aria-hidden', 'true');
  const spot = document.createElement('div'); spot.id = 'spot'; spot.setAttribute('aria-hidden', 'true');
  document.body.prepend(spot); document.body.prepend(cv);
  const g = cv.getContext('2d');
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;

  let W = 0, H = 0, dpr = 1, q = 3, last = 0, ema = 16, frames = 0, nextShot = 2500, raf = 0;
  let stars = [], orbs = [], shots = [], sparks = [], nebula = null, sprites = [], rgb = '216,180,106';
  let mx = 0, my = 0, tx = 0, ty = 0;
  const rnd = (a, b) => a + Math.random() * (b - a);

  const sprite = c => {
    const s = 96, k = document.createElement('canvas'); k.width = k.height = s;
    const x = k.getContext('2d'), gr = x.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    gr.addColorStop(0, `rgba(${c},.55)`); gr.addColorStop(.4, `rgba(${c},.18)`); gr.addColorStop(1, `rgba(${c},0)`);
    x.fillStyle = gr; x.fillRect(0, 0, s, s); return k;
  };
  function readAccent() {
    const v = getComputedStyle(root).getPropertyValue('--rgb').trim();
    if (v && v !== rgb) { rgb = v; build(); }
  }
  function build() {
    sprites = ['167,139,250', '34,211,238', rgb].map(sprite);
    // سديم ثابت يُرسم مرة واحدة بدقة منخفضة ثم يُحرَّك
    const w = Math.ceil(W / 3), h = Math.ceil(H / 3);
    nebula = document.createElement('canvas'); nebula.width = w; nebula.height = h;
    const x = nebula.getContext('2d');
    [[.2, .25, .5, '124,58,237', .42], [.8, .3, .45, '6,182,212', .26], [.55, .85, .55, '219,39,119', .2], [.1, .9, .4, rgb, .16], [.9, .8, .4, '91,47,208', .3]]
      .forEach(([px, py, pr, c, a]) => {
        const r = pr * Math.max(w, h), gr = x.createRadialGradient(px * w, py * h, 0, px * w, py * h, r);
        gr.addColorStop(0, `rgba(${c},${a})`); gr.addColorStop(1, `rgba(${c},0)`);
        x.fillStyle = gr; x.fillRect(0, 0, w, h);
      });
    const n = [0, 50, 90, 140][q];
    stars = Array.from({ length: n }, () => {
      const d = Math.random(); // العمق: الأبعد أصغر وأبطأ
      return { x: rnd(0, W), y: rnd(0, H), d, s: .6 + d * 1.6, v: .004 + d * .018, tw: rnd(.5, 2.5), ph: rnd(0, 6.28), c: Math.random() < .25 ? '167,139,250' : Math.random() < .35 ? '34,211,238' : '255,255,255' };
    });
    orbs = q >= 2 ? Array.from({ length: q === 3 ? 14 : 7 }, () => newOrb(true)) : [];
  }
  function newOrb(anywhere) {
    return { x: rnd(0, W), y: anywhere ? rnd(0, H) : H + 80, r: rnd(24, 90), vy: rnd(.006, .02), vx: rnd(-.01, .01), s: Math.floor(rnd(0, 3)), a: rnd(.25, .7), ph: rnd(0, 6.28) };
  }
  function size() {
    dpr = Math.min(devicePixelRatio || 1, q >= 3 ? 1.5 : 1);
    W = innerWidth; H = innerHeight;
    cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); build(); draw(performance.now(), 16);
  }

  function draw(t, dt) {
    g.fillStyle = '#03020a'; g.fillRect(0, 0, W, H);
    mx += (tx - mx) * .05; my += (ty - my) * .05;
    // السديم يتنفس ويتحرك ببطء مع حركة اللمس
    const sc = 1.08 + Math.sin(t / 9000) * .03;
    g.save(); g.translate(W / 2 + mx * 18, H / 2 + my * 12); g.rotate(Math.sin(t / 22000) * .03); g.scale(sc, sc);
    g.globalAlpha = .9; g.drawImage(nebula, -W / 2, -H / 2, W, H); g.restore();

    for (const s of stars) {
      s.y -= s.v * dt; s.x += s.v * dt * .3;
      if (s.y < -4) { s.y = H + 4; s.x = rnd(0, W); } if (s.x > W + 4) s.x = -4;
      const a = .35 + .65 * (.5 + .5 * Math.sin(t / 1000 * s.tw + s.ph));
      g.fillStyle = `rgba(${s.c},${a})`;
      const px = s.x + mx * s.d * 28, py = s.y + my * s.d * 18;
      g.fillRect(px, py, s.s, s.s);
      if (s.d > .85) { g.fillStyle = `rgba(${s.c},${a * .15})`; g.fillRect(px - 3, py - 3, s.s + 6, s.s + 6); }
    }
    if (q >= 3) { // خطوط كوكبات بين النجوم القريبة
      const near = stars.filter(s => s.d > .6);
      for (let i = 0; i < near.length; i++) for (let j = i + 1; j < near.length; j++) {
        const dx = near[i].x - near[j].x, dy = near[i].y - near[j].y, d2 = dx * dx + dy * dy;
        if (d2 < 14400) { g.strokeStyle = `rgba(167,139,250,${(1 - d2 / 14400) * .22})`; g.lineWidth = .6; g.beginPath(); g.moveTo(near[i].x + mx * near[i].d * 28, near[i].y + my * near[i].d * 18); g.lineTo(near[j].x + mx * near[j].d * 28, near[j].y + my * near[j].d * 18); g.stroke(); }
      }
    }
    for (const o of orbs) {
      o.y -= o.vy * dt; o.x += o.vx * dt;
      if (o.y < -100) Object.assign(o, newOrb(false));
      g.globalAlpha = o.a * (.7 + .3 * Math.sin(t / 2500 + o.ph));
      g.drawImage(sprites[o.s], o.x - o.r + mx * 40, o.y - o.r, o.r * 2, o.r * 2);
    }
    g.globalAlpha = 1;
    if (q >= 2 && t > nextShot) { nextShot = t + rnd(3500, 8000); const a = rnd(.5, .9); shots.push({ x: rnd(W * .2, W), y: rnd(0, H * .4), vx: -Math.cos(a) * .9, vy: Math.sin(a) * .9, life: 1 }); }
    shots = shots.filter(s => (s.life -= dt / 900) > 0);
    for (const s of shots) {
      s.x += s.vx * dt; s.y += s.vy * dt;
      const gr = g.createLinearGradient(s.x, s.y, s.x - s.vx * 150, s.y - s.vy * 150);
      gr.addColorStop(0, `rgba(255,255,255,${s.life})`); gr.addColorStop(1, 'rgba(167,139,250,0)');
      g.strokeStyle = gr; g.lineWidth = 1.8; g.beginPath(); g.moveTo(s.x, s.y); g.lineTo(s.x - s.vx * 150, s.y - s.vy * 150); g.stroke();
    }
    sparks = sparks.filter(p => (p.life -= dt / 800) > 0);
    for (const p of sparks) {
      p.vy += .0006 * dt; p.x += p.vx * dt; p.y += p.vy * dt;
      g.fillStyle = `rgba(${p.c},${p.life})`; g.beginPath(); g.arc(p.x, p.y, p.r * p.life + .4, 0, 6.283); g.fill();
    }
  }

  function frame(t) {
    raf = requestAnimationFrame(frame);
    if (document.hidden || !on || root.dataset.theme === 'light') { last = t; return; }
    const dt = Math.min(t - last, 100); if (!last) { last = t; return; }
    if (q <= 1 && dt < 32) return;
    last = t; ema = ema * .93 + dt * .07;
    if (++frames % 90 === 0) {
      readAccent();
      // لو الجهاز بطيء نقلل الجودة تلقائيًا
      if (ema > 36 && q > 1) { q--; ema = 16; size(); return; }
    }
    draw(t, dt);
  }

  // شرارات عند الإرسال أو التفاعل
  function burst(x, y, n = 26) {
    if (!on || calm || root.dataset.theme === 'light' || !cv.isConnected) return;
    const cols = ['167,139,250', '34,211,238', rgb, '255,255,255'];
    for (let i = 0; i < n; i++) { const a = rnd(0, 6.283), s = rnd(.08, .4); sparks.push({ x, y, vx: Math.cos(a) * s, vy: Math.sin(a) * s - .15, r: rnd(1.5, 3.5), life: 1, c: cols[i % 4] }); }
  }
  document.addEventListener('submit', e => {
    if (e.target.id !== 'composer' || !document.getElementById('text').value.trim()) return;
    const r = document.querySelector('.send').getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, 34);
  }, true);
  document.addEventListener('click', e => {
    const b = e.target.closest('.chip,.tools button,.btn.gold');
    if (b) { const r = b.getBoundingClientRect(); burst(r.left + r.width / 2, r.top + r.height / 2, 14); }
  }, true);

  // تأثير الحركة مع اللمس والماوس
  addEventListener('pointermove', e => {
    tx = e.clientX / innerWidth - .5; ty = e.clientY / innerHeight - .5;
    if (matchMedia('(hover:hover)').matches) spot.style.transform = `translate(${e.clientX}px,${e.clientY}px)`;
  }, { passive: true });

  // زرار تشغيل وإيقاف المؤثرات
  const btn = document.createElement('button');
  btn.className = 'icon fxbtn'; btn.type = 'button'; btn.title = 'المؤثرات المتحركة';
  const mark = () => { btn.classList.toggle('on', on); btn.setAttribute('aria-pressed', on); };
  btn.append(typeof icon === 'function' ? icon('bolt') : document.createTextNode('✦'));
  btn.onclick = () => {
    on = !on; root.classList.toggle('fx-off', !on); mark();
    try { localStorage.setItem(KEY, on ? 'on' : 'off'); } catch {}
    if (typeof toast === 'function') toast(on ? 'المؤثرات تعمل ✨' : 'تم إيقاف المؤثرات');
  };
  mark();
  const grow = document.querySelector('.rail .grow'); if (grow) grow.before(btn);

  addEventListener('resize', size);
  size();
  if (!calm) raf = requestAnimationFrame(frame);
  // لوحة المؤثرات متاحة للاختبار
  window.__galaxy = { burst, get q() { return q; } };
})();
