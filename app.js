// Items copied from the paper sheet: name|unit|qty parts|expiry|unit price|note
const sheet = `Alfacalcidol 0.25mcg|strip|10|2028-04|0|
Piperacillin & Tazobactam inj 4.5g|vial|4,6|2028-08|0|
Magnesium sulphate inj 50%|amp|10|2027-11|0|
Epotin inj|vial|16|2027-05|12|
Caspofungin acetate 50mg inj|vial|3|2027-05|0|
Suxamethonium chloride inj 100mg/2ml|amp|4|2027-02|0|
Mixtard|vial|7|2028-10|0|
Biosulin (N)|vial|3|2027-09|0|
Biosulin (R) / Hepatitis B immunoglobulin inj|vial|2|2029-05|0|
Amphotericin B inj|vial|7,1|2028-02|0|
Anti-D immunoglobulin inj|vial|2|2028-08|0|
Actrapid inj|vial|3|2027-02|0|
Vincristine sulphate inj 1mg|vial|6|2027-06|0|
Hepatitis B vaccine|vial|5|2027-11|0|
Ifosfamide inj|vial|4|2028-02|0|
Acetylcysteine inj|amp|3|2028-11|1000|
Olanzapine tablet 5mg|strip|10||0|
Sodium valproate 200mg|strip|6,20|2027-11|0|
Electrodes|pcs|38,51|2027-03|0|
Ketamine hydrochloride inj|vial|2|2027-06|0|
Cabergoline 0.5mg|strip|2,1|2027-12|0|
Testosterone enanthate|amp|3|2031-02|0|
Amikacin sulphate inj 500mg/2ml|vial|11,3|2028-01|0|
Baclofen 10mg|strip|4,3|2027-05|0|
L-Asparaginase 1000 IU inj|vial|1|2027-01|0|
Sodium chloride 3% inj (NS)|bag|3,4|2028-07|0|
Vaseline gauze 10cm x 10cm|pcs|3|2027-02|0|
Peglec|pcs|5|2028-12|0|
Aciclovir eye ointment|tube|7|2027-05|0|
Pregabalin 75mg|strip|37|2027-10|0|`;
const randomPrice = () => (Math.floor(Math.random() * 91) + 10) * 10;
const seed = () => ({
  items: sheet.split('\n').map((r, i) => {
    const [name, unit, q, exp, , note] = r.split('|');
    return { id: i + 1, name, unit, parts: q.split(',').map(Number), exp, price: randomPrice(), low: 3, note };
  }),
  trades: [], log: [], nextId: 31
});

const need = (ok, msg) => { if (!ok) throw new Error(msg); };
const log = (name, text) => db.log.push({ at: new Date().toISOString(), name, text, by: me?.username });
const find = id => { const i = db.items.find(x => x.id === +id); need(i, 'Medicine not found'); return i; };
const whole = n => Number.isInteger(+n) && +n >= 0;

