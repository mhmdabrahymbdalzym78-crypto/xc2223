'use strict';
const api = window.nexusBackend;
const $ = id => document.getElementById(id);
const EMOJIS = ['❤️', '🔥', '😂', '👏', '👍', '👑'];

/* كل نص من المستخدمين يُعرض عبر textContent فقط، فلا يتحول إلى HTML (حماية من XSS) */
function el(tag, props = {}, ...kids) {
  const node = Object.assign(document.createElement(tag), props);
  node.append(...kids.filter(Boolean));
  return node;
}

const ICONS = {
  phone: 'M22 16.9v3a2 2 0 0 1-2.2 2 19.8 19.8 0 0 1-8.6-3.1 19.5 19.5 0 0 1-6-6A19.8 19.8 0 0 1 2.100 4.200 2 2 0 0 1 4.100 2h3a2 2 0 0 1 2 1.700c.1 1 .4 1.900.7 2.800a2 2 0 0 1-.5 2.100L8.1 9.9a16 16 0 0 0 6 6l1.300-1.300a2 2 0 0 1 2.100-.5c.9.3 1.800.6 2.800.7a2 2 0 0 1 1.700 2z',
  video: 'M3 6h12v12H3z M15 10l6-4v12l-6-4',
  userplus: 'M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8z M2 21a7 7 0 0 1 14 0 M19 8v6 M16 11h6',
  flip: 'M20 11a8 8 0 0 0-14-5L4 8 M4 3v5h5 M4 13a8 8 0 0 0 14 5l2-2 M20 21v-5h-5',
  mail: 'M3 6h18v12H3z M3 7l9 7 9-7', lock: 'M6 11h12v10H6z M8 11V7a4 4 0 0 1 8 0v4', bolt: 'M13 2 4 14h7l-1 8 9-12h-7z',
  moon: 'M20 14.5A8.5 8.5 0 1 1 9.500 4a7 7 0 0 0 10.500 10.500z', menu: 'M4 6h16 M4 12h16 M4 18h16', x: 'M6 6l12 12 M18 6 6 18',
  smile: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M8 14s1.500 2 4 2 4-2 4-2 M9 9h.01 M15 9h.01',
  image: 'M4 4h16v16H4z M4 16l5-5 4 4 3-3 4 4 M15 8.500h.01', send: 'M22 2 11 13 M22 2l-7 20-4-9-9-4z',
  sound: 'M11 5 6 9H3v6h3l5 4z M16 9a5 5 0 0 1 0 6 M19 6a9 9 0 0 1 0 12', mute: 'M11 5 6 9H3v6h3l5 4z M16 9l6 6 M22 9l-6 6',
  crown: 'M3 7l4.500 4L12 4l4.500 7L21 7l-2 12H5z', hash: 'M5 9h15 M4 15h15 M10 3 8 21 M16 3l-2 18',
  search: 'M11 19a8 8 0 1 0 0-16 8 8 0 0 0 0 16z M21 21l-4-4', info: 'M12 21a9 9 0 1 0 0-18 9 9 0 0 0 0 18z M12 11v5 M12 8h.01', down: 'M6 9l6 6 6-6',
  palette: 'M12 3a9 9 0 1 0 0 18c2 0 2-1.5 1.5-2.5s0-2.5 2-2.500H18a3 3 0 0 0 3-3c0-6-4-10-9-10z M7.500 11h.01 M10 7.500h.01 M15 7.500h.01',
  camera: 'M3 7h4l2-3h6l2 3h4v13H3z M12 17a4 4 0 1 0 0-8 4 4 0 0 0 0 8z',
  mic: 'M12 3a3 3 0 0 1 3 3v6a3 3 0 0 1-6 0V6a3 3 0 0 1 3-3z M5 11a7 7 0 0 0 14 0 M12 18v3', play: 'M8 5l11 7-11 7z', pause: 'M8 5v14 M16 5v14',
  pin: 'M12 17v5 M7 3h10l-1 7 3 4H5l3-4z', logout: 'M10 4H4v16h6 M15 8l4 4-4 4 M19 12H9',
  clip: 'M21.44 11.05 12.25 20.24a5.5 5.5 0 0 1-7.78-7.78l8.49-8.49a3.5 3.5 0 0 1 4.95 4.95l-8.49 8.49a1.5 1.5 0 0 1-2.12-2.12l7.07-7.07',
  download: 'M12 3v12 M7.5 10.500 12 15l4.500-4.500 M5 21h14',
  file: 'M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z M14 2v6h6',
  bell: 'M18 8a6 6 0 1 0-12 0c0 7-3 9-3 9h18s-3-2-3-9 M13.730 21a2 2 0 0 1-3.460 0',
  'bell-off': 'M18 8a6 6 0 0 0-9.39-4.93 M6.26 6.26A6 6 0 0 0 6 8c0 7-3 9-3 9h14 M18 8c0 5.500 1.85 7.770 2.630 8.560 M1 1l22 22 M13.730 21a2 2 0 0 1-3.460 0'
};
function icon(name) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg'), path = document.createElementNS(NS, 'path');
  svg.setAttribute('viewBox', '0 0 24 24'); svg.setAttribute('aria-hidden', 'true');
  path.setAttribute('d', ICONS[name]); svg.append(path);
  return svg;
}
document.querySelectorAll('[data-icon]').forEach(n => n.prepend(icon(n.dataset.icon)));

let toastTimer;
function toast(text) {
  const t = $('toast');
  // النافذة المنبثقة تغطي الصفحة، فننقل التنبيه داخلها
  (document.querySelector('dialog[open]') || document.body).append(t);
  t.textContent = text; t.classList.add('show');
  clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove('show'), 2800);
}
function explain(e) {
  const s = String(e?.message || e);
  if (/Invalid login/i.test(s)) return 'البريد أو كلمة المرور غير صحيحة';
  if (/not confirmed/i.test(s)) return 'فعّل بريدك الإلكتروني أولًا';
  if (/rate_limit|rate limit|too many/i.test(s)) return 'على مهلك 🙂 حاول بعد لحظات';
  if (/expired|invalid.*(otp|token)/i.test(s)) return 'الرمز غير صحيح أو انتهت صلاحيته';
  if (/password/i.test(s)) return 'كلمة المرور لا تحقق الشروط';
  return 'تعذّر تنفيذ العملية، حاول مرة أخرى';
}
const guard = fn => async (...a) => { try { await fn(...a); } catch (e) { console.error(e); toast(explain(e)); } };

