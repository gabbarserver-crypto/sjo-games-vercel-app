/* SJO Games — 2-player online rooms
   Uses Supabase Realtime (Broadcast + Presence) on the existing SJO_SB client.
   No database tables or SQL needed: moves are just relayed between the 2 phones.

   Load order in a game page:  sjo-core.js -> sjo-online.js -> (game script) ... sjo-supabase-sync.js
   (window.SJO_SB is only read lazily, when the player opens the online lobby.)

   Game API:
     SJOOnline.start({
       game:'ludo', title:'Ludo', joinCode?,          // joinCode skips the menu and joins directly
       onReady(sess),                                  // both players are in -> sess.role (0 = host, 1 = guest), sess.send(type,data)
       onMessage(type,data),                           // may be async; messages are processed strictly one after another
       onPeerLeft(), onPeerBack(),                     // friend dropped / came back
       getSnap(), applySnap(s), getSeq(),              // state resync after a reconnect (higher getSeq() wins)
       onClose()                                       // the player left via the "Leave" pill
     });
     SJOOnline.leave(true)                             // leave silently (no onClose)
*/
(function () {
  'use strict';
  if (window.SJOOnline) return;

  const ALPHA = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';           // no 0/O/1/I
  const CID = Math.random().toString(36).slice(2, 10) + Date.now().toString(36).slice(-3);
  const $ = id => document.getElementById(id);
  const page = () => location.pathname.split('/').pop() || 'index.html';
  const genCode = () => { let s = ''; for (let i = 0; i < 5; i++) s += ALPHA[Math.floor(Math.random() * ALPHA.length)]; return s; };
  const cleanCode = v => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 6);
  const sleep = ms => new Promise(r => setTimeout(r, ms));

  let S = null;        // active session
  let modal = null;
  let cssDone = false;

  /* ---------- ?room=CODE invite links (survive the login redirect) ---------- */
  try {
    const rc = cleanCode(new URLSearchParams(location.search).get('room'));
    if (rc.length >= 4) {
      sessionStorage.setItem('sjo_room_pending', JSON.stringify({ code: rc, file: page(), t: Date.now() }));
      history.replaceState(null, '', location.pathname + location.hash);
    }
  } catch (e) {}

  window.addEventListener('load', () => {
    let p = null;
    try { p = JSON.parse(sessionStorage.getItem('sjo_room_pending') || 'null'); } catch (e) {}
    if (!p || p.file !== page() || Date.now() - (p.t || 0) > 30 * 60 * 1000 || typeof window.sjoOnlineBoot !== 'function') return;
    const go = () => { try { sessionStorage.removeItem('sjo_room_pending'); } catch (e) {} window.sjoOnlineBoot(p.code); };
    const c = window.SJO_SB;
    if (!c) { go(); return; }
    c.auth.getSession().then(r => { if (r && r.data && r.data.session) go(); }).catch(() => {});
  });

  /* ---------- styles ---------- */
  function css() {
    if (cssDone) return; cssDone = true;
    const st = document.createElement('style');
    st.textContent =
      '.sjoo-ov{position:fixed;inset:0;z-index:100000;background:#0b1020b8;display:flex;align-items:center;justify-content:center;padding:16px;font-family:system-ui,-apple-system,Segoe UI,sans-serif}' +
      '.sjoo-box{width:min(380px,100%);background:#fff;color:#111827;border-radius:22px;padding:22px 20px 14px;box-shadow:0 20px 60px #0006;text-align:center}' +
      '.sjoo-box h3{margin:0 0 4px;font-size:20px}' +
      '.sjoo-sub{color:#667085;font-size:13px;margin:6px 0 14px;line-height:1.45}' +
      '.sjoo-b{border:0;border-radius:13px;padding:13px 14px;font:800 14px system-ui,sans-serif;background:#eef1f7;color:#273246;cursor:pointer}' +
      '.sjoo-b.pri{background:linear-gradient(135deg,#6d5dfc,#2bb3ff);color:#fff;width:100%}' +
      '.sjoo-row{display:flex;gap:8px;margin-top:10px}.sjoo-row .sjoo-b{flex:1}' +
      '.sjoo-row input{flex:1;min-width:0;border:2px solid #dfe4ee;border-radius:13px;padding:11px;font:800 18px system-ui,sans-serif;letter-spacing:4px;text-align:center;text-transform:uppercase;color:#111827;background:#fff}' +
      '.sjoo-code{font:900 38px ui-monospace,Menlo,Consolas,monospace;letter-spacing:8px;margin:4px 0 2px;color:#3157d5}' +
      '.sjoo-or{margin:16px 0 2px;color:#7b8498;font-size:12px}' +
      '.sjoo-x{margin-top:12px;background:none;border:0;color:#7b8498;font:700 13px system-ui,sans-serif;cursor:pointer;padding:8px}' +
      '.sjoo-err{color:#c62828;font-weight:700;font-size:14px;margin:8px 0 14px;min-height:0}' +
      '.sjoo-spin{display:inline-block;width:16px;height:16px;border:3px solid #dfe4ee;border-top-color:#6d5dfc;border-radius:50%;animation:sjoospin .8s linear infinite;vertical-align:-3px;margin-right:6px}@keyframes sjoospin{to{transform:rotate(360deg)}}' +
      '#sjooPill{position:fixed;left:50%;bottom:12px;transform:translateX(-50%);z-index:99999;display:flex;align-items:center;gap:8px;background:#111827;color:#fff;border-radius:999px;padding:7px 8px 7px 13px;font:700 12px system-ui,sans-serif;box-shadow:0 6px 24px #0005;max-width:94vw;white-space:nowrap}' +
      '#sjooPill i{width:9px;height:9px;border-radius:50%;background:#22c55e;flex:none}#sjooPill.off i{background:#f59e0b}' +
      '#sjooPill button{border:0;border-radius:999px;background:#ffffff22;color:#fff;font:700 12px system-ui,sans-serif;padding:6px 10px;cursor:pointer}' +
      '.sjoo-btn{display:block;width:100%;margin:12px 0;border:0;border-radius:14px;padding:13px;font:800 14px system-ui,sans-serif;color:#fff;background:linear-gradient(135deg,#6d5dfc,#2bb3ff);cursor:pointer;box-shadow:0 6px 18px #2b6df54d}';
    document.head.appendChild(st);
  }

  /* ---------- lobby modal ---------- */
  function openModal() {
    closeModal(); css();
    modal = document.createElement('div');
    modal.className = 'sjoo-ov';
    modal.innerHTML = '<div class="sjoo-box"><h3>🌐 Play Online</h3><div id="sjooBody"></div><button type="button" class="sjoo-x" id="sjooCancel">Cancel</button></div>';
    document.body.appendChild(modal);
    $('sjooCancel').onclick = () => leave(true);
  }
  function closeModal() { if (modal) { modal.remove(); modal = null; } }
  function body(html) { const b = $('sjooBody'); if (b) b.innerHTML = html; return b; }
  const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  function showMenu(opts) {
    body(
      '<div class="sjoo-sub">Play <b>' + esc(opts.title || opts.game) + '</b> with a friend on another phone. One person creates a room, the other joins with the code.</div>' +
      '<button type="button" class="sjoo-b pri" id="sjooCreate">➕ Create room</button>' +
      '<div class="sjoo-or">— or join a friend\'s room —</div>' +
      '<div class="sjoo-row"><input id="sjooCode" maxlength="6" placeholder="CODE" autocomplete="off" autocapitalize="characters" spellcheck="false"><button type="button" class="sjoo-b" id="sjooJoin">Join</button></div>' +
      '<div class="sjoo-err" id="sjooMsg"></div>');
    $('sjooCreate').onclick = () => createRoom(opts);
    const doJoin = () => {
      const code = cleanCode($('sjooCode').value);
      if (code.length < 4) { $('sjooMsg').textContent = 'Enter the room code your friend shared.'; return; }
      joinRoom(opts, code);
    };
    $('sjooJoin').onclick = doJoin;
    $('sjooCode').addEventListener('keydown', e => { if (e.key === 'Enter') doJoin(); });
  }

  function showWaiting(opts, code) {
    const link = location.origin + location.pathname + '?room=' + code;
    const text = 'Let\'s play ' + (opts.title || opts.game) + ' online! Open ' + link + ' — room code: ' + code;
    body(
      '<div class="sjoo-sub">Share this code with your friend:</div>' +
      '<div class="sjoo-code">' + code + '</div>' +
      '<div class="sjoo-row"><button type="button" class="sjoo-b" id="sjooShare">📤 Share</button><button type="button" class="sjoo-b" id="sjooCopy">📋 Copy code</button></div>' +
      '<div class="sjoo-sub" style="margin-top:14px"><span class="sjoo-spin"></span>Waiting for your friend to join…</div>');
    $('sjooShare').onclick = () => {
      if (navigator.share) navigator.share({ title: opts.title || 'SJO Games', text, url: link }).catch(() => {});
      else window.open('https://wa.me/?text=' + encodeURIComponent(text), '_blank');
    };
    $('sjooCopy').onclick = () => {
      const done = () => { const b = $('sjooCopy'); if (b) b.textContent = 'Copied ✓'; };
      try { navigator.clipboard.writeText(code).then(done, done); } catch (e) { done(); }
    };
  }

  function showConnecting(code) {
    body('<div class="sjoo-sub" style="margin:18px 0"><span class="sjoo-spin"></span>Joining room <b>' + esc(code) + '</b>…</div>');
  }

  function fail(msg) {
    const o = S && S.opts;
    teardown(S);
    S = null;
    if (!modal) return;
    body('<div class="sjoo-err">' + esc(msg) + '</div><button type="button" class="sjoo-b pri" id="sjooBack">Back</button>');
    $('sjooBack').onclick = () => o ? showMenu(o) : closeModal();
  }

  /* ---------- room lifecycle ---------- */
  function createRoom(opts) { const code = genCode(); if (connect(opts, code, true)) showWaiting(opts, code); }
  function joinRoom(opts, code) { if (connect(opts, code, false)) showConnecting(code); }

  function connect(opts, code, isHost) {
    const client = window.SJO_SB;
    if (!client || !client.channel) { fail('Not connected to the server. Please reload the page and try again.'); return null; }
    if (S) teardown(S);
    const ch = client.channel('sjo:' + opts.game + ':' + code, { config: { broadcast: { self: false }, presence: { key: CID } } });
    const s = S = { opts, code, isHost, ch, started: false, peer: false, closed: false, queue: Promise.resolve(), timer: null };
    ch.on('broadcast', { event: 'm' }, ({ payload }) => onMsg(s, payload));
    ch.on('presence', { event: 'sync' }, () => onSync(s));
    ch.subscribe(async status => {
      if (s.closed) return;
      if (status === 'SUBSCRIBED') {
        try { await ch.track({ host: isHost, t: Date.now() }); } catch (e) {}
        if (!isHost && !s.started) {
          s.timer = setTimeout(() => { if (S === s && !s.started) fail('Room ' + code + ' not found. Check the code, or ask your friend to create the room first.'); }, 7000);
        }
      } else if ((status === 'CHANNEL_ERROR' || status === 'TIMED_OUT') && !s.started) {
        fail('Could not reach the game server. Check your internet and try again.');
      }
    });
    return s;
  }

  function othersOf(s) {
    const st = s.ch.presenceState ? s.ch.presenceState() : {};
    return Object.keys(st).filter(k => k !== CID).map(k => ({ key: k, host: !!(st[k] && st[k][0] && st[k][0].host) }));
  }

  function onSync(s) {
    if (s.closed || S !== s) return;
    const others = othersOf(s);
    if (!s.started) {
      if (s.isHost) {
        if (others.some(o => o.host)) return fail('That room code is already in use. Please try again.');
        if (others.length >= 1) begin(s);
      } else {
        if (others.some(o => !o.host)) return fail('This room already has two players.');
        if (others.some(o => o.host)) begin(s);
      }
      return;
    }
    const has = others.length > 0;
    if (has && !s.peer) { s.peer = true; pill(); s.opts.onPeerBack && s.opts.onPeerBack(); sendSnap(s); }
    else if (!has && s.peer) { s.peer = false; pill(); s.opts.onPeerLeft && s.opts.onPeerLeft(); }
  }

  function api(s) {
    return { role: s.isHost ? 0 : 1, isHost: s.isHost, code: s.code, send: (t, d) => send(s, t, d), leave: () => leave(false) };
  }

  function begin(s) {
    clearTimeout(s.timer);
    s.started = true; s.peer = true;
    closeModal(); pill();
    s.opts.onReady && s.opts.onReady(api(s));
  }

  function send(s, t, d) {
    if (!s || s.closed) return;
    try { s.ch.send({ type: 'broadcast', event: 'm', payload: { t, d } }); } catch (e) {}
  }
  function sendSnap(s) { if (s.opts.getSnap) { try { send(s, '__snap', s.opts.getSnap()); } catch (e) {} } }

  function onMsg(s, payload) {
    if (s.closed || !payload) return;
    const t = payload.t, d = payload.d;
    if (t === '__bye') { if (s.peer) { s.peer = false; pill(); s.opts.onPeerLeft && s.opts.onPeerLeft(); } return; }
    // Everything is processed strictly in arrival order (animations finish before the next message starts).
    s.queue = s.queue.then(async () => {
      if (s.closed) return;
      if (t === '__snap') { if (s.opts.applySnap && d && d.seq > s.opts.getSeq()) s.opts.applySnap(d); return; }
      await s.opts.onMessage(t, d);
    }).catch(e => console.error('[SJOOnline]', e));
  }

  function teardown(s) {
    if (!s) return;
    s.closed = true; clearTimeout(s.timer);
    try { const c = window.SJO_SB; c && c.removeChannel && c.removeChannel(s.ch); } catch (e) {}
  }

  async function leave(silent) {
    const s = S;
    if (!s) { closeModal(); return; }
    S = null;
    if (s.started && !s.closed) { try { await Promise.race([s.ch.send({ type: 'broadcast', event: 'm', payload: { t: '__bye' } }), sleep(700)]); } catch (e) {} }
    teardown(s);
    pill(); closeModal();
    if (!silent && s.opts.onClose) s.opts.onClose();
  }

  /* ---------- "Online · Room XXXXX" pill ---------- */
  function pill() {
    let p = $('sjooPill');
    if (!S || !S.started) { if (p) p.remove(); return; }
    if (!p) {
      css();
      p = document.createElement('div'); p.id = 'sjooPill';
      p.innerHTML = '<i></i><span></span><button type="button">✕ Leave</button>';
      document.body.appendChild(p);
      p.querySelector('button').onclick = () => { if (confirm('Leave the online game?')) leave(false); };
    }
    p.classList.toggle('off', !S.peer);
    p.querySelector('span').textContent = (S.peer ? 'Friend connected' : 'Friend offline…') + ' · Room ' + S.code;
  }

  function start(opts) {
    if (S) return;                       // already in a room
    openModal();
    if (opts.joinCode) joinRoom(opts, cleanCode(opts.joinCode)); else showMenu(opts);
  }

  window.SJOOnline = { start, leave: silent => leave(!!silent), active: () => !!(S && S.started) };
})();
