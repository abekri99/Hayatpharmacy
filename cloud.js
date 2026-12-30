const sb = supabase.createClient(SUPABASE_URL, SUPABASE_KEY, { auth: { persistSession: false } });
var me = null, period = 'All';
let version = 0, changing = false;
const ADMINS = ['hayat', 'jemal'], DAY = 864e5;
const check = r => { if (r.error) throw new Error(r.error.message); return r.data; };
const say = t => $('#msg').textContent = t;
const copy = x => JSON.parse(JSON.stringify(x));
const notify = text => sb.functions.invoke('tg', { body: { text } }).catch(() => {});
const since = p => p === 'today' ? today() : p === 'all' ? '' : new Date(Date.now() - (p === 'week' ? 6 : 29) * DAY).toLocaleDateString('en-CA');
function recent(d) { return d >= since(period.toLowerCase()); }

function summary(wb, p) {
  const s = wb.addWorksheet('Summary'), list = db.trades.filter(t => t.date >= since(p) && (me.role === 'admin' || t.kind !== 'buy'));
  const sum = k => list.filter(t => t.kind === k).reduce((n, t) => n + t.total, 0);
  const soon = new Date(Date.now() + 90 * DAY).toISOString().slice(0, 7);
  const hidden = me.role === 'admin' ? [] : ['Stock value', 'Purchases', 'Sales minus purchases'];
  s.addRows([['Period', p], ['Stock value', db.items.reduce((n, i) => n + value(i), 0)],
    ['Sales', sum('sell')], ['Purchases', sum('buy')], ['Sales minus purchases', sum('sell') - sum('buy')], [],
    ['Alerts'], ...db.items.filter(i => total(i) <= i.low).map(i => ['Low stock', i.name, total(i)]),
    ...db.items.filter(i => i.exp && i.exp <= soon).map(i => ['Expired or expiring', i.name, i.exp]), [],
    ['Date', 'Type', 'Medicine', 'Qty', 'Price', 'Total', 'By'], ...list.map(t => [t.date, t.kind, t.name, t.qty, t.price, t.total, t.by])].filter(r => !hidden.includes(r[0])));
  [22, 36, 30, 8, 10, 12, 12].forEach((w, k) => s.getColumn(k + 1).width = w);
}

async function load() {
  const row = check(await sb.from('stock').select().eq('id', 1).maybeSingle());
  if (row) { db = row.data; version = row.version; db.changes ||= []; }
  return row;
}
// Apply a change to the newest data; retry if another phone saved first
async function push(change) {
  for (let n = 0; n < 4; n++) {
    await load();
    const before = copy(db);
    try { change(); } catch (e) { db = before; throw e; }
    const saved = check(await sb.from('stock').update({ data: db, version: version + 1 }).eq('id', 1).eq('version', version).select('version'));
    if (saved.length) { version++; render(); return; }
    db = before;
  }
  throw new Error('Stock is busy. Try again.');
}

const diff = (a, b) => [...new Set([...a, ...b].map(x => x.id))]
  .map(id => [a.find(x => x.id === id) || null, b.find(x => x.id === id) || null])
  .filter(([x, y]) => JSON.stringify(x) !== JSON.stringify(y));

send = async data => {
  const shown = data.type === 'saveItem' && data.id && db.items.find(x => x.id === data.id);
  const seen = shown ? total(shown) : null;
  let news = [];
  await push(() => {
    const d = { ...data }, old = copy(db), logs = db.log.length, count = db.trades.length;
    if (seen !== null) d.total = total(find(d.id)) + (+d.total - seen);
    actions[d.type](d);
    db.trades.slice(count).forEach(t => t.by = me.username);
    const lines = db.log.slice(logs);
    news = lines.map(l => `${me.username}: ${l.name}: ${l.text}`);
    const edit = ['deleteItem', 'clearMarks', 'editTrade', 'undo'].includes(d.type) || (d.type === 'saveItem' && d.id);
    if (edit && me.role !== 'admin' && lines.length) db.changes.push({ id: Date.now(), at: Date.now(), by: me.username,
      text: lines.map(l => `${l.name}: ${l.text}`).join('; '), items: diff(old.items, db.items), trades: diff(old.trades, db.trades) });
    db.items.forEach(i => { const o = old.items.find(x => x.id === i.id); if (o && total(i) <= i.low && total(o) > o.low) news.push(`⚠️ Low stock: ${i.name} (${total(i)})`); });
  });
  if (news.length) notify(news.join('\n'));
};