/* ===== المصادقة ===== */
let mode = 'login', pendingEmail = '';
const MODES = {
  login:   { title: 'أهلًا بعودتك', sub: 'سجّل دخولك للمتابعة', btn: 'دخول', show: ['email', 'pass'] },
  signup:  { title: 'أنشئ حسابك', sub: 'دقيقة واحدة وتبدأ المحادثة', btn: 'إنشاء الحساب', show: ['name', 'email', 'pass'] },
  verify:  { title: 'تأكيد البريد', sub: 'أدخل الرمز الذي أرسلناه إليك', btn: 'تأكيد', show: ['code'] },
  forgot:  { title: 'استعادة الحساب', sub: 'سنرسل رمزًا إلى بريدك', btn: 'إرسال الرمز', show: ['email'] },
  reset:   { title: 'كلمة مرور جديدة', sub: 'أدخل الرمز وكلمة المرور الجديدة', btn: 'حفظ ودخول', show: ['code', 'pass'] }
};
function setMode(m) {
  mode = m;
  const c = MODES[m];
  $('auth-title').textContent = c.title; $('auth-sub').textContent = c.sub; $('auth-btn').textContent = c.btn;
  for (const f of ['name', 'email', 'pass', 'code']) $('f-' + f).hidden = !c.show.includes(f);
  $('tabs').hidden = !['login', 'signup'].includes(m);
  document.querySelectorAll('#tabs button').forEach(b => b.classList.toggle('on', b.dataset.mode === m));
  $('meter').hidden = !['signup', 'reset'].includes(m);
  $('forgot').hidden = m !== 'login'; $('resend').hidden = m !== 'verify';
  $('back').hidden = ['login', 'signup'].includes(m);
  $('in-pass').autocomplete = m === 'login' ? 'current-password' : 'new-password';
  $('in-pass').value = ''; $('in-code').value = ''; say('');
}
function say(text, good) { $('auth-msg').textContent = text; $('auth-msg').classList.toggle('ok', !!good); }
const strong = p => p.length >= 10 && /\p{L}/u.test(p) && /\d/.test(p);
$('in-pass').oninput = e => {
  const p = e.target.value;
  const score = [p.length >= 10, /\p{L}/u.test(p), /\d/.test(p), /[^\p{L}\d]/u.test(p) || p.length >= 14].filter(Boolean).length;
  [...$('meter').children].forEach((b, i) => b.classList.toggle('on', i < score));
};
document.querySelectorAll('#tabs button').forEach(b => b.onclick = () => setMode(b.dataset.mode));
$('forgot').onclick = () => setMode('forgot');
$('back').onclick = () => setMode('login');
$('resend').onclick = async () => { try { await api.resend(pendingEmail); say('أرسلنا رمزًا جديدًا', true); } catch (e) { say(explain(e)); } };

$('auth-form').onsubmit = async e => {
  e.preventDefault();
  const email = $('in-email').value.trim().toLowerCase(), pass = $('in-pass').value,
        name = $('in-name').value.trim(), code = $('in-code').value.trim();
  if (!api.demo) {
    if (MODES[mode].show.includes('email') && !/^\S+@\S+\.\S+$/.test(email)) return say('اكتب بريدًا صحيحًا');
    if (mode === 'signup' && name.length < 2) return say('اكتب اسمك');
    if (['signup', 'reset'].includes(mode) && !strong(pass)) return say('كلمة المرور: 10 خانات على الأقل وفيها حروف وأرقام');
    if (['verify', 'reset'].includes(mode) && !/^\d{6,10}$/.test(code)) return say('أدخل الرمز كاملًا');
  }
  $('auth-btn').disabled = true;
  try {
    if (mode === 'signup' && !api.demo) {
      await api.signUp(email, pass, name); pendingEmail = email; setMode('verify');
    } else if (mode === 'verify') {
      await api.verify(pendingEmail, code, 'signup'); await enter();
    } else if (mode === 'forgot') {
      await api.requestReset(email); pendingEmail = email; setMode('reset');
      say('لو البريد مسجّل عندنا فسيصلك رمز', true);
    } else if (mode === 'reset') {
      await api.verify(pendingEmail, code, 'recovery'); await api.setPassword(pass); await enter();
    } else {
      await api.signIn(email, pass); await enter();
    }
  } catch (err) {
    if (/not confirmed/i.test(err.message)) { pendingEmail = email; setMode('verify'); }
    say(explain(err));
  } finally { $('auth-btn').disabled = false; }
};

/* ===== التطبيق ===== */
const S = { me: null, admin: false, people: new Map(), rooms: [], room: null, msgs: [], messageFingerprint: '', online: new Set(), reply: null, query: '', open: null, sound: true, notif: false, recent: [], filter: 'all', seen: {}, announcement: null };
const seenKey = () => 'nexus_seen_' + S.me;
const notifKey = () => 'nexus_notif_' + S.me;
function markSeen(id) {
  S.seen[id] = Date.now();
  try { localStorage.setItem(seenKey(), JSON.stringify(S.seen)); } catch {}
}
const unread = id => S.recent.filter(m => m.room_id === id && m.sender_id !== S.me && Date.parse(m.created_at) > (S.seen[id] || 0)).length;
async function refreshWarnings() {
  const warnings = await api.myWarnings();
  if (!warnings.length) { $('owner-warning-bar').hidden = true; return; }
  const warning = warnings[0];
  $('owner-warning-bar').hidden = false;
  $('owner-warning-bar').textContent = `⚠ تحذير من المالك: ${warning.reason}`;
  $('owner-warning-bar').onclick = guard(async () => {
    await api.acknowledgeWarning(warning.id);
    await refreshWarnings();
  });
}
async function refreshMute() {
  const mute = await api.myMute();
  const bar = $('mute-bar');
  if (!mute) { bar.hidden = true; return; }
  bar.hidden = false;
  const until = new Date(mute.muted_until).toLocaleString('ar-EG', { hour: '2-digit', minute: '2-digit', day: 'numeric', month: 'short' });
  bar.textContent = `⛔ تم كتمك — السبب: ${mute.reason} — حتى: ${until}` + (mute.has_open_appeal ? ' (اعتراضك قيد المراجعة)' : ' — اضغط هنا للاعتراض');
  bar.onclick = mute.has_open_appeal ? null : guard(async () => {
    const msg = prompt('اكتب سبب اعتراضك على العقوبة (اختياري):', '') ?? '';
    await api.submitMuteAppeal(msg.trim());
    toast('تم إرسال اعتراضك للمراجعة');
    await refreshMute();
  });
}

