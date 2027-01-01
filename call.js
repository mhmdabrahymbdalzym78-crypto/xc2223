'use strict';
/* المكالمات الصوتية (WebRTC) في المحادثات الخاصة. الإشارة تمر عبر جدول calls. */
const CALL = { id: null, role: null, pc: null, stream: null, audio: null, timers: [], ring: null, started: 0, busy: false, dismissed: new Set() };
const ICE = { iceServers: [{ urls: ['stun:stun.l.google.com:19302', 'stun:stun1.l.google.com:19302'] }] };

function callScreen(peer, status, buttons) {
  const box = $('call-box');
  box.replaceChildren(
    avatar(peer, false),
    el('h3', { textContent: peer?.display_name || 'عضو' }),
    el('p', { id: 'call-status', textContent: status }),
    el('div', { className: 'call-actions' }, ...buttons));
  $('call').hidden = false;
}
function callButton(label, iconName, cls, click) {
  const b = el('button', { type: 'button', className: 'call-btn ' + cls, onclick: click }, icon(iconName), el('span', { textContent: label }));
  return b;
}
const callStatus = text => { const s = $('call-status'); if (s) s.textContent = text; };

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
  tone(); CALL.ring = setInterval(tone, 2200);
}
function ringStop() { clearInterval(CALL.ring); CALL.ring = null; navigator.vibrate?.(0); }

function cleanupCall(message) {
  ringStop();
  CALL.timers.forEach(clearTimeout); CALL.timers = [];
  CALL.stream?.getTracks().forEach(t => t.stop());
  if (CALL.pc) { CALL.pc.onconnectionstatechange = null; CALL.pc.close(); }
  if (CALL.audio) CALL.audio.srcObject = null;
  Object.assign(CALL, { id: null, role: null, pc: null, stream: null, audio: null, started: 0, busy: false });
  $('call').hidden = true;
  if (message) toast(message);
}
async function hangUp(message) {
  const id = CALL.id;
  if (id) CALL.dismissed.add(id);
  cleanupCall(message);
  if (id) await api.endCall(id).catch(e => console.warn('end_call', e));
}

async function preparePeer() {
  if (!window.RTCPeerConnection || !navigator.mediaDevices?.getUserMedia) throw new Error('unsupported_call');
  stopRec(false); stopVoice();
  CALL.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
  const pc = CALL.pc = new RTCPeerConnection(ICE);
  CALL.stream.getTracks().forEach(t => pc.addTrack(t, CALL.stream));
  CALL.audio = new Audio(); CALL.audio.autoplay = true;
  pc.ontrack = e => { CALL.audio.srcObject = e.streams[0]; CALL.audio.play().catch(() => {}); };
  let lost;
  pc.onconnectionstatechange = () => {
    clearTimeout(lost);
    if (pc.connectionState === 'connected') {
      ringStop();
      if (!CALL.started) { CALL.started = Date.now(); CALL.timers.push(setInterval(tick, 1000)); tick(); }
    } else if (pc.connectionState === 'failed') hangUp('تعذّر الاتصال على هذه الشبكة');
    else if (pc.connectionState === 'disconnected') { lost = setTimeout(() => hangUp('انقطعت المكالمة'), 10000); CALL.timers.push(lost); }
  };
  return pc;
}
function tick() {
  const s = Math.floor((Date.now() - CALL.started) / 1000);
  callStatus(`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`);
}
// ننتظر تجميع عناوين الاتصال (بحد أقصى 3 ثوانٍ) ثم نرسل الوصف كاملًا مرة واحدة
function gathered(pc) {
  return new Promise(done => {
    if (pc.iceGatheringState === 'complete') return done();
    const t = setTimeout(done, 3000);
    pc.addEventListener('icegatheringstatechange', () => { if (pc.iceGatheringState === 'complete') { clearTimeout(t); done(); } });
  });
}
function activeButtons() {
  const mute = callButton('كتم', 'mic', '', () => {
    const track = CALL.stream?.getAudioTracks()[0]; if (!track) return;
    track.enabled = !track.enabled;
    mute.classList.toggle('on', !track.enabled);
    mute.querySelector('span').textContent = track.enabled ? 'كتم' : 'إلغاء الكتم';
  });
  return [mute, callButton('إنهاء', 'phone', 'end', () => hangUp('انتهت المكالمة'))];
}
function explainCall(e) {
  if (e?.name === 'NotAllowedError') return 'اسمح للموقع باستخدام المايك';
  if (e?.name === 'NotFoundError') return 'لا يوجد مايك متاح';
  if (/unsupported_call/.test(e?.message)) return 'المكالمات غير مدعومة في هذا المتصفح';
  if (/temporarily_muted/.test(e?.message)) return 'أنت مكتوم مؤقتًا';
  return explain(e);
}