// Batches: each medicine holds [{exp, qty, price}]. price is the cost per unit.
const round = n => Math.round(n * 100) / 100;
const thisMonth = () => today().slice(0, 7);
const byExp = (a, b) => (a.exp || '9999').localeCompare(b.exp || '9999');
function batches(i) {
  if (!i.batches) return total(i) > 0 ? [{ exp: i.exp || '', qty: total(i), price: i.price || 0 }] : [];
  const list = i.batches.map(b => ({ ...b })).sort(byExp);
  // Repair if an old copy of the app changed the quantity without the batches
  let gap = total(i) - list.reduce((n, b) => n + b.qty, 0);
  if (gap > 0) list.length ? list.at(-1).qty += gap : list.push({ exp: i.exp || '', qty: gap, price: i.price || 0 });
  for (const b of list) if (gap < 0) { const n = Math.min(b.qty, -gap); b.qty -= n; gap += n; }
  return list.filter(b => b.qty > 0);
}
const value = i => batches(i).reduce((n, b) => n + b.qty * b.price, 0);
function sync(i) {
  i.batches = i.batches.filter(b => b.qty > 0).sort(byExp);
  const qty = i.batches.reduce((n, b) => n + b.qty, 0);
  i.exp = i.batches[0]?.exp || '';
  if (qty) i.price = round(i.batches.reduce((n, b) => n + b.qty * b.price, 0) / qty);
}
// Add units, joining a batch with the same expiry month
function put(i, add) {
  add.forEach(a => {
    const b = i.batches.find(x => x.exp === a.exp);
    if (!b) return i.batches.push({ ...a });
    b.price = round((b.qty * b.price + a.qty * a.price) / (b.qty + a.qty)); b.qty += a.qty;
  });
}
// Remove units, earliest expiry first
function take(i, qty, expiredToo, pick = 'auto') {
  const ok = i.batches.filter(b => (expiredToo || !b.exp || b.exp >= thisMonth()) && (pick === 'auto' || b.exp === pick)).sort(byExp);
  need(ok.reduce((n, b) => n + b.qty, 0) >= qty, pick === 'auto' ? 'Not enough stock that is in date' : 'Not enough in date stock in that batch');
  const used = [];
  ok.forEach(b => { const n = Math.min(b.qty, qty); if (n) { b.qty -= n; qty -= n; used.push({ exp: b.exp, qty: n, price: b.price }); } });
  return used;
}
// Change the batch that a purchase created
function changeBought(i, t, qty, worth) {
  const b = i.batches.find(x => x.exp === t.exp), change = qty - t.qty;
  if (!b) { // older purchase with no matching batch
    if (change > 0) put(i, [{ exp: t.exp || '', qty: change, price: worth / qty }]); else take(i, -change, true);
    return;
  }
  need(b.qty + change >= 0, 'Cannot reduce: that batch was already sold');
  if (b.qty + change) b.price = Math.max(0, round((b.qty * b.price - t.total + worth) / (b.qty + change)));
  b.qty += change;
}
const soldFrom = (i, t) => t.used || [{ exp: i.batches[0]?.exp ?? i.exp ?? '', qty: t.qty, price: t.cost || i.price || 0 }];

// Batches added with the "Add another batch" button
const extraBatches = d => Object.keys(d).filter(k => /^nq\d+$/.test(k)).map(k => k.slice(2))
  .filter(n => d['nq' + n] || d['ne' + n]).map(n => {
    need(whole(d['nq' + n]) && +d['nq' + n] > 0 && d['ne' + n] && +d['np' + n] >= 0, 'Each new batch needs a quantity, expiry month and price');
    return { exp: d['ne' + n], qty: +d['nq' + n], price: +d['np' + n] };
  });

