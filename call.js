'use strict';
/* مكالمات الصوت والفيديو (WebRTC) حتى 3 أشخاص. كل طرفين بينهما اتصال مباشر.
   من ينضم هو من يرسل العرض (offer) للموجودين، فلا يتعارض عرضان. */
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };
const RING = 45;
const CALL = { id: null };
const dismissed = new Set();
let ringTimer = null;

const blank = () => ({ id: null, busy: false, video: false, host: null, stream: null, peers: new Map(), seen: new Set(), members: [], started: 0, timer: null, facing: 'user', joined: false, accepting: false });
Object.assign(CALL, blank());
const nameOf = id => S.people.get(id)?.display_name || 'عضو';

function ringStart(incoming) {
  ringStop();
  const tone = () => {
    try {
      const ctx = new AudioContext(), o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.value = incoming ? 740 : 440; g.gain.value = incoming ? .12 : .04;
      o.connect(g); g.connect(ctx.destination); o.start(); o.stop(ctx.currentTime + .8);
      o.onended = () => ctx.close();
    } catch { /* الصوت اختياري */ }
    if (incoming) navigator.vibrate?.([500, 200, 500]);
  };
  tone(); ringTimer = setInterval(tone, 2200);
}
function ringStop() { clearInterval(ringTimer); ringTimer = null; navigator.vibrate?.(0); }

function callButton(label, iconName, cls, click) {
  return el('button', { type: 'button', className: 'call-btn ' + cls, onclick: click }, icon(iconName), el('span', { textContent: label }));
}
function toggleTrack(kind, button, onText, offText) {
  const track = (kind === 'audio' ? CALL.stream?.getAudioTracks() : CALL.stream?.getVideoTracks())?.[0];
  if (!track) return;
  track.enabled = !track.enabled;
  button.classList.toggle('on', !track.enabled);
  button.querySelector('span').textContent = track.enabled ? onText : offText;
}

function showIncoming(call) {
  Object.assign(CALL, blank(), { id: call.id, busy: true, video: call.video, host: call.host });
  $('call-box').className = '';
  $('call-box').replaceChildren(
    avatar(S.people.get(call.host), false),
    el('h3', { textContent: nameOf(call.host) }),
    el('p', { textContent: call.video ? 'مكالمة فيديو واردة' : 'مكالمة صوتية واردة' }),
    el('div', { className: 'call-actions' },
      callButton('رد', call.video ? 'video' : 'phone', 'accept', () => acceptCall()),
      callButton('رفض', 'x', 'end', () => hangUp())));
  $('call').hidden = false;
  ringStart(true);
}

