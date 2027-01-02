/* طبقة البيانات: Supabase الحقيقي، أو وضع معاينة محلي عند ترك config.js فارغًا */
'use strict';
(() => {
  const cfg = window.NEXUS_CONFIG || {};
  const ok = r => { if (r.error) throw r.error; return r.data; };

  function live() {
    const sb = window.supabase.createClient(cfg.url, cfg.anonKey);
    let lobby, roomCh, uid, fallbackRefresh, callChanged = () => {};
    const urls = new Map();
    return {
      demo: false,
      async session() {
        const { data } = await sb.auth.getSession();
        uid = data.session?.user.id;
        return uid || null;
      },
      async signUp(email, password, name) { ok(await sb.auth.signUp({ email, password, options: { data: { display_name: name } } })); },
      async signIn(email, password) { ok(await sb.auth.signInWithPassword({ email, password })); },
      async verify(email, token, type) { ok(await sb.auth.verifyOtp({ email, token, type })); },
      async resend(email) { ok(await sb.auth.resend({ type: 'signup', email })); },
      async requestReset(email) { ok(await sb.auth.resetPasswordForEmail(email)); },
      async setPassword(password) { ok(await sb.auth.updateUser({ password })); },
      async signOut() { await sb.auth.signOut(); },
      async isActive() { return ok(await sb.rpc('is_active')); },
      async isAdmin() { return ok(await sb.rpc('is_admin')); },
      async profiles() { return ok(await sb.from('profiles').select('id,display_name,avatar_path').order('display_name').limit(1000)); },
      async rooms() { return ok(await sb.from('rooms').select('*').order('position')); },
      async recent() { return ok(await sb.from('messages').select('id,room_id,sender_id,body,image_path,audio_path,audio_ms,video_path,file_path,file_name,file_size,created_at').order('created_at', { ascending: false }).limit(200)); },
      async stats() { return ok(await sb.rpc('admin_stats')); },
      // تطلب من السيرفر مسح ملفات الرسائل المحذوفة؛ فشلها لا يعطل التطبيق
      cleanup() { sb.functions.invoke('cleanup').then(r => r.error && console.warn('cleanup', r.error)); },
      // فحص آلي لمحتوى صورة/فيديو بعد إرساله؛ لا يحذف ولا يحظر، فقط يبلّغ المشرف عند الاشتباه
      moderate(message_id) { sb.functions.invoke('quick-endpoint', { body: { message_id } }).then(r => r.error && console.warn('moderate', r.error)); },
      // حفظ/حذف اشتراك إشعارات Push الحقيقية لهذا الجهاز
      async savePushSubscription(endpoint, p256dh, auth_key) {
        ok(await sb.from('push_subscriptions').upsert({ user_id: uid, endpoint, p256dh, auth_key }, { onConflict: 'endpoint' }));
      },
      async removePushSubscription(endpoint) { await sb.from('push_subscriptions').delete().eq('endpoint', endpoint); },
      // المكالمات الصوتية
      onCallChange(fn) { callChanged = fn; },
      async callState() { return ok(await sb.rpc('call_state')); },
      async callCreate(rid, with_video) { return ok(await sb.rpc('call_create', { rid, with_video })); },
      async callInvite(cid, target) { ok(await sb.rpc('call_invite', { cid, target })); },
      async callJoin(cid) { return ok(await sb.rpc('call_join', { cid })); },
      async callLeave(cid, target = null) { ok(await sb.rpc('call_leave', { cid, target })); },
      async callSignal(cid, target, kind, sdp) { ok(await sb.rpc('call_signal', { cid, target, kind, sdp })); },
      async messages(room) {
        return ok(await sb.from('messages').select('*, reactions(user_id,emoji)').eq('room_id', room)
          .order('created_at', { ascending: false }).limit(250)).reverse();
      },
      async send(room_id, body, reply_to, image_path = null) { ok(await sb.from('messages').insert({ room_id, body, reply_to, image_path })); },
      async sendImage(room, blob, body, reply) {
        const path = `${room}/${uid}/${crypto.randomUUID()}.webp`;
        ok(await sb.storage.from('chat-images').upload(path, blob, { contentType: 'image/webp' }));
        let row;
        try { row = ok(await sb.from('messages').insert({ room_id: room, body, reply_to: reply, image_path: path }).select('id').single()); }
        catch (e) { await sb.storage.from('chat-images').remove([path]); throw e; }
        this.moderate(row.id);
      },
      // الصوتيات: نرفع الملف أولًا ثم نسجل الرسالة، وإن فشل التسجيل نحذف الملف
      async sendVoice(room, blob, ms, reply) {
        const ext = /mp4/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm';
        const mime = { m4a: 'audio/mp4', ogg: 'audio/ogg', webm: 'audio/webm' }[ext];
        const path = `${room}/${uid}/${crypto.randomUUID()}.${ext}`;
        ok(await sb.storage.from('chat-audio').upload(path, blob, { contentType: mime }));
        try { ok(await sb.from('messages').insert({ room_id: room, body: '', reply_to: reply, audio_path: path, audio_ms: ms })); }
        catch (e) { await sb.storage.from('chat-audio').remove([path]); throw e; }
      },
      // فيديو: نرفع الملف كما هو (حتى 80 ميجابايت) ثم نسجل الرسالة
      async sendVideo(room, file, reply) {
        const known = { mp4: 'video/mp4', webm: 'video/webm', mov: 'video/quicktime', m4v: 'video/mp4' };
        let ext = (file.name.split('.').pop() || '').toLowerCase().replace(/[^a-z0-9]/g, '');
        if (!known[ext]) ext = 'mp4';
        const path = `${room}/${uid}/${crypto.randomUUID()}.${ext}`;
        ok(await sb.storage.from('chat-videos').upload(path, file, { contentType: known[ext] }));
        let row;
        try { row = ok(await sb.from('messages').insert({ room_id: room, body: '', reply_to: reply, video_path: path, file_name: file.name.slice(0, 150), file_size: file.size }).select('id').single()); }
        catch (e) { await sb.storage.from('chat-videos').remove([path]); throw e; }
        this.moderate(row.id);
      },
      // أي ملف آخر (صوت مرفوع، مستند، أي نوع) حتى 80 ميجابايت
      async sendFile(room, file, reply) {
        const name = (file.name || 'ملف').slice(0, 150);
        let ext = (name.includes('.') ? name.split('.').pop() : 'bin').toLowerCase().replace(/[^a-z0-9]/g, '').slice(0, 10);
        if (!ext) ext = 'bin';
        const path = `${room}/${uid}/${crypto.randomUUID()}.${ext}`;
        ok(await sb.storage.from('chat-files').upload(path, file, { contentType: file.type || 'application/octet-stream' }));
        try { ok(await sb.from('messages').insert({ room_id: room, body: '', reply_to: reply, file_path: path, file_name: name, file_size: file.size })); }
        catch (e) { await sb.storage.from('chat-files').remove([path]); throw e; }
      },
      // روابط موقعة مؤقتة: صور وصوتيات المحادثات ليست عامة
      async signed(bucket, path) {
        const key = bucket + '/' + path, hit = urls.get(key);
        if (hit && hit.until > Date.now()) return hit.url;
        const url = ok(await sb.storage.from(bucket).createSignedUrl(path, 3600)).signedUrl;
        urls.set(key, { url, until: Date.now() + 3000000 });
        return url;
      },
      imageUrl(path) { return this.signed('chat-images', path); },
      audioUrl(path) { return this.signed('chat-audio', path); },
      videoUrl(path) { return this.signed('chat-videos', path); },
      fileUrl(path) { return this.signed('chat-files', path); },
      avatarUrl: path => sb.storage.from('avatars').getPublicUrl(path).data.publicUrl,
      async remove(m) {
        if (m.image_path) await sb.storage.from('chat-images').remove([m.image_path]);
        if (m.audio_path) await sb.storage.from('chat-audio').remove([m.audio_path]);
        if (m.video_path) await sb.storage.from('chat-videos').remove([m.video_path]);
        if (m.file_path) await sb.storage.from('chat-files').remove([m.file_path]);
        ok(await sb.from('messages').delete().eq('id', m.id));
      },
      async react(message_id, emoji, on) {
        ok(on ? await sb.from('reactions').insert({ message_id, emoji })
              : await sb.from('reactions').delete().match({ message_id, emoji, user_id: uid }));
      },
      async saveProfile(display_name, blob, old) {
        const patch = { display_name };
        if (blob) {
          patch.avatar_path = `${uid}/${crypto.randomUUID()}.webp`;
          ok(await sb.storage.from('avatars').upload(patch.avatar_path, blob, { contentType: 'image/webp' }));
        }
        ok(await sb.from('profiles').update(patch).eq('id', uid));
        if (blob && old) await sb.storage.from('avatars').remove([old]);
      },
      async startDm(other) { return ok(await sb.rpc('start_dm', { other })); },
      async pin(mid, state) { ok(await sb.rpc('admin_pin', { mid, state })); },
      async bans() { return ok(await sb.from('bans').select('user_id')).map(b => b.user_id); },
      async setBan(target, state) { ok(await sb.rpc('admin_set_ban', { target, state })); },
      async deleteUser(target) { ok(await sb.rpc('admin_delete_user', { target })); },
      async clearRoom(rid) { ok(await sb.rpc('admin_clear_room', { rid })); },
      async mute(target, minutes, reason = '') { ok(await sb.rpc('admin_mute', { target, minutes, reason })); },
      async unmute(target) { ok(await sb.rpc('admin_unmute', { target })); },
      async warn(target, reason) { ok(await sb.rpc('admin_warn', { target, reason })); },
      async deleteMessage(mid) { ok(await sb.rpc('admin_delete_message', { mid })); },
      async announce(text) { ok(await sb.rpc('admin_announce', { text })); },
      async reportMessage(mid, reason) { ok(await sb.rpc('create_message_report', { mid, reason })); },
      async resolveReport(report, resolution) { ok(await sb.rpc('admin_resolve_report', { report, resolution })); },
      async deleteReportedMessage(report) { ok(await sb.rpc('admin_delete_reported_message', { report })); },
      async moderationState() { return ok(await sb.rpc('admin_moderation_state')); },
      async announcement() {
        const rows = await ok(await sb.from('announcements').select('text').limit(1));
        return rows[0]?.text || null;
      },
      async heartbeat() { ok(await sb.rpc('heartbeat')); },
      async leavePresence() { ok(await sb.rpc('leave_presence')); },
      async onlineUsers() { return ok(await sb.rpc('online_users')) || []; },
      async myWarnings() { return ok(await sb.rpc('my_warnings')) || []; },
      async acknowledgeWarning(id) { ok(await sb.rpc('acknowledge_warning', { warning_id: id })); },
      async myMute() { return ok(await sb.rpc('my_mute')); },
      async submitMuteAppeal(msg) { ok(await sb.rpc('submit_mute_appeal', { msg })); },
      async listen(onChange, onOnline) {
        await sb.realtime.setAuth();
        lobby = sb.channel('nexus:lobby', { config: { private: true, presence: { key: uid } } })
          .on('postgres_changes', { event: '*', schema: 'public', table: 'messages' }, onChange)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'reactions' }, onChange)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'warnings' }, onChange)
          .on('postgres_changes', { event: '*', schema: 'public', table: 'calls' }, () => callChanged())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'call_members' }, () => callChanged())
          .on('postgres_changes', { event: '*', schema: 'public', table: 'call_signals' }, () => callChanged())
        lobby.on('presence', { event: 'sync' }, () => onOnline(Object.keys(lobby.presenceState())))
          .subscribe(s => {
            if (s === 'SUBSCRIBED') {
              lobby.track({});
              onChange({ eventType: 'REFRESH', table: 'messages' });
            }
          });
        clearInterval(fallbackRefresh);
        fallbackRefresh = setInterval(() => onChange({ eventType: 'REFRESH', table: 'messages' }), 5000);
      },
      joinRoom(id, onTyping) {
        if (roomCh) sb.removeChannel(roomCh);
        roomCh = sb.channel('room:' + id, { config: { private: true } })
          .on('broadcast', { event: 'typing' }, p => onTyping(p.payload.uid)).subscribe();
      },
      typing() { roomCh?.send({ type: 'broadcast', event: 'typing', payload: { uid } }); }
    };
  }

  function demo() {
    const ago = n => new Date(Date.now() - n * 60000).toISOString();
    const people = [['me', 'محمد إبراهيم'], ['s', 'سارة خالد'], ['o', 'عمر فاروق'], ['l', 'ليلى حسن']]
      .map(([id, display_name]) => ({ id, display_name, avatar_path: null }));
    const rooms = [{ id: 'c0', kind: 'channel', name: 'الغرفة العامة', description: 'مساحة النقاش المفتوحة لكل الأعضاء' }];
    let n = 0, changed = () => {};
    const msg = (room_id, sender_id, body, min, extra = {}) => ({ id: 'm' + ++n, room_id, sender_id, body, created_at: ago(min), reactions: [], reply_to: null, image_path: null, audio_path: null, audio_ms: null, video_path: null, file_path: null, file_name: null, file_size: null, pinned: false, ...extra });
    let list = [
      msg('c0', 's', 'أهلًا بالجميع في NEXUS ✨ مرحبًا بكل عضو جديد.', 52, { pinned: true, reactions: [{ user_id: 'o', emoji: '🔥' }, { user_id: 'l', emoji: '❤️' }] }),
      msg('c0', 'o', 'الشكل الجديد فخم جدًا 👏', 31),
      msg('c0', 'me', 'شكرًا! لسه فيه إضافات كتير جاية 🚀', 24, { reply_to: 'm2' }),
      msg('c0', 'l', 'متحمسة أجرب المحادثات الخاصة.', 6)
    ];
    const done = () => changed();
    return {
      demo: true,
      async session() { return null; }, async signUp() {}, async signIn() {}, async verify() {}, async resend() {},
      async requestReset() {}, async setPassword() {}, async signOut() {},
      async isActive() { return true; }, async isAdmin() { return true; },
      async profiles() { return people; }, async rooms() { return rooms; },
      async recent() { return [...list].sort((a, b) => b.created_at.localeCompare(a.created_at)); },
      async stats() { return { texts: list.filter(m => !m.image_path && !m.audio_path && !m.video_path && !m.file_path).length, images: list.filter(m => m.image_path).length, voices: list.filter(m => m.audio_path).length, videos: list.filter(m => m.video_path).length, files: list.filter(m => m.file_path).length, bytes: 3.2e6 }; },
      cleanup() {},
      async savePushSubscription() {}, async removePushSubscription() {},
      onCallChange() {}, async callState() { return []; }, async callCreate() { throw new Error('unsupported_call'); }, async callInvite() {}, async callJoin() { return null; }, async callLeave() {}, async callSignal() {},
      async messages(r) { return list.filter(m => m.room_id === r); },
      async send(r, body, reply_to, image_path = null) { list.push(msg(r, 'me', body, 0, { reply_to, image_path })); done(); },
      async sendImage(r, blob, body, reply) { await this.send(r, body, reply, URL.createObjectURL(blob)); },
      async sendVoice(r, blob, ms, reply) { list.push(msg(r, 'me', '', 0, { reply_to: reply, audio_path: URL.createObjectURL(blob), audio_ms: ms })); done(); },
      async sendVideo(r, file, reply) { list.push(msg(r, 'me', '', 0, { reply_to: reply, video_path: URL.createObjectURL(file), file_name: file.name, file_size: file.size })); done(); },
      async sendFile(r, file, reply) { list.push(msg(r, 'me', '', 0, { reply_to: reply, file_path: URL.createObjectURL(file), file_name: file.name, file_size: file.size })); done(); },
      async imageUrl(p) { return p; }, async audioUrl(p) { return p; }, async videoUrl(p) { return p; }, async fileUrl(p) { return p; }, avatarUrl: p => p,
      async remove(m) { list = list.filter(x => x.id !== m.id); done(); },
      async react(id, emoji, on) { const m = list.find(x => x.id === id); m.reactions = on ? [...m.reactions, { user_id: 'me', emoji }] : m.reactions.filter(r => !(r.user_id === 'me' && r.emoji === emoji)); done(); },
      async saveProfile(name, blob) { people[0].display_name = name; if (blob) people[0].avatar_path = URL.createObjectURL(blob); },
      async startDm(o) { let r = rooms.find(x => x.dm_b === o); if (!r) rooms.push(r = { id: 'dm-' + o, kind: 'dm', dm_a: 'me', dm_b: o }); return r.id; },
      async pin(id, s) { const m = list.find(x => x.id === id); list.forEach(x => { if (x.room_id === m.room_id) x.pinned = false; }); m.pinned = s; done(); },
      banned: new Set(),
      async bans() { return [...this.banned]; },
      async setBan(id, s) { s ? this.banned.add(id) : this.banned.delete(id); },
      muted: new Map(),
      async mute(id, minutes, reason) { this.muted.set(id, { muted_until: new Date(Date.now() + minutes * 60000).toISOString(), reason }); },
      async unmute(id) { this.muted.delete(id); },
      warnings: [],
      async warn(id, reason) { this.warnings.push({ id: crypto.randomUUID(), user_id: id, reason, created_at: new Date().toISOString() }); },
      async deleteMessage(id) { list = list.filter(m => m.id !== id); done(); },
      announcementText: null,
      async announce(text) { this.announcementText = text; },
      reports: [],
      async reportMessage(mid, reason) {
        const m = list.find(x => x.id === mid);
        if (!m || m.sender_id === 'me') throw new Error('لا يمكن الإبلاغ عن هذه الرسالة');
        if (this.reports.some(r => r.message_id === mid)) return;
        this.reports.unshift({
          id: crypto.randomUUID(), message_id: mid, room_id: m.room_id, status: 'open',
          reason, reporter: 'محمد إبراهيم', target: people.find(p => p.id === m.sender_id)?.display_name,
          message_body: m.body, has_image: !!m.image_path, has_audio: !!m.audio_path,
          message_created_at: m.created_at,
          context: list.filter(x => x.room_id === m.room_id).slice(-11)
            .map(x => ({ sender: people.find(p => p.id === x.sender_id)?.display_name, body: x.body, has_image: !!x.image_path, has_audio: !!x.audio_path, created_at: x.created_at }))
        });
      },
      async resolveReport(id, status) {
        const r = this.reports.find(x => x.id === id);
        if (r) r.status = status;
      },
      async deleteReportedMessage(id) {
        const r = this.reports.find(x => x.id === id);
        if (r) r.status = 'reviewed';
        list = list.filter(m => m.id !== r?.message_id);
        done();
      },
      async announcement() { return this.announcementText; },
      async heartbeat() {},
      async leavePresence() {},
      async onlineUsers() { return ['me','s','l']; },
      async myWarnings() { return [...this.warnings]; },
      async acknowledgeWarning(id) { this.warnings = this.warnings.filter(w => w.id !== id); },
      async myMute() { return null; }, async submitMuteAppeal() {},
      async moderationState() { return { mutes: [...this.muted].map(([user_id, value]) => ({ user_id, ...value })), warnings: this.warnings, actions: [], announcement: this.announcementText, reports: this.reports.filter(r => r.status === 'open') }; },
      async deleteUser(id) { people.splice(people.findIndex(p => p.id === id), 1); list = list.filter(m => m.sender_id !== id); done(); },
      async clearRoom(r) { list = list.filter(m => m.room_id !== r); done(); },
      async listen(cb, online) { changed = cb; online(['me', 's', 'l']); },
      joinRoom() {}, typing() {}
    };
  }

  window.nexusBackend = cfg.url && cfg.anonKey ? live() : demo();
})();