const actions = {
  clearMarks(d) {
    const list = d.id ? [find(d.id)] : db.items;
    list.filter(i => i.parts.length > 1).forEach(i => {
      log(i.name, `Cleared + and - marks (${i.parts.join(' ')}), total stays ${total(i)}`);
      i.parts = [total(i)];
    });
  },
  saveItem(d) {
    need(d.name?.trim(), 'Enter the medicine name');
    need(whole(d.low), 'Low limit cannot be negative');
    const v = { name: d.name.trim(), unit: d.unit, low: +d.low, note: d.note };
    if (!d.id) {
      need(whole(d.total), 'Quantity must be a whole number, 0 or more');
      need(+d.price >= 0, 'Price cannot be negative');
      need(!+d.total || d.exp, 'Enter the expiry month');
      const last = db.items.length + 1, no = d.no ? +d.no : last;
      need(Number.isInteger(no) && no >= 1 && no <= last, `Number must be from 1 to ${last}`);
      const item = { id: db.nextId++, ...v, exp: d.exp, price: +d.price, batches: [] };
      put(item, [...(+d.total ? [{ exp: d.exp, qty: +d.total, price: +d.price }] : []), ...extraBatches(d)]);
      const qty = item.batches.reduce((n, b) => n + b.qty, 0);
      item.parts = [qty]; sync(item);
      db.items.splice(no - 1, 0, item);
      return log(v.name, `Added new medicine at number ${no}, quantity ${qty}`);
    }
    const i = find(d.id), old = total(i), oldPrice = i.price;
    i.batches = batches(i);
    const changes = Object.keys(v).filter(k => String(i[k]) !== String(v[k])).map(k => `${k}: "${i[k]}" → "${v[k]}"`);
    // Apply only what was changed on the form, so a sale made meanwhile is kept
    const edits = [];
    JSON.parse(d.was).forEach((w, k) => {
      const qty = +d['bq' + k], exp = d['be' + k], price = +d['bp' + k];
      need(whole(qty) && price >= 0, 'Quantity and price cannot be negative');
      let b = i.batches.find(x => x.exp === w.exp);
      if (!b) i.batches.push(b = { exp: w.exp, qty: 0, price: w.price });
      need(b.qty + qty - w.qty >= 0, 'That batch was sold meanwhile. Open it again.');
      b.qty += qty - w.qty;
      if (qty !== w.qty || exp !== w.exp || price !== w.price) edits.push(`batch ${month(w.exp) || 'no date'}: ${w.qty} at ${w.price} → ${qty} at ${price}, expiry ${month(exp) || 'none'}`);
      edits.moved ||= [];
      edits.moved.push([b, exp, price !== w.price ? price : b.price]);
    });
    (edits.moved || []).forEach(([b, exp, price]) => Object.assign(b, { exp, price }));
    extraBatches(d).forEach(b => { i.batches.push(b); edits.push(`new batch ${month(b.exp)}: ${b.qty} at ${b.price}`); });
    const merged = i.batches; i.batches = []; put(i, merged.filter(b => b.qty > 0));
    const now = i.batches.reduce((n, b) => n + b.qty, 0), diff = now - old;
    changes.push(...edits);
    if (diff) { i.parts.push(diff); changes.push(`quantity ${diff > 0 ? '+' : ''}${diff}, total ${old} → ${now}`); }
    i.price = oldPrice;
    const from = db.items.indexOf(i) + 1, to = d.no ? +d.no : from;
    need(Number.isInteger(to) && to >= 1 && to <= db.items.length, `Number must be from 1 to ${db.items.length}`);
    if (to !== from) { db.items.splice(to - 1, 0, ...db.items.splice(from - 1, 1)); changes.push(`number ${from} → ${to}`); }
    Object.assign(i, v); sync(i);
    if (changes.length) log(i.name, 'Edited ' + changes.join('; '));
  },
  deleteItem(d) {
    const i = find(d.id);
    db.items = db.items.filter(x => x !== i);
    log(i.name, `Deleted (quantity was ${total(i)})`);
  },
  trade(d) {
    const i = find(d.itemId), qty = +d.qty, price = +d.price, buy = d.kind === 'buy', old = total(i);
    need(Number.isInteger(qty) && qty > 0, 'Quantity must be 1 or more');
    need(d.price !== '' && price >= 0, 'Enter the price per unit');
    need(d.party?.trim(), buy ? 'Enter the supplier' : 'Enter the customer');
    need(buy || d.seller?.trim(), 'Enter who sold it');
    need(buy || qty <= old, `Only ${old} in stock`);
    need(!buy || d.exp, 'Enter the expiry month of this batch');
    const prevPrice = i.price || 0;
    i.batches = batches(i);
    let used, cost;
    if (buy) put(i, [{ exp: d.exp, qty, price }]);
    else { used = take(i, qty, false, d.batch); cost = round(used.reduce((n, u) => n + u.qty * u.price, 0) / qty); }
    i.parts.push(buy ? qty : -qty); sync(i);
    db.trades.push({ id: db.nextId++, kind: buy ? 'buy' : 'sell', itemId: i.id, name: i.name, qty, price, total: qty * price,
      party: d.party.trim(), seller: d.seller?.trim() || '', date: d.date, exp: d.exp || '', ...(buy ? { prevPrice } : { cost, used, picked: d.batch || 'auto' }) });
    log(i.name, `${buy ? 'Bought from' : 'Sold to'} ${d.party}${buy ? '' : ' by ' + d.seller}: ${buy ? '+' : '-'}${qty} at ${price}, total ${old} → ${total(i)}${i.price !== prevPrice ? `, unit price ${prevPrice} → ${i.price}` : ''}`);
  },
  editTrade(d) {
    const t = db.trades.find(x => x.id === +d.id); need(t, 'Record not found');
    const i = find(t.itemId), buy = t.kind === 'buy', qty = +d.qty, price = +d.price, have = total(i);
    need(Number.isInteger(qty) && qty > 0, 'Quantity must be 1 or more');
    need(d.price !== '' && price >= 0, 'Enter the price per unit');
    need(d.party?.trim(), buy ? 'Enter the supplier' : 'Enter the customer');
    need(buy || d.seller?.trim(), 'Enter who sold it');
    const change = buy ? qty - t.qty : t.qty - qty, left = have + change, before = i.price;
    need(left >= 0, buy ? 'Cannot reduce: that stock was already sold' : `Only ${have + t.qty} available`);
    i.batches = batches(i);
    if (buy) changeBought(i, t, qty, qty * price);
    else {
      const from = soldFrom(i, t).map(u => ({ ...u }));
      let back = t.qty - qty;
      if (back > 0) { // return the latest-dated units first
        for (let k = from.length - 1; k >= 0 && back; k--) { const n = Math.min(from[k].qty, back); from[k].qty -= n; back -= n; put(i, [{ ...from[k], qty: n }]); }
      } else if (back < 0) from.push(...take(i, -back, false, t.picked));
      t.used = from.filter(u => u.qty);
      t.cost = round(t.used.reduce((n, u) => n + u.qty * u.price, 0) / qty);
    }
    if (change) i.parts.push(change);
    sync(i);
    const was = `${t.qty} at ${t.price}`;
    Object.assign(t, { qty, price, total: qty * price, party: d.party.trim(), seller: d.seller?.trim() || '', date: d.date });
    log(i.name, `Edited ${t.kind} (${t.party}): ${was} → ${qty} at ${price}, stock ${have} → ${left}${i.price !== before ? `, unit price ${before} → ${i.price}` : ''}`);
  },
  undo(d) {
    const t = db.trades.find(x => x.id === +d.id); need(t, 'Record not found');
    const i = find(t.itemId), change = t.kind === 'buy' ? -t.qty : t.qty;
    need(total(i) + change >= 0, 'Cannot undo: that stock was already sold');
    i.batches = batches(i);
    if (t.kind === 'sell') put(i, soldFrom(i, t));
    else changeBought(i, t, 0, 0);
    i.parts.push(change); sync(i);
    db.trades = db.trades.filter(x => x !== t);
    log(i.name, `Deleted ${t.kind} of ${t.qty} (${t.party}), total now ${total(i)}`);
  }
};