// شاشة المكالمة تُبنى مرة واحدة، ثم نضيف ونحذف مربعات المشاركين فقط
function buildScreen() {
  const mic = callButton('كتم', 'mic', '', () => toggleTrack('audio', mic, 'كتم', 'إلغاء الكتم'));
  const cam = CALL.video && callButton('الكاميرا', 'video', '', () => toggleTrack('video', cam, 'الكاميرا', 'مقفولة'));
  const flip = CALL.video && callButton('تبديل', 'flip', '', () => flipCamera());
  const add = CALL.host === S.me && callButton('إضافة', 'userplus', '', () => openPicker());
  if (add) add.id = 'call-add';
  const local = CALL.video && el('video', { id: 'call-local', autoplay: true, muted: true, playsInline: true });
  if (local) local.srcObject = CALL.stream;
  $('call-box').className = 'live';
  $('call-box').replaceChildren(...[
    el('p', { id: 'call-status', textContent: 'جارٍ الاتصال…' }),
    el('div', { id: 'call-grid' }),
    local,
    el('div', { id: 'call-picker', hidden: true }),
    el('div', { className: 'call-actions' }, ...[mic, cam, flip, add, callButton('إنهاء', 'phone', 'end', () => hangUp('انتهت المكالمة'))].filter(Boolean))
  ].filter(Boolean));
  $('call').hidden = false;
}
function renderTiles() {
  const grid = $('call-grid'); if (!grid) return;
  const others = CALL.members.filter(m => m.id !== S.me);
  for (const tile of [...grid.children]) if (!others.some(m => m.id === tile.dataset.id)) tile.remove();
  for (const m of others) {
    let tile = [...grid.children].find(t => t.dataset.id === m.id);
    if (!tile) {
      tile = el('div', { className: 'call-tile' },
        el('video', { autoplay: true, playsInline: true }), avatar(S.people.get(m.id), false),
        el('b', { textContent: nameOf(m.id) }), el('small', {}));
      tile.dataset.id = m.id; grid.append(tile);
    }
    const peer = CALL.peers.get(m.id), video = tile.querySelector('video');
    if (peer?.remote && video.srcObject !== peer.remote) { video.srcObject = peer.remote; video.play().catch(() => {}); }
    const connected = peer?.pc.connectionState === 'connected';
    tile.classList.toggle('has-video', connected && !!peer.remote?.getVideoTracks().length);
    tile.querySelector('small').textContent = connected ? '' : m.status === 'invited' ? 'يرن…' : 'جارٍ التوصيل…';
  }
  grid.dataset.count = others.length;
  const add = $('call-add'); if (add) add.hidden = CALL.members.length >= 3;
}
function openPicker() {
  const box = $('call-picker');
  if (!box.hidden) { box.hidden = true; return; }
  const inCall = new Set(CALL.members.map(m => m.id));
  const people = [...S.people.values()].filter(p => p.id !== S.me && !inCall.has(p.id))
    .sort((a, b) => S.online.has(b.id) - S.online.has(a.id));
  box.replaceChildren(el('h4', { textContent: 'أضف شخصًا للمكالمة' }),
    ...(people.length ? people.map(p => el('button', { type: 'button', className: 'call-person', onclick: async () => {
      box.hidden = true;
      try { await api.callInvite(CALL.id, p.id); toast('تم إرسال الدعوة'); syncCalls(); }
      catch (e) { toast(explainCall(e)); }
    } }, avatar(p), el('span', { textContent: p.display_name }))) : [el('p', { textContent: 'لا يوجد أعضاء آخرون' })]));
  box.hidden = false;
}

function cleanupCall(message) {
  ringStop();
  clearInterval(CALL.timer);
  CALL.stream?.getTracks().forEach(t => t.stop());
  for (const id of [...CALL.peers.keys()]) dropPeer(id);
  Object.assign(CALL, blank());
  $('call-box').replaceChildren();
  $('call').hidden = true;
  if (message) toast(message);
}
async function hangUp(message) {
  const id = CALL.id;
  if (id) dismissed.add(id);
  cleanupCall(message);
  if (id) await api.callLeave(id).catch(e => console.warn('call_leave', e));
}

async function getMedia() {
  if (!window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) throw new Error('unsupported_call');
  stopRec(false); stopVoice();
  return navigator.mediaDevices.getUserMedia({
    audio: { echoCancellation: true, noiseSuppression: true },
    video: CALL.video && { facingMode: CALL.facing, width: { ideal: 640 }, height: { ideal: 480 }, frameRate: { ideal: 24 } }
  });
}
async function flipCamera() {
  const old = CALL.stream?.getVideoTracks()[0]; if (!old) return;
  const id = CALL.id, facing = CALL.facing === 'user' ? 'environment' : 'user';
  try {
    old.stop();   // بعض هواتف أندرويد لا تفتح الكاميرتين معًا
    const fresh = await navigator.mediaDevices.getUserMedia({ video: { facingMode: facing, width: { ideal: 640 }, height: { ideal: 480 } } });
    const track = fresh.getVideoTracks()[0];
    if (CALL.id !== id) return track.stop();
    CALL.facing = facing;
    CALL.stream.removeTrack(old); CALL.stream.addTrack(track);
    for (const p of CALL.peers.values()) p.pc.getSenders().find(s => s.track?.kind === 'video' || s.track === old)?.replaceTrack(track);
    const local = $('call-local');
    local.srcObject = CALL.stream; local.classList.toggle('rear', facing === 'environment');
  } catch (e) { console.error(e); toast('تعذّر تبديل الكاميرا'); }
}