async function enter() {
  S.me = await api.session() || (api.demo ? 'me' : null);
  if (!S.me) return;
  if (!await api.isActive()) { await api.signOut(); say('هذا الحساب غير متاح'); return; }
  S.admin = await api.isAdmin();
  S.announcement = await api.announcement();
  await loadDirectory();
  try { S.seen = JSON.parse(localStorage.getItem(seenKey())) || {}; } catch { S.seen = {}; }
  S.notif = localStorage.getItem(notifKey()) === '1' && typeof Notification !== 'undefined' && Notification.permission === 'granted'
    && !!(await currentPushSub().catch(() => null));
  renderNotifButton();
  S.recent = await api.recent(); api.cleanup();
  $('auth').hidden = true; $('app').hidden = false; $('admin-btn').hidden = !S.admin;
  await openRoom(S.rooms[0].id);
  await api.listen(scheduleRefresh, ids => { S.online = new Set(ids); renderSide(); renderHeader(); renderInfo(); });
  await api.heartbeat();
  S.online = new Set(await api.onlineUsers());
  renderSide(); renderHeader(); renderInfo();
  initCalls();
  await refreshWarnings();
  await refreshMute();
  window.addEventListener('beforeunload', () => { api.leavePresence(); });
  // يكتشف الحظر والأعضاء الجدد دوريًا (المنع الفعلي يحدث في السيرفر فورًا)
  setInterval(guard(async () => {
    if (!await api.isActive()) { await api.signOut(); location.reload(); return; }
    await api.heartbeat();
    S.online = new Set(await api.onlineUsers());
    await refreshWarnings();
    await refreshMute();
    renderSide(); renderHeader(); renderInfo();
    const announcement = await api.announcement();
    if (announcement !== S.announcement) { S.announcement = announcement; renderAnnouncement(); }
    await loadDirectory(); renderSide();
  }), 30000);
  setInterval(() => api.cleanup(), 300000);
}
async function loadDirectory() {
  const [people, rooms] = await Promise.all([api.profiles(), api.rooms()]);
  S.people = new Map(people.map(p => [p.id, p])); S.rooms = rooms;
}
let refreshTimer;
function scheduleRefresh() {
  clearTimeout(refreshTimer);
  refreshTimer = setTimeout(guard(async () => {
    const before = new Set(S.msgs.map(m => m.id));
    // الإعلان يُفحص مع كل تحديث (كل 5 ثوانٍ) حتى يظهر ويختفي بسرعة
    api.announcement().then(t => { if (t !== S.announcement) { S.announcement = t; renderAnnouncement(); } }).catch(e => console.warn('announcement', e));
    await loadMessages();
    if (S.msgs.some(m => !before.has(m.id) && m.sender_id !== S.me)) beep();
    // محادثة خاصة جديدة بدأها طرف آخر
    [S.rooms, S.recent] = await Promise.all([api.rooms(), api.recent()]);
    if (!document.hidden) markSeen(S.room.id);
    renderSide();
  }), 150);
}
async function loadMessages() {
  const id = S.room.id, data = await api.messages(id);
  if (S.room.id !== id) return;
  if (data.some(m => !S.people.has(m.sender_id))) await loadDirectory();
  const box = $('messages'), stick = box.scrollHeight - box.scrollTop - box.clientHeight < 120;
  if (VOICE.id && !data.some(m => m.id === VOICE.id)) stopVoice();
  const fingerprint = data.map(m => [
    m.id, m.sender_id, m.body, m.image_path, m.audio_path, m.audio_ms,
    m.reply_to, m.pinned, m.created_at,
    (m.reactions || []).map(r => [r.user_id, r.emoji]).sort().map(x => x.join(':')).join(',')
  ]).map(x => x.join('|')).join(';');
  const changed = fingerprint !== S.messageFingerprint;
  S.messageFingerprint = fingerprint;
  S.msgs = data;
  if (changed) { renderMessages(); renderInfo(); }
  if (stick) box.scrollTop = box.scrollHeight;
}
function renderAnnouncement() {
  const bar = $('owner-announcement-bar');
  bar.hidden = !S.announcement || S.room?.kind !== 'channel';
  bar.textContent = S.announcement ? `📢 ${S.announcement}` : '';
}
async function openRoom(id) {
  stopRec(false); stopVoice();
  S.room = S.rooms.find(r => r.id === id);
  renderAnnouncement();
  S.msgs = []; S.reply = null; S.open = null; S.query = ''; $('search').value = ''; $('typing').textContent = '';
  closeSide(); markSeen(id); renderSide(); renderHeader(); renderReply(); renderMessages();
  api.joinRoom(id, who => {
    const p = S.people.get(who); if (!p || who === S.me) return;
    $('typing').textContent = p.display_name + ' يكتب الآن…';
    clearTimeout(openRoom.t); openRoom.t = setTimeout(() => $('typing').textContent = '', 2500);
  });
  await loadMessages(); $('messages').scrollTop = $('messages').scrollHeight;
}

const otherOf = r => S.people.get(r.dm_a === S.me ? r.dm_b : r.dm_a);
function avatar(p, showOnline = true) {
  const name = p?.display_name || '؟';
  const hue = [...(p?.id || '')].reduce((a, c) => a + c.charCodeAt(0), 0) % 4;
  const node = el('span', { className: `av c${hue}` + (showOnline && S.online.has(p?.id) ? ' online' : '') });
  node.append(p?.avatar_path ? el('img', { src: api.avatarUrl(p.avatar_path), alt: '' }) : document.createTextNode([...name][0]));
  return node;
}
function item(av, title, sub, on, click) {
  return el('button', { type: 'button', className: 'item' + (on ? ' on' : ''), onclick: guard(click) },
    av, el('span', {}, el('b', { textContent: title }), el('small', { textContent: sub })));
}
function channelBadge() { const b = el('span', { className: 'av c1' }); b.append(icon('hash')); return b; }