// Every report figure, for both the panels and the Summary file
function stats() {
  const inDates = t => (!from || t.date >= from) && (!to || t.date <= to);
  const list = k => db.trades.filter(t => t.kind === k && inDates(t));
  const sum = (a, f) => a.reduce((n, x) => n + f(x), 0);
  const sold = list('sell'), sales = sum(sold, t => t.total), purchases = sum(list('buy'), t => t.total);
  let cogs = 0, estimated = 0;
  const top = new Map();
  sold.forEach(t => {
    // Older sales have no saved cost: use the current unit price
    const unit = t.cost || db.items.find(i => i.id === t.itemId)?.price || 0;
    if (!t.cost) estimated++;
    cogs += unit * t.qty;
    const m = top.get(t.itemId) || { name: t.name, qty: 0, sales: 0, profit: 0 };
    m.qty += t.qty; m.sales += t.total; m.profit += t.total - unit * t.qty;
    top.set(t.itemId, m);
  });
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 3);
  const soon = d.toLocaleDateString('en-CA').slice(0, 7);
  return { sales, cogs, profit: sales - cogs, margin: sales ? (sales - cogs) / sales * 100 : 0, estimated,
    purchases, cash: sales - purchases, stock: sum(db.items, value),
    expiring: sum(db.items.flatMap(batches).filter(b => b.exp && b.exp <= soon), b => b.qty * b.price),
    low: db.items.filter(i => total(i) <= i.low).length,
    top: [...top.values()].sort((a, b) => b.sales - a.sales).slice(0, 5) };
}

function panels() {
  const s = stats();
  const line = (label, value, cls = '') => `<div class="line ${cls}"><span>${label}</span><b>${value}</b></div>`;
  const sign = n => n < 0 ? 'minus' : 'plus';
  const panel = (cls, title, note, body) => `<section class="panel ${cls}"><h3>${title}<em>${note}</em></h3>${body}</section>`;
  const period = from || to ? 'selected dates' : 'all dates';
  return `<div class="panels">` +
    panel('profit', 'Sales and profit', period,
      line('Total sales', money(s.sales)) + line('Cost of goods sold', money(s.cogs)) +
      line('Net profit from sales', money(s.profit), 'key ' + sign(s.profit)) + line('Profit margin', s.margin.toFixed(1) + '%') +
      (s.estimated ? `<p>Cost is estimated for ${s.estimated} sale(s).</p>` : '')) +
    (window.me?.role !== 'admin' ? '' :
    panel('purchases', 'Purchases', period,
      line('Total purchases', money(s.purchases), 'key') + line('Cash flow (sales − purchases)', money(s.cash), sign(s.cash))) +
    panel('stock', 'Stock', 'today',
      line('Value of remaining stock', money(s.stock), 'key') + line('Expired and expiring (3 months)', money(s.expiring), s.expiring ? 'minus' : '') +
      line('Low stock medicines', s.low))) +
    panel('top', 'Top sellers', period, s.top.length
      ? '<ol>' + s.top.map(m => `<li><span>${esc(m.name)}<i>${m.qty} sold · profit ${money(m.profit)}</i></span><b>${money(m.sales)}</b></li>`).join('') + '</ol>'
      : '<p>No sales in this period.</p>') +
    `</div>`;
}

