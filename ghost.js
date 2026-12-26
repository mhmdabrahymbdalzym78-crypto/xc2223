/* محادثة 7007 التجريبية: تظهر للمشرف فقط، ورسائلها محفوظة على جهازه ولا تُرسل للسيرفر */
(() => {
  const NAME = '7007';
  const key = () => 'nexus_ghost_' + S.me;
  const load = () => { try { return JSON.parse(localStorage.getItem(key())) || []; } catch { return []; } };
  const save = list => { try { localStorage.setItem(key(), JSON.stringify(list.slice(-100))); } catch {} };
  let msgs = [];

  const box = el('div', { className: 'ghost-msgs' });
  const input = el('input', { maxLength: 2000, placeholder: 'اكتب رسالة…', autocomplete: 'off' });
  const form = el('form', { className: 'ghost-form' }, input, el('button', { className: 'btn gold', textContent: 'إرسال' }));
  const dlg = el('dialog', { className: 'ghost-dlg' },
    el('header', {}, el('b', { textContent: NAME }),
      el('button', { type: 'button', className: 'btn', textContent: 'مسح', onclick: () => { if (confirm('مسح المحادثة؟')) { msgs = []; save(msgs); draw(); list(); } } }),
      el('button', { type: 'button', className: 'btn', textContent: 'إغلاق', onclick: () => dlg.close() })),
    box, form);
  document.body.append(dlg);

  function draw() {
    box.replaceChildren(...(msgs.length ? msgs.map(m => el('div', { className: 'm mine' },
      el('div', { className: 'bubble' }, el('div', { className: 'body', textContent: m.body }),
        el('div', { className: 'meta' }, el('time', { textContent: clock(m.at) })))))
      : [el('div', { className: 'empty small', textContent: 'محادثة تجريبية، لا يراها غيرك' })]));
    box.scrollTop = box.scrollHeight;
  }
  form.onsubmit = e => {
    e.preventDefault();
    const body = input.value.trim(); if (!body || !S.admin) return;
    msgs.push({ body, at: Date.now() }); save(msgs); input.value = ''; draw(); list();
  };

  const chats = $('chat-list');
  function list() {
    chats.querySelector('.ghost-item')?.remove();
    const q = $('member-search').value.trim();
    if (!S.admin || !['all', 'dm'].includes(S.filter) || !NAME.includes(q)) return;
    const last = load().at(-1);
    const node = item(avatar({ id: NAME, display_name: NAME }, false), NAME, last ? last.body : 'محادثة تجريبية', false,
      () => { msgs = load(); closeSide(); draw(); dlg.showModal(); });
    node.classList.add('ghost-item');
    chats.prepend(node);
  }
  // القائمة يعاد رسمها كثيرًا، فنعيد إضافة المحادثة بعد كل رسم
  new MutationObserver(() => { if (!chats.querySelector('.ghost-item')) list(); }).observe(chats, { childList: true });
})();