const clock = d => new Date(d).toLocaleTimeString('ar-EG', { hour: 'numeric', minute: '2-digit' });
const lastOf = id => S.recent.find(m => m.room_id === id);
const roomTitle = r => r.kind === 'dm' ? otherOf(r)?.display_name || '' : r.name;
function roomItem(r) {
  const p = r.kind === 'dm' ? otherOf(r) : null, last = lastOf(r.id), n = unread(r.id);
  const who = last && r.kind === 'channel' ? (last.sender_id === S.me ? 'أنت' : S.people.get(last.sender_id)?.display_name.split(' ')[0] || 'عضو') + ': ' : '';
  const node = item(p ? avatar(p) : channelBadge(), roomTitle(r), last ? who + preview(last) : r.description || 'ابدأ المحادثة', r.id === S.room?.id, () => openRoom(r.id));
  node.append(el('span', { className: 'side-meta' },
    el('time', { textContent: last ? clock(last.created_at) : '' }),
    n > 0 && el('em', { textContent: n > 99 ? '99+' : n })));
  return node;
}
function personItem(p) {
  return item(avatar(p), p.display_name, S.online.has(p.id) ? 'متصل الآن' : 'اضغط لبدء محادثة خاصة', false, () => startChat(p.id));
}
async function startChat(other) {
  const id = await api.startDm(other); S.rooms = await api.rooms(); await openRoom(id);
}
function renderSide() {
  const q = $('member-search').value.trim().toLowerCase(), match = t => t.toLowerCase().includes(q);
  let nodes;
  if (S.filter === 'people') {
    nodes = [...S.people.values()].filter(p => p.id !== S.me && match(p.display_name))
      .sort((a, b) => S.online.has(b.id) - S.online.has(a.id)).map(personItem);
  } else {
    const time = r => Date.parse(lastOf(r.id)?.created_at || 0);
    nodes = S.rooms.filter(r => (r.kind === 'channel' || otherOf(r)) && (S.filter === 'all' || r.kind === S.filter) && match(roomTitle(r)))
      .sort((a, b) => (b.kind === 'channel') - (a.kind === 'channel') || time(b) - time(a))
      .map(r => { const n = roomItem(r); if (r.kind === 'channel') n.classList.add('featured'); return n; });
  }
  // في تبويب «الكل» نعرض أسفل المحادثات الأعضاء الذين لم تبدأ معهم محادثة
  if (S.filter === 'all') {
    const started = new Set(S.rooms.filter(r => r.kind === 'dm').map(r => otherOf(r)?.id));
    const others = [...S.people.values()].filter(p => p.id !== S.me && !started.has(p.id) && match(p.display_name))
      .sort((a, b) => S.online.has(b.id) - S.online.has(a.id));
    if (others.length) nodes.push(el('h3', { textContent: 'ابدأ محادثة خاصة' }), ...others.map(personItem));
  }
  if (!nodes.length) nodes = [el('div', { className: 'empty small', textContent: S.filter === 'dm' ? 'ابدأ محادثة من تبويب «الأعضاء»' : 'لا توجد نتائج' })];
  $('chat-list').replaceChildren(...nodes);
  $('online-count').textContent = S.online.size + ' متصل';
  const me = S.people.get(S.me);
  $('me').replaceChildren(item(avatar(me), me?.display_name || '', S.admin ? 'مالك المنصة 👑' : 'تعديل ملفي', false, openProfile));
  const total = S.rooms.reduce((a, r) => a + (r.id === S.room?.id ? 0 : unread(r.id)), 0);
  document.title = (total ? `(${total}) ` : '') + 'NEXUS | تواصل بمستوى آخر';
}
function renderInfo() {
  const r = S.room; if (!r) return;
  const p = r.kind === 'dm' ? otherOf(r) : null;
  const photos = S.msgs.filter(m => m.image_path).reverse().slice(0, 12);
  const grid = el('div', { className: 'gallery' }, ...photos.map(m => {
    const img = el('img', { alt: 'صورة من المحادثة' });
    api.imageUrl(m.image_path).then(u => img.src = u).catch(() => {});
    img.onclick = () => { $('image-full').src = img.src; $('image-dlg').showModal(); };
    return img;
  }));
  const online = [...S.people.values()].filter(x => S.online.has(x.id));
  $('info-body').replaceChildren(
    el('div', { className: 'info-hero' }, p ? avatar(p) : channelBadge(), el('h3', { textContent: roomTitle(r) }),
      el('p', { textContent: p ? 'محادثة خاصة' : r.description || '' })),
    el('h4', { textContent: 'الصور المشتركة' }),
    photos.length ? grid : el('p', { className: 'muted', textContent: 'لا توجد صور بعد' }),
    ...(p ? [] : [el('h4', { textContent: `المتصلون الآن (${online.length})` }),
      ...online.map(x => el('div', { className: 'user' }, avatar(x), el('b', { textContent: x.display_name })))]));
}
function renderHeader() {
  const r = S.room; if (!r) return;
  const p = r.kind === 'dm' ? otherOf(r) : null;
  $('room-avatar').replaceChildren(p ? avatar(p) : channelBadge());
  $('room-title').textContent = p ? p.display_name : r.name;
  $('call-btn').hidden = $('video-btn').hidden = !p;
  $('room-sub').textContent = p ? (S.online.has(p.id) ? 'متصل الآن' : 'محادثة خاصة') : r.description || '';
}
const preview = m => m.body || (m.audio_path ? '🎤 رسالة صوتية' : m.video_path ? '🎞️ فيديو' : m.file_path ? `📎 ${m.file_name || 'ملف'}` : '📷 صورة');
function jump(id) {
  const n = document.querySelector(`[data-id="${CSS.escape(id)}"]`);
  if (!n) return;
  n.scrollIntoView({ block: 'center', behavior: 'smooth' }); n.classList.add('flash');
  setTimeout(() => n.classList.remove('flash'), 1500);
}
function renderMessages() {
  const pin = S.msgs.find(m => m.pinned);
  $('pinned').hidden = !pin;
  if (pin) { $('pinned').replaceChildren(icon('pin'), el('span', { textContent: preview(pin) })); $('pinned').onclick = () => jump(pin.id); }
  const shown = S.msgs.filter(m => !S.query || m.body.toLowerCase().includes(S.query));
  let day = '';
  const nodes = [];
  let prev = null;
  for (const m of shown) {
    const d = new Date(m.created_at).toLocaleDateString('ar-EG', { weekday: 'long', day: 'numeric', month: 'long' });
    if (d !== day) { nodes.push(el('div', { className: 'day', textContent: day = d })); prev = null; }
    const row = bubble(m);
    // رسائل نفس الشخص المتتالية تُجمع معًا
    if (prev && prev.sender_id === m.sender_id && Date.parse(m.created_at) - Date.parse(prev.created_at) < 300000) row.classList.add('grouped');
    if (/^(\p{Extended_Pictographic}\uFE0F?){1,3}$/u.test(m.body)) row.classList.add('jumbo');
    nodes.push(row); prev = m;
  }
  if (!nodes.length) nodes.push(el('div', { className: 'empty', textContent: S.query ? 'لا توجد نتائج' : 'ابدأ المحادثة بأول رسالة ✨' }));
  $('messages').replaceChildren(...nodes);
}
/* الروابط تصبح قابلة للضغط. نبني العناصر بـ DOM فقط (لا innerHTML) ونقبل http/https فقط */
const URL_RE = /\b(?:https?:\/\/|www\.)[^\s<>"'؀-ۿ]+/giu;
function linkify(text) {
  const out = []; let last = 0;
  for (const m of text.matchAll(URL_RE)) {
    const url = m[0].replace(/[.,!?;:)\]}"'»]+$/u, '');   // علامات الترقيم في آخر الرابط ليست منه
    const href = /^www\./i.test(url) ? 'https://' + url : url;
    let ok = false;
    try { ok = /^https?:$/.test(new URL(href).protocol) && url.length > 4; } catch {}
    if (!ok) continue;
    out.push(text.slice(last, m.index),
      el('a', { href, textContent: url, target: '_blank', rel: 'noopener noreferrer nofollow', className: 'msg-link' }));
    last = m.index + url.length;
  }
  out.push(text.slice(last));
  return out;
}
function bubble(m) {
  const mine = m.sender_id === S.me, p = S.people.get(m.sender_id);
  const box = el('div', { className: 'bubble' });
  if (!mine && S.room.kind === 'channel') box.append(el('div', { className: 'who', textContent: p?.display_name || 'عضو' }));
  const parent = m.reply_to && S.msgs.find(x => x.id === m.reply_to);
  if (parent) box.append(el('button', { className: 'quote', textContent: preview(parent), onclick: () => jump(parent.id) }));
  if (m.image_path) {
    const img = el('img', { className: 'photo', alt: 'صورة مرسلة' });
    api.imageUrl(m.image_path).then(u => img.src = u).catch(() => img.alt = 'تعذّر تحميل الصورة');
    img.onclick = () => { $('image-full').src = img.src; $('image-dlg').showModal(); };
    box.append(img);
  }
  if (m.video_path) box.append(videoUi(m));
  if (m.audio_path) box.append(voiceUi(m));
  if (m.file_path) box.append(fileUi(m));
  if (m.body) box.append(el('div', { className: 'body' }, ...linkify(m.body)));
  const meta = el('div', { className: 'meta' }, el('time', { textContent: new Date(m.created_at).toLocaleTimeString('ar-EG', { hour: '2-digit', minute: '2-digit' }) }));
  const reacted = e => m.reactions.some(r => r.emoji === e && r.user_id === S.me);
  const toggle = e => guard(async () => { await api.react(m.id, e, !reacted(e)); await loadMessages(); });
  for (const e of EMOJIS) {
    const count = m.reactions.filter(r => r.emoji === e).length;
    if (count) meta.append(el('button', { className: 'chip' + (reacted(e) ? ' on' : ''), textContent: `${e} ${count}`, onclick: toggle(e) }));
  }
  if (!mine) meta.append(el('button', { className: 'report-button', textContent: '🚩 بلاغ', title: 'إبلاغ المالك عن هذه الرسالة',
    onclick: guard(async () => {
      const notice = S.room.kind === 'dm'
        ? 'سيُحفظ البلاغ ويُراجع المالك الرسالة وسياقًا محدودًا فقط.'
        : 'سيُحفظ البلاغ ليراجعه المالك.';
      const reason = prompt(`${notice}\n\nاكتب سبب البلاغ:`);
      if (reason?.trim()) {
        await api.reportMessage(m.id, reason.trim());
        toast('تم إرسال البلاغ للمالك');
        S.open = null;
        renderMessages();
      }
    }) }));
  meta.append(el('button', { textContent: '⋯', title: 'خيارات', onclick: () => { S.open = S.open === m.id ? null : m.id; renderMessages(); } }));
  box.append(meta);
  if (S.open === m.id) {
    const act = (text, fn) => el('button', { textContent: text, onclick: guard(fn) });
    const adminHere = S.admin && S.room.kind === 'channel';
    box.append(el('div', { className: 'tools' },
      ...EMOJIS.map(e => el('button', { textContent: e, onclick: toggle(e) })),
      act('رد', () => { S.reply = m; S.open = null; renderReply(); renderMessages(); $('text').focus(); }),
      m.body && act('نسخ', async () => { await navigator.clipboard.writeText(m.body); toast('تم النسخ'); }),
      !mine && act('🚩 إبلاغ', async () => {
        const notice = S.room.kind === 'dm'
          ? 'سيتمكن المالك من مراجعة هذه الرسالة وسياق قريب منها في المحادثة الخاصة.'
          : 'سيتمكن المالك من مراجعة هذه الرسالة وسياق قريب منها.';
        const reason = prompt(`${notice}\n\nاكتب سبب البلاغ:`);
        if (reason?.trim()) { await api.reportMessage(m.id, reason.trim()); toast('تم إرسال البلاغ للمالك'); S.open = null; renderMessages(); }
      }),
      adminHere && act(m.pinned ? 'إلغاء التثبيت' : 'تثبيت', async () => { await api.pin(m.id, !m.pinned); await loadMessages(); }),
      (mine || adminHere) && act('حذف الرسالة', async () => {
        if (!confirm('حذف الرسالة نهائيًا؟')) return;
        if (adminHere && !mine) await api.deleteMessage(m.id);
        else await api.remove(m);
        api.cleanup(); await refreshAll();
      }),
      adminHere && !mine && act('⚠ تحذير المرسل', async () => {
        const reason = prompt('سبب التحذير الذي سيُسجل للمالك:');
        if (reason?.trim()) { await api.warn(m.sender_id, reason.trim()); toast('تم تسجيل التحذير'); S.open = null; renderMessages(); }
      }),
      adminHere && !mine && act('🔇 كتم مؤقت', async () => {
        const minutes = Number(prompt('مدة الكتم بالدقائق (مثال: 60):', '60'));
        if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 43200) return toast('مدة غير صالحة');
        const reason = prompt('سبب الكتم:', '') || '';
        await api.mute(m.sender_id, Math.round(minutes), reason.trim()); toast('تم كتم العضو مؤقتًا');
        S.open = null; renderMessages();
      }),
      adminHere && !mine && act('⛔ حظر المرسل', async () => {
        if (confirm(`حظر "${p?.display_name}"؟`)) { await api.setBan(m.sender_id, true); toast('تم الحظر، وفك الحظر من لوحة المالك'); S.open = null; renderMessages(); }
      }),
      adminHere && !mine && act('🗑 حذف حسابه', () => removeAccount(p))));
  }
  const row = el('div', { className: 'm' + (mine ? ' mine' : '') }, !mine && avatar(p, false), box);
  row.dataset.id = m.id;
  return row;
}
function renderReply() {
  $('reply').hidden = !S.reply;
  if (S.reply) $('reply-text').textContent = 'رد على: ' + preview(S.reply);
}