// Title and subtitle: merged across the table, centred, with room to breathe
function titleBox(ws, last) {
  [[1, 34, 18], [2, 22, 12]].forEach(([n, height, size]) => {
    ws.mergeCells(`A${n}:${last}${n}`);
    ws.getRow(n).height = height;
    const c = ws.getCell(`A${n}`);
    c.alignment = { horizontal: 'center', vertical: 'middle' };
    c.font = { bold: n === 1, size };
  });
}

async function excel(period = 'stock') {
  const wb = new ExcelJS.Workbook(); if (period !== 'stock') summary(wb, period);
  const ws = wb.addWorksheet('Inventory', { pageSetup: { fitToPage: true, fitToHeight: 0, paperSize: 9 } });
  ws.addRows([['JEMAL INVENTORY'], ['Annual inventory'], ['No', 'Medicine', 'Unit', 'Qty', 'Total Qty', 'Exp Date', 'Unit Price', 'Total Price']]);
  db.items.forEach((i, n) => {
    const r = n + 4, qty = i.parts.map((p, k) => k && p > 0 ? '+' + p : p).join(' ');
    ws.addRow([n + 1, i.name, i.unit, qty, total(i), i.exp ? i.exp.slice(5) + '/' + i.exp.slice(2, 4) : '',
      i.price || null, i.price ? { formula: `E${r}*G${r}`, result: total(i) * i.price } : null]);
  });
  [6, 44, 8, 14, 10, 10, 11, 13].forEach((w, k) => ws.getColumn(k + 1).width = w);
  titleBox(ws, 'H');
  ws.eachRow((row, n) => { if (n > 2) row.eachCell({ includeEmpty: true }, c => {
    c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    if (n === 3) c.font = { bold: true };
  }); });
  const stockValue = db.items.reduce((sum, i) => sum + total(i) * (i.price || 0), 0);
  ws.addRow([]);
  const quantity = db.items.reduce((sum, i) => sum + total(i), 0);
  const row = ws.addRow([null, `Total inventory (${db.items.length} medicines)`, null, null, quantity, null, 'Total value', stockValue]);
  ['B', 'E', 'G', 'H'].forEach(c => row.getCell(c).font = { bold: true });
  row.getCell('H').numFmt = '#,##0.##';
  await saveFile('jemal-inventory.xlsx', await wb.xlsx.writeBuffer());
}

let db, tab = 'Inventory', query = '', sort = 'no', from = '', to = '', submit;
const $ = s => document.querySelector(s);
const esc = v => String(v ?? '').replace(/[&<>"]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const total = i => i.parts.reduce((a, b) => a + b, 0);
const money = n => n.toLocaleString(undefined, { maximumFractionDigits: 2 });
const today = () => new Date().toLocaleDateString('en-CA');
const month = d => d ? d.slice(5) + '/' + d.slice(2, 4) : '';

const KEY = 'hayat-db';
function send(data) {
  const before = JSON.stringify(db);
  try { actions[data.type](data); localStorage.setItem(KEY, JSON.stringify(db)); }
  catch (e) { db = JSON.parse(before); return Promise.reject(e); }
  render(); return Promise.resolve();
}
async function saveFile(filename, data) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([data])); a.download = filename; a.click();
}
const field = (label, name, value = '', type = 'text', extra = '') =>
  `<label>${label}<input name="${name}" type="${type}" value="${esc(value)}" ${extra}></label>`;
function open(title, html, onSave) {
  $('#form h2').textContent = title; $('#fields').innerHTML = html; $('#error').textContent = '';
  submit = onSave; $('dialog').showModal();
}
$('#form').onsubmit = async e => {
  e.preventDefault();
  try { await submit(Object.fromEntries(new FormData(e.target))); $('dialog').close(); }
  catch (err) { $('#error').textContent = err.message; }
};
$('#cancel').onclick = () => $('dialog').close();