function dropPeer(id) {
  const p = CALL.peers.get(id); if (!p) return;
  clearTimeout(p.timer); p.pc.onconnectionstatechange = null; p.pc.close();
  CALL.peers.delete(id);
}
function makePeer(id) {
  dropPeer(id);
  const pc = new RTCPeerConnection(ICE), peer = { pc, remote: null, timer: null };
  CALL.peers.set(id, peer);
  CALL.stream.getTracks().forEach(t => pc.addTrack(t, CALL.stream));
  pc.ontrack = e => { peer.remote = e.streams[0]; renderTiles(); };
  const lost = () => {
    if (CALL.peers.get(id) !== peer) return;
    // لو كان الطرف الوحيد ننهي المكالمة، وإلا تستمر مع الباقي
    if (CALL.peers.size === 1 && !CALL.members.some(m => m.status === 'invited')) hangUp('تعذّر الاتصال أو انقطعت المكالمة');
    else { dropPeer(id); renderTiles(); toast('انقطع الاتصال مع ' + nameOf(id)); }
  };
  pc.onconnectionstatechange = () => {
    clearTimeout(peer.timer);
    if (pc.connectionState === 'connected') {
      ringStop();
      if (!CALL.started) { CALL.started = Date.now(); tick(); }
    } else if (pc.connectionState === 'failed') return lost();
    else peer.timer = setTimeout(lost, pc.connectionState === 'disconnected' ? 10000 : 30000);
    renderTiles();
  };
  peer.timer = setTimeout(lost, 30000);
  return peer;
}
// ننتظر تجميع عناوين الاتصال (بحد أقصى 3 ثوانٍ) ثم نرسل الوصف كاملًا مرة واحدة
function gathered(pc) {
  return new Promise(done => {
    if (pc.iceGatheringState === 'complete') return done();
    const t = setTimeout(done, 3000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
  });
}
async function sendDescription(peer, to, type, id) {
  const pc = peer.pc;
  await pc.setLocalDescription(type === 'offer' ? await pc.createOffer() : await pc.createAnswer());
  await gathered(pc);
  if (CALL.id === id && CALL.peers.get(to) === peer) await api.callSignal(id, to, type, pc.localDescription.sdp);
}
function tick() {
  const s = $('call-status'); if (!s || !CALL.started) return;
  const n = Math.floor((Date.now() - CALL.started) / 1000);
  s.textContent = `${Math.floor(n / 60)}:${String(n % 60).padStart(2, '0')}`;
}
function explainCall(e) {
  if (e?.name === 'NotAllowedError') return 'اسمح للموقع باستخدام المايك والكاميرا';
  if (e?.name === 'NotFoundError') return 'لا يوجد مايك أو كاميرا';
  if (e?.name === 'NotReadableError') return 'المايك أو الكاميرا مستخدمة في تطبيق آخر';
  if (/unsupported_call/.test(e?.message)) return 'المكالمات غير مدعومة في هذا المتصفح';
  if (/temporarily_muted/.test(e?.message)) return 'أنت مكتوم مؤقتًا';
  if (/call_full/.test(e?.message)) return 'المكالمة مكتملة (3 أشخاص)';
  return explain(e);
}

async function startCall(video) {
  const room = S.room;
  if (CALL.busy || room?.kind !== 'dm') return;
  const mine = Object.assign(CALL, blank(), { busy: true, video, host: S.me }).peers;
  const other = room.dm_a === S.me ? room.dm_b : room.dm_a;
  try {
    const stream = await getMedia();
    if (CALL.peers !== mine) return stream.getTracks().forEach(t => t.stop());
    CALL.stream = stream; CALL.joined = true;
    CALL.members = [{ id: S.me, status: 'joined' }, { id: other, status: 'invited', age: 0 }];
    buildScreen(); renderTiles();
    const id = await api.callCreate(room.id, video);
    if (CALL.peers !== mine) return api.callLeave(id);   // ألغى قبل أن يكتمل الإنشاء
    CALL.id = id; CALL.timer = setInterval(tick, 1000);
    ringStart(false); syncCalls();
  } catch (e) { console.error(e); cleanupCall(explainCall(e)); }
}
async function acceptCall() {
  const id = CALL.id, mine = CALL.peers;
  if (!id || CALL.stream || CALL.accepting) return;
  CALL.accepting = true; ringStop();
  try {
    const stream = await getMedia();
    if (CALL.peers !== mine) return stream.getTracks().forEach(t => t.stop());
    CALL.stream = stream; buildScreen();
    const others = await api.callJoin(id);
    if (CALL.peers !== mine) return;
    if (!others) return cleanupCall('المكالمة لم تعد متاحة');
    CALL.joined = true; CALL.timer = setInterval(tick, 1000);
    CALL.members = [S.me, ...others].map(x => ({ id: x, status: 'joined' }));
    renderTiles();
    await Promise.all(others.map(to => sendDescription(makePeer(to), to, 'offer', id)));
    renderTiles(); syncCalls();
  } catch (e) { console.error(e); hangUp(explainCall(e)); }
}

async function applyCall(call) {
  const id = CALL.id;
  CALL.members = call.members;
  if (call.members.some(m => !S.people.has(m.id))) await loadDirectory();
  if (CALL.id !== id) return;
  for (const peerId of [...CALL.peers.keys()]) if (!call.members.some(m => m.id === peerId && m.status === 'joined')) dropPeer(peerId);
  // من بدأ المكالمة يلغي الدعوات التي لم يُرد عليها
  if (call.host === S.me) for (const m of call.members) {
    if (m.status === 'invited' && m.age > RING) { toast(nameOf(m.id) + ' لم يرد'); await api.callLeave(id, m.id); }
  }
  if (!call.members.some(m => m.status === 'invited') && CALL.started) ringStop();
  for (const s of call.signals) {
    if (CALL.id !== id) return;
    if (CALL.seen.has(s.id) || !call.members.some(m => m.id === s.from && m.status === 'joined')) continue;
    CALL.seen.add(s.id);
    if (s.kind === 'offer') {
      ringStop();
      const peer = makePeer(s.from);
      await peer.pc.setRemoteDescription({ type: 'offer', sdp: s.sdp });
      await sendDescription(peer, s.from, 'answer', id);
    } else {
      const peer = CALL.peers.get(s.from);
      if (peer?.pc.signalingState === 'have-local-offer') await peer.pc.setRemoteDescription({ type: 'answer', sdp: s.sdp });
    }
  }
  renderTiles();
}

let syncing = false, syncAgain = false;
async function syncCalls() {
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    const startedId = CALL.id;
    const calls = await api.callState();
    if (startedId && CALL.id === startedId) {
      const call = calls.find(c => c.id === startedId);
      if (!call) { dismissed.add(startedId); cleanupCall('انتهت المكالمة'); }
      else if (CALL.joined) await applyCall(call);
      else if (!CALL.accepting && call.mine === 'joined') cleanupCall('تم الرد من جهاز آخر');
      else if (!CALL.accepting && call.age > RING + 5) { dismissed.add(startedId); cleanupCall('مكالمة فائتة'); }
    }
    if (!CALL.busy) {
      const incoming = calls.find(c => c.mine === 'invited' && c.age < RING && !dismissed.has(c.id));
      if (incoming) {
        if (!S.people.has(incoming.host)) await loadDirectory();
        if (!CALL.busy) showIncoming(incoming);
      }
    }
  } catch (e) { console.warn('calls', e); }
  finally {
    syncing = false;
    if (syncAgain) { syncAgain = false; syncCalls(); }
  }
}
function initCalls() {
  api.onCallChange(syncCalls);
  setInterval(syncCalls, 2500);
  syncCalls();
}
$('call-btn').onclick = () => startCall(false);
$('video-btn').onclick = () => startCall(true);
window.addEventListener('pagehide', () => { if (CALL.id && CALL.joined) api.callLeave(CALL.id).catch(() => {}); });