async function startCall() {
  const room = S.room;
  if (CALL.busy || room?.kind !== 'dm') return;
  CALL.busy = true; CALL.role = 'caller';
  const peer = otherOf(room);
  callScreen(peer, 'جارٍ الاتصال…', [callButton('إلغاء', 'phone', 'end', () => hangUp())]);
  try {
    const pc = await preparePeer();
    if (!CALL.busy) return cleanupCall();
    await pc.setLocalDescription(await pc.createOffer());
    await gathered(pc);
    if (CALL.pc !== pc) return;
    const id = await api.startCall(room.id, pc.localDescription.sdp);
    if (CALL.pc !== pc) return api.endCall(id);   // ألغى قبل أن يكتمل الإرسال
    CALL.id = id;
    callScreen(peer, 'يرن…', activeButtons());
    ringStart(false);
    CALL.timers.push(setTimeout(() => { if (!pc.remoteDescription) hangUp('لا يوجد رد'); }, 45000));
  } catch (e) { console.error(e); cleanupCall(explainCall(e)); }
}

function showIncoming(call) {
  CALL.busy = true; CALL.role = 'callee'; CALL.id = call.id;
  const peer = S.people.get(call.caller_id);
  callScreen(peer, 'مكالمة صوتية واردة', [
    callButton('رد', 'phone', 'accept', () => acceptCall(call, peer)),
    callButton('رفض', 'x', 'end', () => hangUp())]);
  ringStart(true);
}
async function acceptCall(call, peer) {
  if (CALL.id !== call.id || CALL.pc) return;
  ringStop();
  callScreen(peer, 'جارٍ التوصيل…', [callButton('إنهاء', 'phone', 'end', () => hangUp())]);
  try {
    const pc = await preparePeer();
    if (CALL.id !== call.id) return cleanupCall();
    await pc.setRemoteDescription({ type: 'offer', sdp: call.offer });
    await pc.setLocalDescription(await pc.createAnswer());
    await gathered(pc);
    if (CALL.pc !== pc) return;
    if (!await api.answerCall(call.id, pc.localDescription.sdp)) return cleanupCall('انتهت المكالمة');
    callScreen(peer, 'جارٍ التوصيل…', activeButtons());
    CALL.timers.push(setTimeout(() => { if (!CALL.started) hangUp('تعذّر الاتصال على هذه الشبكة'); }, 20000));
  } catch (e) { console.error(e); hangUp(explainCall(e)); }
}

let syncing = false, syncAgain = false;
async function syncCalls() {
  if (syncing) { syncAgain = true; return; }
  syncing = true;
  try {
    const calls = await api.calls();
    const mine = CALL.id && calls.find(c => c.id === CALL.id);
    if (CALL.id && (!mine || mine.status === 'ended')) {
      CALL.dismissed.add(CALL.id); cleanupCall('انتهت المكالمة');
    } else if (mine && CALL.role === 'caller' && mine.answer && CALL.pc && !CALL.pc.remoteDescription) {
      ringStop(); callStatus('جارٍ التوصيل…');
      await CALL.pc.setRemoteDescription({ type: 'answer', sdp: mine.answer });
    } else if (mine && CALL.role === 'callee' && !CALL.pc && mine.status === 'accepted') {
      cleanupCall('تم الرد من جهاز آخر');
    } else if (mine && CALL.role === 'callee' && !CALL.pc && Date.now() - Date.parse(mine.created_at) > 50000) {
      CALL.dismissed.add(CALL.id); cleanupCall('مكالمة فائتة');
    }
    if (!CALL.busy) {
      const incoming = calls.find(c => c.callee_id === S.me && c.status === 'ringing' && c.offer
        && !CALL.dismissed.has(c.id) && Date.now() - Date.parse(c.created_at) < 45000);
      if (incoming) {
        if (!S.people.has(incoming.caller_id)) await loadDirectory();
        showIncoming(incoming);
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
  setInterval(syncCalls, 3000);
  syncCalls();
}
$('call-btn').onclick = () => startCall();
window.addEventListener('pagehide', () => { if (CALL.id && CALL.pc) api.endCall(CALL.id).catch(() => {}); });