function batchOptions(id) {
  const i = db.items.find(x => x.id === +id), no = db.items.indexOf(i) + 1;
  return '<option value="auto">Earliest expiry first</option>' + (i ? batches(i) : []).map((b, k) => {
    const old = b.exp && b.exp < thisMonth();
    return `<option value="${b.exp}" ${old ? 'disabled' : ''}>${no}${String.fromCharCode(97 + k)}: Exp ${month(b.exp) || 'no date'}, ${b.qty} left${old ? ' (expired)' : ''}</option>`;
  }).join('');
}
let extra = 0;
function addBatch(button) {
  const n = extra++;
  button.insertAdjacentHTML('beforebegin', field('New batch quantity', 'nq' + n, '', 'number', 'min="1"') +
    field('New batch expiry', 'ne' + n, '', 'month') + field('New batch unit price', 'np' + n, '', 'number', 'min="0" step="any"'));
}
const moreButton = '<button type="button" class="plain" onclick="addBatch(this)">+ Add another batch</button>';
function batchFields(i) {
  const list = batches(i);
  return `<input type="hidden" name="was" value="${esc(JSON.stringify(list))}">` +
    list.map((b, k) => field(`Batch ${k + 1} quantity`, 'bq' + k, b.qty, 'number', 'min="0" required') +
      field(`Batch ${k + 1} expiry`, 'be' + k, b.exp, 'month') + field(`Batch ${k + 1} unit price`, 'bp' + k, b.price, 'number', 'min="0" step="any" required')).join('');
}
function editItem(id) {
  extra = 0;
  const i = db.items.find(x => x.id === id) || { name: '', unit: 'vial', parts: [], price: 0, low: 3 };
  open(id ? 'Edit medicine' : 'Add medicine',
    field(`Number (1 to ${db.items.length + (id ? 0 : 1)})`, 'no', id ? db.items.indexOf(i) + 1 : db.items.length + 1, 'number', `min="1" max="${db.items.length + (id ? 0 : 1)}" step="1" required`) +
    field('Medicine', 'name', i.name, 'text', 'required') + field('Unit', 'unit', i.unit) +
    (id ? batchFields(i) : field('Total quantity', 'total', 0, 'number', 'min="0" required') +
      field('Expiry month', 'exp', '', 'month') + field('Unit price', 'price', 0, 'number', 'min="0" step="any"')) + moreButton +
    field('Low stock limit', 'low', i.low, 'number', 'min="0"') + field('Note', 'note', i.note),
    d => send({ ...d, type: 'saveItem', id }));
}
function trade(kind, id) {
  const buy = kind === 'buy';
  const options = db.items.map(i => `<option value="${i.id}" ${i.id === id ? 'selected' : ''}>${esc(i.name)} (${total(i)} in stock)</option>`).join('');
  open(buy ? 'Buy medicine' : 'Sell medicine',
    `<label>Medicine<select name="itemId"${buy ? '' : ` onchange="$('[name=batch]').innerHTML=batchOptions(this.value)"`}>${options}</select></label>` +
    (buy ? '' : `<label>Batch<select name="batch">${batchOptions(id || db.items[0]?.id)}</select></label>`) +
    (buy ? field('Bought from (supplier)', 'party', '', 'text', 'required')
      : field('Sold by', 'seller', '', 'text', 'required') + field('Sold to (customer)', 'party', '', 'text', 'required')) +
    field('Quantity', 'qty', '', 'number', 'min="1" required') +
    field('Price per unit', 'price', '', 'number', 'min="0" step="any" required') +
    (buy ? field('Expiry month of this batch', 'exp', '', 'month', 'required') : '') +
    field('Date', 'date', today(), 'date', 'required'),
    d => send({ ...d, type: 'trade', kind }));
}
function editTrade(id) {
  const t = db.trades.find(x => x.id === id), buy = t.kind === 'buy';
  open(`Edit ${buy ? 'purchase' : 'sale'}: ${t.name}`,
    (buy ? field('Bought from (supplier)', 'party', t.party, 'text', 'required')
      : field('Sold by', 'seller', t.seller, 'text', 'required') + field('Sold to (customer)', 'party', t.party, 'text', 'required')) +
    field('Quantity', 'qty', t.qty, 'number', 'min="1" required') +
    field('Price per unit', 'price', t.price, 'number', 'min="0" step="any" required') +
    field('Date', 'date', t.date, 'date', 'required'),
    d => send({ ...d, type: 'editTrade', id }));
}
function act(type, id, question) { open(question, '', () => send({ type, id })); }
const mark = p => `<span class="${p > 0 ? 'plus' : 'minus'}">${p > 0 ? '+' : ''}${p}</span>`;
const head = cols => '<tr>' + cols.map(c => `<th>${c}</th>`).join('') + '</tr>';
function rows() {
  const match = x => x.name.toLowerCase().includes(query.toLowerCase());
  if (tab === 'Inventory') {
    const now = today().slice(0, 7), d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 3);
    const soon = d.toLocaleDateString('en-CA').slice(0, 7);
    const list = db.items.map((i, n) => ({ ...i, no: n + 1 })).filter(match);
    const updated = new Map();
    db.log.forEach(l => {
      if (!updated.has(l.name) || l.at > updated.get(l.name)) updated.set(l.name, l.at);
    });
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'qty') list.sort((a, b) => total(a) - total(b));
    if (sort === 'exp') list.sort((a, b) => (a.exp || '9999').localeCompare(b.exp || '9999'));
    if (sort === 'updated') list.sort((a, b) =>
      (updated.get(b.name) || '').localeCompare(updated.get(a.name) || '') || a.no - b.no);
    return head(['No', 'Medicine', 'Unit', 'Qty', 'Total Qty', 'Exp Date', 'Unit Price', 'Total Price', 'Actions']) + list.map(i =>
      `<tr class="${!i.exp ? '' : i.exp < now ? 'expired' : i.exp <= soon ? 'soon' : ''}"><td>${i.no}</td><td>${esc(i.name)}<small>${esc(i.note)}</small>${batches(i).length > 1 ? batches(i).map((b, k) => `<small class="batch"><b>${i.no}${String.fromCharCode(97 + k)}</b> Exp ${month(b.exp) || 'no date'}, ${b.qty} at ${money(b.price)}${b.exp && b.exp < now ? ' (expired)' : ''}</small>`).join('') : ''}</td><td>${esc(i.unit)}</td>
      <td class="num">${i.parts.map((p, k) => k ? mark(p) : p).join(' ')}</td><td class="num ${total(i) <= i.low ? 'low' : ''}">${total(i)}</td>
      <td>${month(i.exp)}</td><td>${i.price ? money(i.price) : ''}</td><td>${i.price ? money(value(i)) : ''}</td>
      <td><details class="menu"><summary aria-label="Actions">☰</summary><div class="drop">
      <button class="buy" onclick="trade('buy',${i.id})">🛒 Buy</button> <button class="sell" onclick="trade('sell',${i.id})">💰 Sell</button>
      <button class="plain wide" onclick="act('clearMarks',${i.id},'Clear the + and - for this medicine?')">🧹 Clear + and -</button> <button class="plain" aria-label="Edit" title="Edit" onclick="editItem(${i.id})">✏️ Edit</button> <button class="plain" aria-label="Delete" title="Delete" onclick="act('deleteItem',${i.id},'Delete this medicine?')">🗑️ Delete</button></div></details></td></tr>`).join('');
  }
  if (tab === 'History') return head(['Date and time', 'Medicine', 'Change']) + db.log.filter(l => match(l) && recent(new Date(l.at).toLocaleDateString('en-CA'))).reverse()
    .map(l => `<tr><td>${new Date(l.at).toLocaleString()}</td><td>${esc(l.name)}${l.by ? ` <span class="tag">${esc(l.by)}</span>` : ''}</td><td>${esc(l.text).replace(/(^|\s)([+-]\d+)/g, (m, gap, n) => gap + mark(+n))}</td></tr>`).join('');
  const list = db.trades.filter(t => tab === 'Reports' ? (window.me?.role === 'admin' || t.kind !== 'buy') && (!from || t.date >= from) && (!to || t.date <= to) : t.kind === tab.toLowerCase() && match(t) && recent(t.date)).reverse();
  return head(['Date', 'Type', 'Medicine', 'Supplier / Customer', 'Sold by', 'Qty', 'Price', 'Total', '']) + list.map(t =>
    `<tr><td>${esc(t.date)}</td><td class="${t.kind === 'buy' ? 'plus' : 'minus'}">${t.kind}</td><td>${esc(t.name)}</td><td>${esc(t.party)}</td><td>${esc(t.seller)}</td><td>${mark(t.kind === 'buy' ? t.qty : -t.qty)}</td><td>${money(t.price)}</td><td>${money(t.total)}</td>
    <td><details class="menu"><summary aria-label="Actions">☰</summary><div class="drop">
    <button class="plain" aria-label="Edit" onclick="editTrade(${t.id})">✏️ Edit</button> <button class="plain" aria-label="Delete" onclick="act('undo',${t.id},'Delete this record and reverse its stock?')">🗑️ Delete</button></div></details></td></tr>`).join('');
}
function tools() {
  if (tab === 'Reports') {
    const date = (label, name, value) => `<label class="date">${label}<input type="date" value="${value}" onchange="${name}=this.value;render()"></label>`;
    return date('From', 'from', from) + date('To', 'to', to) + panels();
  }
  const add = { Inventory: `<button onclick="editItem()">Add medicine</button>`, Buy: `<button class="buy" onclick="trade('buy')">New purchase</button>`, Sell: `<button class="sell" onclick="trade('sell')">New sale</button>` }[tab] || '';
  const order = tab === 'Inventory' ? `<select onchange="sort=this.value;render()">${[['no', 'Sheet order'], ['name', 'By name'], ['qty', 'Lowest quantity'], ['exp', 'Earliest expiry'], ['updated', 'Recently updated']]
    .map(([v, l]) => `<option value="${v}" ${v === sort ? 'selected' : ''}>${l}</option>`).join('')}</select>` : '';
  const chips = ['History', 'Buy', 'Sell'].includes(tab) ? ['Today', 'Week', 'Month', 'All'].map(p => `<button class="${p === period ? '' : 'plain'}" onclick="period='${p}';render()">${p}</button>`).join('') : '';
  return `${chips}${add}<input type="search" placeholder="Search medicine" value="${esc(query)}" oninput="query=this.value;$('#table').innerHTML=rows()">${order}`;
}
function render() {
  $('nav').innerHTML = ['Inventory', 'Buy', 'Sell', 'History', 'Reports'].map(t =>
    `<button class="${t === tab ? 'on' : ''}" onclick="tab='${t}';query='';render()">${t}</button>`).join('');
  $('#tools').innerHTML = tools(); $('#table').className = tab.toLowerCase(); $('#table').innerHTML = rows();
}
$('#excel').onclick = () => open('Export to Excel', `<select name="p">${['Stock', 'Today', 'Week', 'Month', 'All'].map(p => `<option value="${p.toLowerCase()}">${p === 'All' ? 'All time' : p}</option>`).join('')}</select>`, d => excel(d.p))
// .catch(e => open('Excel export failed', esc(e.message), () => {}));
$('#backup').onclick = () => saveFile('jemal-inventory-backup.json', JSON.stringify(db)).catch(() => {});
$('#restore').onchange = async e => {
  const text = await e.target.files[0].text(); e.target.value = '';
  open('Replace all data with this backup?', '', async () => {
    const d = JSON.parse(text);
    if (!Array.isArray(d.items) || !Array.isArray(d.trades) || !Array.isArray(d.log)) throw new Error('This is not a Jemal inventory backup file');
    await push(() => { db = d; });
  });
};
db = { items: [], trades: [], log: [], nextId: 1 };
render();