function reverse(c) {
  c.items.forEach(([b, a]) => {
    if (!b) return;
    const cur = db.items.find(x => x.id === b.id);
    if (!a) { if (!cur) db.items.push(b); return; }
    need(cur, 'Medicine was deleted. Deny the deletion first.');
    const q = total(b) - total(a), before = batches(b), after = batches(a);
    need(total(cur) + q >= 0, 'Cannot reverse: that stock was already sold');
    cur.batches = batches(cur);
    // Undo the change batch by batch
    [...new Set([...before, ...after].map(x => x.exp))].forEach(exp => {
      const was = before.find(x => x.exp === exp), is = after.find(x => x.exp === exp), diff = (was?.qty || 0) - (is?.qty || 0);
      let c = cur.batches.find(x => x.exp === exp);
      if (!c) cur.batches.push(c = { exp, qty: 0, price: (was || is).price, ...notesOf(was || is) });
      need(c.qty + diff >= 0, 'Cannot reverse: that batch was already sold');
      c.qty += diff;
      if (was && is && was.price !== is.price) c.price = was.price;
      if (was && is) ['n1', 'n2'].forEach(n => { if ((was[n] || '') !== (is[n] || '')) c[n] = was[n] || ''; });
    });
    if (q) cur.parts.push(q); else if (total(cur) === total(a)) cur.parts = b.parts;
    ['name', 'unit', 'low', 'note'].forEach(k => { if (b[k] !== a[k]) cur[k] = b[k]; });
    sync(cur);
  });
  c.trades.forEach(([b]) => { if (b) db.trades = [...db.trades.filter(t => t.id !== b.id), b].sort((x, y) => x.id - y.id); });
}

async function start(password) {
  const { data: { user } } = await sb.auth.getUser();
  me = check(await sb.from('profiles').select().eq('id', user.id).single());
  if (me.status !== 'approved') { await sb.auth.signOut(); return say(me.status === 'blocked' ? 'This account is blocked.' : 'Waiting for an admin to approve you.'); }
  if (password === '123456') { changing = true; mode('new'); $('[name=p]').value = ''; return say('Type a NEW password, then tap Sign in.'); }
  if (!await load()) {
    if (me.role !== 'admin') return say('An admin must sign in first.');
    let local; try { local = JSON.parse(localStorage.getItem(KEY)); } catch {}
    check(await sb.from('stock').insert({ id: 1, data: local || seed(), version: 1 }));
    await load();
  }
  $('#gate').hidden = true; $('#login').reset(); render(); notify(`${me.username} signed in`);
}

$('#login').onsubmit = async e => {
  e.preventDefault();
  const f = e.target, up = e.submitter?.name === 'up';
  const u = f.u.value.trim().toLowerCase(), password = f.p.value;
  if (!/^[a-z0-9._-]{3,20}$/.test(u)) return say('Username: 3 to 20 letters or numbers, no spaces.');
  say('Please wait…'); $('#go').disabled = true;
  try {
    if (changing) {
      if (password === '123456') return say('Choose a different password.');
      check(await sb.auth.updateUser({ password })); changing = false;
    } else {
      const login = { email: `${u}@users.jemal-inventory.app`, password };
      let r = up ? await sb.auth.signUp(login) : await sb.auth.signInWithPassword(login);
      // Admin accounts are created on their first sign in with 123456
      if (r.error && !up && ADMINS.includes(u) && password === '123456') r = await sb.auth.signUp(login);
      check(r);
      if (up) notify(`New sign-up: ${u}`);
    }
    await start(password);
  } catch (err) { say(err.message); }
  finally { $('#go').disabled = false; }
};

const btn = (label, fn, cls = 'plain') => `<button type="button" class="${cls}" onclick="${fn}">${label}</button>`;
$('#burger').onclick = () => {
  const s = $('#side'), admin = me.role === 'admin';
  const item = (icon, label, fn, cls = '') => btn(`<i aria-hidden="true">${icon}</i>${label}`, fn, 'item ' + cls);
  s.innerHTML = `<div class="who"><button type="button" class="x" aria-label="Close menu">✕</button><div class="avatar">${esc(me.username[0].toUpperCase())}</div><b>${esc(me.username)}</b><span>${admin ? 'Admin' : 'Seller'}</span></div><div class="items">` +
    item('👤', 'My account', 'account()') + (admin ? item('📊', 'Export to Excel', "$('#excel').click()") : '') + item('📄', 'Export list', 'exportList()') + (admin ? item('💾', 'Back up', "$('#backup').click()") + item('📝', 'Changes', 'changes()') + item('👥', 'New sellers and staff', 'staff()') +
    item('♻️', 'Restore backup', "$('#restore').click()") + item('🧹', 'Clear history', 'clearHistory()', 'danger') : '') + '</div>';
  s.hidden = false;
};
$('#side').onclick = e => { if (e.target.closest('button')) $('#side').hidden = true; };