async function refreshAll() {
  await loadDirectory(); S.recent = await api.recent(); await loadMessages(); renderSide();
}
async function removeAccount(p) {
  if (!p || !confirm(`حذف حساب "${p.display_name}" ورسائله نهائيًا ومنع بريده من التسجيل؟`)) return;
  await api.deleteUser(p.id); api.cleanup();
  if (!(await api.rooms()).some(r => r.id === S.room.id)) { await loadDirectory(); await openRoom(S.rooms[0].id); }
  await refreshAll();
}

/* ===== الإرسال والصور ===== */
// إعادة رسم الصورة تصغّرها وتحذف بياناتها المخفية مثل الموقع الجغرافي
async function toWebp(file, max, limit) {
  if (!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size > 15e6) { toast('اختر صورة JPG أو PNG أقل من 15 ميجا'); return null; }
  const bmp = await createImageBitmap(file);
  // نصغّر تدريجيًا حتى تنزل الصورة تحت الحجم المسموح
  for (const [scale, quality] of [[1, .82], [1, .7], [.8, .7], [.65, .65], [.5, .6], [.35, .55]]) {
    const k = Math.min(1, max / Math.max(bmp.width, bmp.height)) * scale;
    const c = el('canvas', { width: Math.max(1, Math.round(bmp.width * k)), height: Math.max(1, Math.round(bmp.height * k)) });
    c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
    const blob = await new Promise(r => c.toBlob(r, 'image/webp', quality));
    if (blob?.type !== 'image/webp') { toast('متصفحك لا يدعم تجهيز الصورة، جرّب Chrome'); return null; }
    if (blob.size <= limit) return blob;
  }
  toast('الصورة كبيرة جدًا'); return null;
}
let sending = false;
$('composer').onsubmit = e => {
  e.preventDefault();
  guard(async () => {
    const body = $('text').value.trim();
    if (!body || sending) return;
    sending = true;
    try {
      await api.send(S.room.id, body, S.reply?.id || null);
      $('text').value = ''; grow(); S.reply = null; renderReply(); $('emojis').hidden = true;
      await loadMessages(); $('messages').scrollTop = $('messages').scrollHeight; beep();
      S.recent = await api.recent(); markSeen(S.room.id); renderSide(); api.cleanup();
    } finally { sending = false; }
  })();
};
function grow() { const t = $('text'); t.style.height = 'auto'; t.style.height = t.scrollHeight + 'px'; }
let lastTyping = 0;
$('text').oninput = () => { grow(); if (Date.now() - lastTyping > 1800 && S.room.kind === 'channel') { lastTyping = Date.now(); api.typing(); } };
$('text').onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && matchMedia('(pointer:fine)').matches) { e.preventDefault(); $('composer').requestSubmit(); } };
$('attach').onclick = () => $('file').click();
$('camera').onclick = () => $('shot').click();
$('file').onchange = $('shot').onchange = guard(async e => {
  const file = e.target.files[0], room = S.room.id; e.target.value = '';
  if (!file) return;
  const blob = await toWebp(file, 1280, 380000); if (!blob) return;
  toast('جارٍ رفع الصورة…');
  await api.sendImage(room, blob, '', S.reply?.id || null);
  S.reply = null; renderReply(); await loadMessages(); $('messages').scrollTop = $('messages').scrollHeight;
  S.recent = await api.recent(); renderSide(); api.cleanup();
});
const MAX_ATTACH = 80 * 1024 * 1024; // 80 ميجابايت: الحد الأقصى للفيديو وأي ملف آخر
$('clip').onclick = () => $('anyfile').click();
$('anyfile').onchange = guard(async e => {
  const file = e.target.files[0], room = S.room.id; e.target.value = '';
  if (!file) return;
  if (file.size > MAX_ATTACH) return toast('الحجم أكبر من 80 ميجابايت، اختر ملفًا أصغر');
  const isVideo = /^video\//.test(file.type) || /\.(mp4|webm|mov|m4v)$/i.test(file.name);
  toast(isVideo ? 'جارٍ رفع الفيديو…' : 'جارٍ رفع الملف…');
  if (isVideo) await api.sendVideo(room, file, S.reply?.id || null);
  else await api.sendFile(room, file, S.reply?.id || null);
  S.reply = null; renderReply(); await loadMessages(); $('messages').scrollTop = $('messages').scrollHeight;
  S.recent = await api.recent(); renderSide(); api.cleanup();
});
$('emojis').append(...[...EMOJIS, '🚀', '💎', '✨', '💯'].map(x => el('button', { type: 'button', textContent: x, onclick: () => { $('text').value += x; $('text').focus(); } })));
$('emoji-btn').onclick = () => $('emojis').hidden = !$('emojis').hidden;
$('reply-x').onclick = () => { S.reply = null; renderReply(); };

