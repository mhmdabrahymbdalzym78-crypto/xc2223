'use strict';
/* المؤثرات وأدوات الواجهة */
setTimeout(() => $('splash')?.remove(), 2200);

// خلفية نجوم متصلة، تتوقف عند الدخول للمحادثة أو إخفاء الصفحة لتوفير البطارية
(() => {
  const c = $('stars'), g = c.getContext('2d'), calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  let w, h, dots = [];
  function size() {
    const r = devicePixelRatio || 1; w = innerWidth; h = innerHeight;
    c.width = w * r; c.height = h * r; g.setTransform(r, 0, 0, r, 0, 0);
    dots = Array.from({ length: Math.min(90, w * h / 14000) | 0 }, () => ({ x: Math.random() * w, y: Math.random() * h, vx: (Math.random() - .5) * .25, vy: (Math.random() - .5) * .25 }));
  }
  function frame() {
    requestAnimationFrame(frame);
    if ($('auth').hidden || document.hidden) { c.hidden = true; return; }
    c.hidden = false; g.clearRect(0, 0, w, h);
    const rgb = getComputedStyle(document.documentElement).getPropertyValue('--rgb');
    dots.forEach((a, i) => {
      a.x = (a.x + a.vx + w) % w; a.y = (a.y + a.vy + h) % h;
      g.fillStyle = `rgba(${rgb},.8)`; g.fillRect(a.x, a.y, 1.6, 1.6);
      for (const b of dots.slice(i + 1)) {
        const d = Math.hypot(a.x - b.x, a.y - b.y);
        if (d < 120) { g.strokeStyle = `rgba(${rgb},${(1 - d / 120) * .22})`; g.beginPath(); g.moveTo(a.x, a.y); g.lineTo(b.x, b.y); g.stroke(); }
      }
    });
  }
  size(); addEventListener('resize', size); if (!calm) frame();
})();

// ميل ثلاثي الأبعاد مع حركة الماوس
addEventListener('pointermove', e => {
  if ($('auth').hidden) return;
  $('stage').style.setProperty('--ry', ((e.clientX / innerWidth - .5) * 16) + 'deg');
  $('stage').style.setProperty('--rx', ((.5 - e.clientY / innerHeight) * 12) + 'deg');
});

$('filters').onclick = e => {
  const f = e.target.dataset.f; if (!f) return;
  S.filter = f; [...$('filters').children].forEach(b => b.classList.toggle('on', b === e.target)); renderSide();
};
$('logout').onclick = async () => { await api.signOut(); location.reload(); };

const wide = () => matchMedia('(min-width:1181px)').matches;
$('info-btn').onclick = () => { $('app').classList.toggle('with-info'); renderInfo(); };
$('info-x').onclick = () => $('app').classList.remove('with-info');
if (wide()) $('app').classList.add('with-info');

const box = $('messages');
box.addEventListener('scroll', () => $('down').hidden = box.scrollHeight - box.scrollTop - box.clientHeight < 200);
$('down').onclick = () => box.scrollTo({ top: box.scrollHeight, behavior: 'smooth' });

function setAccent(a) {
  document.documentElement.dataset.accent = a;
  document.querySelectorAll('#accents button').forEach(b => b.classList.toggle('on', b.dataset.a === a));
  try { localStorage.setItem('nexus_accent', a); } catch {}
}
let accent = 'gold';
try { accent = localStorage.getItem('nexus_accent') || 'gold'; } catch {}
setAccent(accent);
document.querySelectorAll('#accents button').forEach(b => b.onclick = () => setAccent(b.dataset.a));
$('settings-btn').onclick = () => $('settings-dlg').showModal();

/* لوحة البحث السريع Ctrl+K */
function paletteItems() {
  const q = $('palette-input').value.trim().toLowerCase();
  const choose = fn => async () => { $('palette-dlg').close(); await fn(); };
  return [
    ...S.rooms.filter(r => r.kind === 'channel').map(r => [r.name, item(channelBadge(), r.name, 'الغرفة العامة', false, choose(() => openRoom(r.id)))]),
    ...[...S.people.values()].filter(p => p.id !== S.me).map(p => [p.display_name, item(avatar(p), p.display_name, 'محادثة خاصة', false, choose(() => startChat(p.id)))])
  ].filter(([name]) => name.toLowerCase().includes(q)).slice(0, 20).map(x => x[1]);
}
const drawPalette = () => $('palette-list').replaceChildren(...paletteItems());
function openPalette() { if ($('app').hidden || document.querySelector('dialog[open]')) return; $('palette-input').value = ''; drawPalette(); $('palette-dlg').showModal(); }
$('quick').onclick = openPalette;
$('palette-input').oninput = drawPalette;
$('palette-input').onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); $('palette-list').firstElementChild?.click(); } };
$('palette-dlg').onclick = e => { if (e.target === $('palette-dlg')) $('palette-dlg').close(); };
addEventListener('keydown', e => { if ((e.ctrlKey || e.metaKey) && e.code === 'KeyK') { e.preventDefault(); openPalette(); } });
document.addEventListener('visibilitychange', () => { if (!document.hidden && S.room) { markSeen(S.room.id); renderSide(); } });

// تسجيل ملف التشغيل ليصبح الموقع قابلًا للتثبيت كتطبيق
if ('serviceWorker' in navigator && (location.protocol === 'https:' || location.hostname === 'localhost')) addEventListener('load', () => navigator.serviceWorker.register('/sw.js').catch(() => {}));