// Close the side menu: tap the space beyond it, or hold it and slide it back
(() => {
  const side = $('#side'), scrim = $('#scrim');
  let start = null, dx = 0, dragging = false, dragged = false;

  const reset = () => { side.style.transition = side.style.transform = scrim.style.opacity = ''; };
  const slide = close => {
    side.style.transition = 'transform .2s ease';
    side.style.transform = close ? 'translateX(-110%)' : '';
    scrim.style.opacity = close ? 0 : '';
    setTimeout(() => { if (close) side.hidden = true; reset(); }, 200);
  };

  scrim.addEventListener('click', () => { if (!dragged) slide(true); });

  [side, scrim].forEach(el => {
    el.addEventListener('pointerdown', e => {
      dragged = false;
      if (e.isPrimary && e.button === 0) { start = { x: e.clientX, y: e.clientY }; dx = 0; dragging = false; }
    });
    el.addEventListener('pointermove', e => {
      if (!start || !e.isPrimary) return;
      dx = Math.min(0, e.clientX - start.x);
      if (!dragging) {
        if (dx > -8 || Math.abs(dx) < Math.abs(e.clientY - start.y)) return;
        dragging = dragged = true;
        el.setPointerCapture(e.pointerId);
        side.style.transition = 'none';
      }
      side.style.transform = `translateX(${dx}px)`;
      scrim.style.opacity = Math.max(0, 1 + dx / side.offsetWidth);
    });
    const end = e => {
      if (!start || !e.isPrimary) return;
      start = null;
      if (dragging) slide(e.type === 'pointerup' && dx < -side.offsetWidth / 3);
      dragging = false;
    };
    el.addEventListener('pointerup', end);
    el.addEventListener('pointercancel', end);
  });

  // A slide that starts on a menu button must not also press it
  side.addEventListener('click', e => { if (dragged) { e.stopPropagation(); e.preventDefault(); dragged = false; } }, true);
})();

function account() {
  open('My account', field('Username', 'u', me.username, 'text', 'required pattern="[a-z0-9._\\-]{3,20}"') + field('New password (blank keeps it)', 'p', '', 'password', 'minlength="7"'), async d => {
    if (d.u !== me.username) { check(await sb.rpc('rename_me', { new_name: d.u })); me.username = d.u; }
    if (d.p) check(await sb.auth.updateUser({ password: d.p }));
  });
}
const pending = () => db.changes.filter(c => !c.status && Date.now() - c.at < DAY);
function changes() {
  open('Changes', pending().map(c => `<div class="row"><span><b>${esc(c.by)}</b> ${esc(c.text)}</span>${btn('Approve', `decide(${c.id},true)`, '')}${btn('Deny', `decide(${c.id},false)`)}</div>`).join('') || '<p>Nothing to approve.</p>', () => {});
}
async function decide(id, ok) {
  try {
    await push(() => {
      const c = pending().find(x => x.id === id); need(c, 'Already decided');
      if (!ok) { reverse(c); log('Approval', `Denied change by ${c.by}: ${c.text}`); }
      c.status = ok ? 'approved' : 'denied';
    });
    notify(`${me.username} ${ok ? 'approved' : 'denied'} a change`); changes();
  } catch (e) { $('#error').textContent = e.message; }
}
async function staff() {
  const list = check(await sb.from('profiles').select().neq('role', 'admin').order('status'));
  open('Sellers', list.map(p => {
    const b = (l, a) => btn(l, `manage('${p.id}','${a}')`);
    const last = db.log.filter(l => l.by === p.username).slice(-3).map(l => `<small>${esc(l.name)}: ${esc(l.text)}</small>`).join('');
    return `<div class="row"><b>${esc(p.username)}</b> ${p.status}${p.status === 'pending' ? b('Approve', 'approved') + b('Reject', 'remove')
      : b(p.status === 'blocked' ? 'Unblock' : 'Block', p.status === 'blocked' ? 'approved' : 'blocked') + b('Reset to 123456', 'reset') + b('Remove', 'remove')}<span>${last}</span></div>`;
  }).join('') || '<p>No sellers yet.</p>', () => {});
}
async function manage(id, action) {
  if (action === 'remove' && $('#error').textContent !== 'Tap again to remove.') return $('#error').textContent = 'Tap again to remove.';
  try { check(await sb.rpc('manage', { who: id, action })); await staff(); }
  catch (e) { $('#error').textContent = e.message; }
}
function clearHistory() {
  open('Clear history', '<p>Stock and sales stay. A backup is saved first.</p>' + field('Type CLEAR', 'c'), async d => {
    need(d.c === 'CLEAR', 'Type CLEAR in capital letters');
    await load();
    check(await sb.functions.invoke('tg', { body: { backup: true } }));
    await saveFile('jemal-inventory-backup.json', JSON.stringify(db));
    await push(() => { db.log = []; db.changes = pending(); });
    notify(`${me.username} cleared the history`);
  });
}

setInterval(async () => {
  if (!$('#gate').hidden || $('dialog').open || document.querySelector('.menu[open]')) return;
  const was = version;
  try {
    const p = check(await sb.from('profiles').select().eq('id', me.id).maybeSingle());
    if (p?.status !== 'approved') return location.reload();
    await load();
  } catch { return; }
  if (version !== was) tab === 'Reports' ? render() : $('#table').innerHTML = rows();
}, 15000);