/* ===== أدوات ===== */
let audio;
function beep() {
  if (!S.sound) return;
  try {
    audio ||= new AudioContext();
    const o = audio.createOscillator(), g = audio.createGain(), t = audio.currentTime;
    o.connect(g); g.connect(audio.destination);
    o.frequency.setValueAtTime(620, t); o.frequency.exponentialRampToValueAtTime(920, t + .09);
    g.gain.setValueAtTime(.05, t); g.gain.exponentialRampToValueAtTime(.001, t + .13);
    o.start(t); o.stop(t + .14);
  } catch { /* الصوت اختياري */ }
}
$('sound').onclick = () => { S.sound = !S.sound; $('sound').replaceChildren(icon(S.sound ? 'sound' : 'mute')); };
/* ===== إشعارات Push حقيقية للرسائل الخاصة (تعمل حتى لو الموقع مقفول تمامًا) ===== */
// المفتاح العام فقط (ليس سرًا)، يقابل VAPID_PUBLIC_KEY في إعدادات Supabase Edge Functions
const VAPID_PUBLIC_KEY = 'BHRiPFqNhspKV2AgSWSZpIKemRjJgwtHBFR-_6-9uK8tf7iSveHSbxPgV55J9wjTnitQZBn4S00DrOjXBgzXfE4';
function urlBase64ToUint8Array(b64) {
  const pad = '='.repeat((4 - b64.length % 4) % 4);
  const raw = atob((b64 + pad).replace(/-/g, '+').replace(/_/g, '/'));
  return Uint8Array.from([...raw].map(c => c.charCodeAt(0)));
}
function renderNotifButton() {
  $('notif').replaceChildren(icon(S.notif ? 'bell' : 'bell-off'));
  $('notif').title = S.notif ? 'إشعارات الرسائل الخاصة: مفعّلة' : 'تفعيل إشعارات الرسائل الخاصة';
}
async function currentPushSub() {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) return null;
  const reg = await navigator.serviceWorker.ready;
  return reg.pushManager.getSubscription();
}
$('notif').onclick = guard(async () => {
  if (!('serviceWorker' in navigator) || !('PushManager' in window)) { toast('الإشعارات الحقيقية غير مدعومة في هذا المتصفح'); return; }
  if (!S.notif) {
    let perm = Notification.permission;
    if (perm === 'default') perm = await Notification.requestPermission();
    if (perm !== 'granted') { toast(perm === 'denied' ? 'الإشعارات محظورة من إعدادات المتصفح' : 'لم يتم منح الإذن'); return; }
    const reg = await navigator.serviceWorker.ready;
    let sub = await reg.pushManager.getSubscription();
    if (!sub) sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: urlBase64ToUint8Array(VAPID_PUBLIC_KEY) });
    const j = sub.toJSON();
    await api.savePushSubscription(j.endpoint, j.keys.p256dh, j.keys.auth);
    S.notif = true; toast('تم تفعيل الإشعارات الحقيقية');
  } else {
    const sub = await currentPushSub();
    if (sub) { await api.removePushSubscription(sub.endpoint); await sub.unsubscribe(); }
    S.notif = false; toast('تم إيقاف الإشعارات');
  }
  try { localStorage.setItem(notifKey(), S.notif ? '1' : '0'); } catch {}
  renderNotifButton();
});
navigator.serviceWorker?.addEventListener('message', e => {
  if (e.data?.type === 'open-room' && e.data.room_id) openRoom(e.data.room_id);
});
$('theme').onclick = () => { const d = document.documentElement.dataset; d.theme = d.theme === 'dark' ? 'light' : 'dark'; try { localStorage.setItem('nexus_theme', d.theme); } catch {} };
$('logout').onclick = guard(async () => {
  if (!confirm('هل تريد تسجيل الخروج؟')) return;
  await api.signOut();
  location.reload();
});
try { document.documentElement.dataset.theme = localStorage.getItem('nexus_theme') || 'dark'; } catch {}
$('search').oninput = e => { S.query = e.target.value.trim().toLowerCase(); renderMessages(); };
$('member-search').oninput = renderSide;
function closeSide() { $('side').classList.remove('open'); $('shade').classList.remove('open'); }
$('menu').onclick = () => { $('side').classList.add('open'); $('shade').classList.add('open'); };
$('shade').onclick = closeSide;
document.querySelectorAll('[data-close]').forEach(b => b.onclick = () => b.closest('dialog').close());

function openProfile() {
  const me = S.people.get(S.me);
  $('profile-name').value = me.display_name; $('profile-file').value = '';
  $('profile-preview').replaceChildren(avatar(me, false));
  $('profile-dlg').showModal();
}
$('profile-save').onclick = guard(async () => {
  const name = $('profile-name').value.trim(), file = $('profile-file').files[0];
  if (name.length < 2) return toast('الاسم قصير');
  let blob = null;
  if (file && !(blob = await toWebp(file, 320, 140000))) return;
  await api.saveProfile(name, blob, S.people.get(S.me).avatar_path);
  api.cleanup(); await loadDirectory(); renderSide(); renderMessages(); $('profile-dlg').close(); toast('تم الحفظ');
});