// Show the open menu on top of the table, next to its burger button
const closeMenus = keep => document.querySelectorAll('.menu[open]').forEach(m => { if (m !== keep) m.open = false; });
document.addEventListener('toggle', e => {
  const m = e.target;
  if (!m.matches('.menu') || !m.open) return;
  closeMenus(m);
  const at = m.querySelector('summary').getBoundingClientRect(), drop = m.querySelector('.drop');
  const below = at.bottom + drop.offsetHeight <= innerHeight;
  drop.style.top = Math.max(4, below ? at.bottom : at.top - drop.offsetHeight) + 'px';
  drop.style.left = Math.max(4, Math.min(at.right - drop.offsetWidth, innerWidth - drop.offsetWidth - 4)) + 'px';
}, true);
document.addEventListener('click', e => closeMenus(e.target.closest('button') ? null : e.target.closest('.menu')));
document.addEventListener('scroll', () => closeMenus(), true);

// Label each cell with its column name, for the card layout on phones
new MutationObserver(() => {
  const names = [...document.querySelectorAll('#table th')].map(th => th.textContent);
  document.querySelectorAll('#table tr').forEach(tr => [...tr.cells].forEach((td, i) => {
    if (td.tagName === 'TD') td.dataset.label = names[i];
  }));
}).observe($('#table'), { childList: true, subtree: true });
render();

// Remove the "Check ..." reminders, including ones already saved on this phone
db.items.forEach(i => { if (/^Check\b/.test(i.note || '')) i.note = ''; });
render();