async function renderAdmin() {
  const [bans, use, state] = await Promise.all([api.bans(), api.stats(), api.moderationState()]);
  const banned = new Set(bans);
  const muted = new Map((state.mutes || []).map(m => [m.user_id, m]));
  $('owner-announcement').value = state.announcement || '';
  const meter = (label, value, max, text) => el('label', {}, `${label}: ${text}`, el('progress', { max, value: Math.min(value, max) }));
  $('meters').replaceChildren(
    meter('الرسائل النصية', use.texts, 100, `${use.texts} من 100`),
    meter('الصور', use.images, 40, `${use.images} من 40`),
    meter('الرسائل الصوتية', use.voices ?? 0, 40, `${use.voices ?? 0} من 40`),
    meter('مساحة التخزين', use.bytes, 1073741824, `${(use.bytes / 1048576).toFixed(1)} ميجا من 1 جيجا`));
  const stat = (n, label) => el('div', {}, el('b', { textContent: n }), document.createTextNode(label));
  $('stats').replaceChildren(stat(S.people.size, 'الأعضاء'), stat(S.online.size, 'متصل الآن'), stat(banned.size, 'محظور'));
  $('admin-users').replaceChildren(...[...S.people.values()].filter(p => p.id !== S.me).map(p => el('div', { className: 'user' },
    avatar(p), el('b', { textContent: p.display_name }),
    el('button', { className: 'btn', textContent: banned.has(p.id) ? 'فك الحظر' : 'حظر نهائي', onclick: guard(async () => { await api.setBan(p.id, !banned.has(p.id)); await renderAdmin(); }) }),
    el('button', { className: 'btn', textContent: muted.has(p.id) ? 'فك الكتم' : 'كتم مؤقت', onclick: guard(async () => {
      if (muted.has(p.id)) { await api.unmute(p.id); }
      else {
        const minutes = Number(prompt('مدة الكتم بالدقائق:', '60'));
        if (!Number.isFinite(minutes) || minutes <= 0 || minutes > 43200) return toast('مدة غير صالحة');
        const reason = prompt('سبب الكتم:', '') || '';
        await api.mute(p.id, Math.round(minutes), reason.trim());
      }
      await renderAdmin();
    }) }),
    el('button', { className: 'btn', textContent: 'تحذير', onclick: guard(async () => {
      const reason = prompt('سبب التحذير:');
      if (reason?.trim()) { await api.warn(p.id, reason.trim()); await renderAdmin(); toast('تم تسجيل التحذير'); }
    }) }),
    el('button', { className: 'btn danger', textContent: 'حذف الحساب', onclick: guard(async () => { await removeAccount(p); await renderAdmin(); }) }))));
  const log = (state.actions || []).slice(0, 30).map(a => {
    const p = a.target_id ? S.people.get(a.target_id)?.display_name : null;
    return el('div', { className: 'audit-line' },
      el('b', { textContent: ({
        mute:'كتم مؤقت', unmute:'فك الكتم', warn:'تحذير', delete_message:'حذف رسالة',
        delete_reported_message:'حذف رسالة مبلّغ عنها', pin_message:'تثبيت رسالة',
        clear_room:'تنظيف الغرفة', delete_user:'حذف حساب', resolve_report:'مراجعة بلاغ',
        announce:'إعلان', ban:'حظر', unban:'فك حظر'
      }[a.action] || a.action) }),
      document.createTextNode(p ? ` — ${p} — ` : ' — '),
      document.createTextNode(a.details || ''),
      el('small', { textContent: ` — ${new Date(a.created_at).toLocaleString('ar-EG')}` }));
  });
  $('moderation-log').replaceChildren(...(log.length ? log : [el('p', { className: 'muted', textContent: 'لا توجد إجراءات مسجلة بعد.' })]));
  const reports = (state.reports || []).map(r => el('article', { className: 'report-card' },
    el('div', { className: 'report-title' },
      el('b', { textContent: r.room_kind === 'dm' ? 'بلاغ من محادثة خاصة' : 'بلاغ من الغرفة العامة' }),
      el('small', { textContent: `المبلّغ: ${r.reporter || 'حساب محذوف'} — العضو: ${r.target || 'حساب محذوف'}` })),
    el('p', { textContent: `سبب البلاغ: ${r.reason}` }),
    el('p', { className: 'report-message', textContent: `الرسالة المُبلّغ عنها: ${r.message_body || (r.has_audio ? 'رسالة صوتية' : r.has_image ? 'صورة' : 'رسالة بلا نص')}` }),
    el('div', { className: 'report-context' }, ...(r.context || []).map(c =>
      el('p', { textContent: `${c.sender || 'عضو'}: ${c.body || (c.has_audio ? 'رسالة صوتية' : c.has_image ? 'صورة' : '')}` }))),
    el('div', { className: 'row' },
    el('button', { className: 'btn danger', textContent: 'حذف الرسالة المبلّغ عنها', onclick: guard(async () => {
      const scope = r.room_kind === 'dm' ? 'سيُحذف هذا المحتوى من المحادثة الخاصة.' : 'سيُحذف هذا المحتوى من الغرفة العامة.';
      if (!confirm(`${scope}\nهل تريد المتابعة؟`)) return;
      await api.deleteReportedMessage(r.id); await renderAdmin(); await refreshAll();
    }) }),
      el('button', { className: 'btn gold', textContent: 'تمت المراجعة', onclick: guard(async () => { await api.resolveReport(r.id, 'reviewed'); await renderAdmin(); }) }),
      el('button', { className: 'btn', textContent: 'رفض البلاغ', onclick: guard(async () => { await api.resolveReport(r.id, 'dismissed'); await renderAdmin(); }) }))));
  $('reports-list').replaceChildren(...(reports.length ? reports : [el('p', { className: 'muted', textContent: 'لا توجد بلاغات جديدة.' })]));
}
$('admin-btn').onclick = guard(async () => { await renderAdmin(); $('admin-dlg').showModal(); });
$('owner-announce').onclick = guard(async () => {
  const text = $('owner-announcement').value.trim();
  await api.announce(text);
  S.announcement = text || null;
  renderAnnouncement();
  await renderAdmin();
  toast(text ? 'تم نشر الإعلان' : 'تم إزالة الإعلان');
});
$('clear-room').onclick = guard(async () => {
  if (S.room.kind !== 'channel') return toast('التنظيف للغرفة العامة فقط');
  if (!confirm(`مسح كل رسائل "${S.room.name}"؟`)) return;
  await api.clearRoom(S.room.id); api.cleanup(); await refreshAll(); toast('تم التنظيف');
});

/* ===== الرسائل الصوتية ===== */
const fmt = ms => { const s = Math.max(0, Math.round(ms / 1000)); return Math.floor(s / 60) + ':' + String(s % 60).padStart(2, '0'); };
// المشغّل الحالي يعيش خارج الرسائل: إعادة رسم المحادثة (رد فعل، رسالة جديدة) لا توقف الصوت
const VOICE = { id: null, audio: null, ui: null, rate: 1 };
function stopVoice() {
  const { ui, audio: a } = VOICE;
  VOICE.id = VOICE.audio = VOICE.ui = null;
  if (a) { a.pause(); a.removeAttribute('src'); a.load(); }
  ui?.sync();
}
function voiceUi(m) {
  const play = el('button', { type: 'button', className: 'play' });
  const bar = el('i'), time = el('time', { textContent: fmt(m.audio_ms) });
  const rate = el('button', { type: 'button', className: 'rate', title: 'سرعة التشغيل' });
  const ui = { sync() {
    const live = VOICE.id === m.id && VOICE.audio, playing = live && !VOICE.audio.paused;
    const t = live ? VOICE.audio.currentTime * 1000 : 0;
    play.replaceChildren(icon(playing ? 'pause' : 'play')); play.title = playing ? 'إيقاف مؤقت' : 'تشغيل';
    bar.style.width = Math.min(100, t / m.audio_ms * 100) + '%';
    time.textContent = fmt(t > 0 ? t : m.audio_ms); rate.textContent = VOICE.rate + '×';
  } };
  play.onclick = guard(async () => {
    if (VOICE.id === m.id && VOICE.audio) { VOICE.audio.paused ? await VOICE.audio.play() : VOICE.audio.pause(); return; }
    stopVoice();
    const a = new Audio();
    Object.assign(VOICE, { id: m.id, audio: a, ui });
    a.playbackRate = VOICE.rate;
    for (const ev of ['play', 'pause', 'timeupdate']) a.addEventListener(ev, () => VOICE.ui?.sync());
    a.addEventListener('ended', stopVoice);
    a.addEventListener('error', () => { if (VOICE.audio === a) { stopVoice(); toast('تعذّر تشغيل الصوت'); } });
    ui.sync();
    const url = await api.audioUrl(m.audio_path);
    if (VOICE.audio !== a) return;
    a.src = url; await a.play();
  });
  rate.onclick = () => {
    VOICE.rate = [1, 1.5, 2][([1, 1.5, 2].indexOf(VOICE.rate) + 1) % 3];
    if (VOICE.audio) VOICE.audio.playbackRate = VOICE.rate;
    document.querySelectorAll('.voice .rate').forEach(b => b.textContent = VOICE.rate + '×');
  };
  const node = el('div', { className: 'voice' }, play, el('span', { className: 'track' }, bar), time, rate);
  if (VOICE.id === m.id) VOICE.ui = ui;
  ui.sync();
  return node;
}

/* مشغل الفيديو الخاص بالموقع + زر تحميل */
function videoUi(m) {
  const vid = el('video', { className: 'vid', controls: true, preload: 'metadata', playsInline: true });
  api.videoUrl(m.video_path).then(u => vid.src = u).catch(() => toast('تعذّر تحميل الفيديو'));
  const dl = el('button', { type: 'button', className: 'dl-btn', title: 'تحميل الفيديو' }, icon('download'));
  dl.onclick = guard(async () => {
    const u = await api.videoUrl(m.video_path);
    const a = el('a', { href: u, download: m.file_name || 'video.mp4' });
    document.body.append(a); a.click(); a.remove();
  });
  return el('div', { className: 'video-box' }, vid, dl);
}

/* حجم الملف بصيغة مقروءة */
function fmtBytes(n) {
  if (n == null) return '';
  const u = ['بايت', 'كيلوبايت', 'ميجابايت', 'جيجابايت'];
  let i = 0;
  while (n >= 1024 && i < u.length - 1) { n /= 1024; i++; }
  return `${n.toFixed(n < 10 && i > 0 ? 1 : 0)} ${u[i]}`;
}

/* بطاقة ملف عام (أي نوع)؛ إن كان صوتيًا نضيف مشغلًا مباشرًا تحته */
function fileUi(m) {
  const isAudio = /\.(mp3|wav|m4a|aac|flac|ogg|opus|weba)$/i.test(m.file_name || '');
  const dl = el('button', { type: 'button', className: 'dl-btn', title: 'تحميل الملف' }, icon('download'));
  dl.onclick = guard(async () => {
    const u = await api.fileUrl(m.file_path);
    const a = el('a', { href: u, download: m.file_name || 'file' });
    document.body.append(a); a.click(); a.remove();
  });
  const row = el('div', { className: 'file-card' },
    el('span', { className: 'file-ic' }, icon(isAudio ? 'mic' : 'file')),
    el('div', { className: 'file-meta' },
      el('b', { textContent: m.file_name || 'ملف', title: m.file_name || '' }),
      el('small', { textContent: fmtBytes(m.file_size) })),
    dl);
  if (!isAudio) return el('div', { className: 'file-box' }, row);
  const a = el('audio', { className: 'file-audio', controls: true, preload: 'none' });
  api.fileUrl(m.file_path).then(u => a.src = u).catch(() => {});
  return el('div', { className: 'file-box' }, row, a);
}

/* تسجيل رسالة صوتية: صوت Opus منخفض الحجم (دقيقتان ≈ 360 كيلوبايت) */
const REC = { mr: null, stream: null, chunks: [], t0: 0, tick: 0, ctx: null, level: null, room: null, reply: null, keep: false };
const REC_MAX = 120000, REC_MIN = 800;
const recMime = () => ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4', 'audio/ogg;codecs=opus'].find(t => window.MediaRecorder?.isTypeSupported(t)) || '';
function recCleanup() {
  clearInterval(REC.tick);
  REC.stream?.getTracks().forEach(t => t.stop());
  REC.ctx?.close().catch(() => {});
  REC.mr = REC.stream = REC.ctx = REC.level = null;
  $('composer').classList.remove('recording'); $('rec').hidden = true; $('rec-level').style.width = '0';
}
function stopRec(send) {
  if (!REC.mr || REC.mr.state === 'inactive') return;
  REC.keep = send; REC.mr.stop();
}
async function startRec() {
  if (REC.mr || sending) return;
  if (!navigator.mediaDevices?.getUserMedia || !window.MediaRecorder) return toast('متصفحك لا يدعم التسجيل الصوتي، جرّب Chrome');
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } }); }
  catch (e) { return toast(/NotAllowed|Permission/i.test(e.name) ? 'اسمح للموقع باستخدام الميكروفون ثم أعد المحاولة' : 'لا يوجد ميكروفون متاح'); }
  if (REC.mr) { stream.getTracks().forEach(t => t.stop()); return; }
  stopVoice();
  const mime = recMime();
  let mr;
  try { mr = new MediaRecorder(stream, { ...(mime && { mimeType: mime }), audioBitsPerSecond: 24000 }); }
  catch { stream.getTracks().forEach(t => t.stop()); return toast('تعذّر بدء التسجيل'); }
  Object.assign(REC, { mr, stream, chunks: [], t0: Date.now(), room: S.room.id, reply: S.reply?.id || null, keep: false });
  mr.ondataavailable = e => { if (e.data.size) REC.chunks.push(e.data); };
  mr.onstop = () => guard(finishRec)(mr);
  mr.onerror = () => { REC.keep = false; recCleanup(); toast('تعذّر التسجيل'); };
  // مؤشر مستوى الصوت يطمئنك أن الميكروفون يلتقط فعلًا
  try {
    const ctx = new AudioContext(), an = ctx.createAnalyser(), buf = new Uint8Array(256);
    an.fftSize = 256; ctx.createMediaStreamSource(stream).connect(an); ctx.resume().catch(() => {});
    REC.ctx = ctx;
    REC.level = () => { an.getByteTimeDomainData(buf); let peak = 0; for (const v of buf) peak = Math.max(peak, Math.abs(v - 128)); return peak / 128; };
  } catch { REC.level = null; }
  mr.start(1000);
  $('composer').classList.add('recording'); $('rec').hidden = false; $('rec-time').textContent = '0:00';
  REC.tick = setInterval(() => {
    const ms = Date.now() - REC.t0;
    $('rec-time').textContent = fmt(ms);
    $('rec-level').style.width = Math.min(100, (REC.level?.() || 0) * 230) + '%';
    if (ms >= REC_MAX) { toast('وصلت للحد الأقصى: دقيقتان'); stopRec(true); }
  }, 100);
}
async function finishRec(mr) {
  const { chunks, t0, room, reply, keep } = REC, ms = Date.now() - t0;
  recCleanup();
  if (!keep) return;
  if (ms < REC_MIN) return toast('التسجيل قصير جدًا');
  const blob = new Blob(chunks, { type: mr.mimeType || 'audio/webm' });
  if (blob.size > 580000) return toast('التسجيل كبير جدًا');
  sending = true;
  try {
    toast('جارٍ إرسال الرسالة الصوتية…');
    await api.sendVoice(room, blob, Math.min(ms, REC_MAX), reply);
    if (S.room.id === room) { S.reply = null; renderReply(); await loadMessages(); $('messages').scrollTop = $('messages').scrollHeight; }
    S.recent = await api.recent(); markSeen(S.room.id); renderSide(); api.cleanup(); beep();
  } finally { sending = false; }
}
$('mic').onclick = guard(startRec);
$('rec-send').onclick = () => stopRec(true);
$('rec-cancel').onclick = () => stopRec(false);
// لو خرجت من التطبيق أثناء التسجيل، أندرويد يكتم الميكروفون فنلغي التسجيل بدل إرسال صمت
document.addEventListener('visibilitychange', () => { if (document.hidden) stopRec(false); });

setMode('login');
if (api.demo) { say('وضع المعاينة: اضغط «دخول» لتجربة الشكل ببيانات وهمية', true); }
else guard(enter)();
