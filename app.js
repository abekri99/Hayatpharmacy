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

// Batches: each medicine holds [{exp, qty, price, n1}] in the order they were bought. price is the cost per unit.
// With one batch its note is the medicine's Note. With two or more, every batch has its own (n1).
const notes = a => ({ n1: (a || '').trim(), n2: '' });
const notesOf = b => ({ n1: b.n1 || '', n2: b.n2 || '' });
const noteText = b => [b.n1, b.n2].filter(Boolean).join(' · ');
const batchText = b => `Exp ${month(b.exp) || 'no date'}${noteText(b) ? ` (${noteText(b)})` : ''}`;
// Two lots with the same expiry share one batch, so keep the notes of both
// The sell price is kept where the note was (note / n1). Older text notes are kept but not used as a price
const sellPrice = v => { const t = String(v ?? '').replace(/,/g, '').trim(); return /^\d+(\.\d+)?$/.test(t) && +t > 0 ? +t : null; };
const sellOf = (i, b) => sellPrice(i.batches?.length > 1 ? noteText(b) : joinNotes(i.note, noteText(b)));
const setPrice = used => used?.length && used.every(u => u.sell != null) ? round(used.reduce((n, u) => n + u.qty * u.sell, 0) / used.reduce((n, u) => n + u.qty, 0)) : null;
// When two sell prices meet, the newest one wins
const joinNotes = (a, b) => sellPrice(a) !== null && sellPrice(b) !== null ? b.trim() : [...new Set([a, b].flatMap(x => (x || '').split('; ')).filter(Boolean))].join('; ');
const round = n => Math.round(n * 100) / 100;
const thisMonth = () => today().slice(0, 7);
const byExp = (a, b) => (a.exp || '9999').localeCompare(b.exp || '9999');
function batches(i) {
  if (!i.batches) return total(i) > 0 ? [{ exp: i.exp || '', qty: total(i), price: i.price || 0 }] : [];
  const list = i.batches.map(b => ({ ...b }));
  // Repair if an old copy of the app changed the quantity without the batches
  let gap = total(i) - list.reduce((n, b) => n + b.qty, 0);
  if (gap > 0) list.length ? list.at(-1).qty += gap : list.push({ exp: i.exp || '', qty: gap, price: i.price || 0 });
  for (const b of list) if (gap < 0) { const n = Math.min(b.qty, -gap); b.qty -= n; gap += n; }
  const left = list.filter(b => b.qty > 0);
  if (left.length > 1 && i.note) Object.assign(left[0], { n1: joinNotes(i.note, noteText(left[0])), n2: '' });
  return left;
}
// Move the note to where it belongs after the number of batches changes
function tidy(i) {
  const [first] = i.batches;
  if (i.batches.length > 1) {
    if (i.note) { Object.assign(first, { n1: joinNotes(i.note, noteText(first)), n2: '' }); i.note = ''; }
  } else if (first && noteText(first)) { i.note = joinNotes(i.note, noteText(first)); first.n1 = first.n2 = ''; }
}
const noteTag = b => noteText(b) ? `<span class="bn">${esc(noteText(b))}</span>` : '';
const batchHtml = b => `Exp ${month(b.exp) || 'no date'}${noteText(b) ? ` (${noteTag(b)})` : ''}`;
const itemNote = i => { const list = batches(i); return list.length > 1 ? '' : joinNotes(i.note, list[0] ? noteText(list[0]) : ''); };
const value = i => batches(i).reduce((n, b) => n + b.qty * b.price, 0);
function sync(i) {
  i.batches = i.batches.filter(b => b.qty > 0);
  tidy(i);
  const qty = i.batches.reduce((n, b) => n + b.qty, 0);
  i.exp = [...i.batches].sort(byExp)[0]?.exp || '';
  if (qty) i.price = round(i.batches.reduce((n, b) => n + b.qty * b.price, 0) / qty);
}
// Add units, joining a batch with the same expiry month
function put(i, add, returned) {
  add.forEach(a => {
    const b = i.batches.find(x => x.exp === a.exp);
    if (!b) return i.batches.push({ ...a });
    b.price = round((b.qty * b.price + a.qty * a.price) / (b.qty + a.qty)); b.qty += a.qty;
    if (!returned) Object.assign(b, { n1: joinNotes(b.n1, a.n1), n2: joinNotes(b.n2, a.n2) });
  });
}
// Remove units, earliest expiry first
function take(i, qty, expiredToo, pick = 'auto') {
  const ok = i.batches.filter(b => (expiredToo || !b.exp || b.exp >= thisMonth()) && (pick === 'auto' || b.exp === pick)).sort(byExp);
  need(ok.reduce((n, b) => n + b.qty, 0) >= qty, pick === 'auto' ? 'Not enough stock that is in date' : 'Not enough in date stock in that batch');
  const used = [];
  ok.forEach(b => { const n = Math.min(b.qty, qty); if (n) { b.qty -= n; qty -= n; used.push({ exp: b.exp, qty: n, price: b.price, sell: sellOf(i, b), ...notesOf(b) }); } });
  return used;
}
// Change the batch that a purchase created
function changeBought(i, t, qty, worth) {
  const b = i.batches.find(x => x.exp === t.exp), change = qty - t.qty;
  if (!b) { // older purchase with no matching batch
    if (change > 0) put(i, [{ exp: t.exp || '', qty: change, price: worth / qty, ...notesOf(t) }]); else take(i, -change, true);
    return;
  }
  need(b.qty + change >= 0, 'Cannot reduce: that batch was already sold');
  if (b.qty + change) b.price = Math.max(0, round((b.qty * b.price - t.total + worth) / (b.qty + change)));
  b.qty += change;
}
const soldFrom = (i, t) => t.used || [{ exp: i.exp || '', qty: t.qty, price: t.cost || i.price || 0 }];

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
      put(item, +d.total ? [{ exp: d.exp, qty: +d.total, price: +d.price }] : []);
      const qty = item.batches.reduce((n, b) => n + b.qty, 0);
      item.parts = [qty]; sync(item);
      db.items.splice(no - 1, 0, item);
      return log(v.name, `Added new medicine at number ${no}, quantity ${qty}`);
    }
    const i = find(d.id), old = total(i), oldPrice = i.price;
    i.batches = batches(i); tidy(i);
    v.note ??= i.note; // with several batches the form has no medicine Note
    const changes = Object.keys(v).filter(k => String(i[k]) !== String(v[k])).map(k => `${k === 'note' ? 'sell price' : k}: "${i[k]}" → "${v[k]}"`);
    // Apply only what was changed on the form, so a sale made meanwhile is kept
    const edits = [];
    JSON.parse(d.was).forEach((w, k) => {
      const qty = +d['bq' + k], exp = d['be' + k], price = +d['bp' + k];
      need(whole(qty) && price >= 0, 'Quantity and price cannot be negative');
      let b = i.batches.find(x => x.exp === w.exp);
      if (!b) i.batches.push(b = { exp: w.exp, qty: 0, price: w.price });
      need(b.qty + qty - w.qty >= 0, 'That batch was sold meanwhile. Open it again.');
      b.qty += qty - w.qty;
      const old = notesOf(w), typed = notes(d['bx' + k]);
      const renoted = d['bx' + k] !== undefined && typed.n1 !== noteText(old);
      if (renoted) edits.push(`batch ${month(w.exp) || 'no date'} sell price: "${noteText(old)}" → "${noteText(typed)}"`);
      if (qty !== w.qty || exp !== w.exp || price !== w.price) edits.push(`batch ${month(w.exp) || 'no date'}: ${w.qty} at ${w.price} → ${qty} at ${price}, expiry ${month(exp) || 'none'}`);
      edits.moved ||= [];
      edits.moved.push([b, exp, price !== w.price ? price : b.price, renoted ? typed : {}]);
    });
    (edits.moved || []).forEach(([b, exp, price, typed]) => Object.assign(b, { exp, price }, typed));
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
    need(d.itemId, 'Search and choose the medicine');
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
    need(buy || d.batch !== 'choose', 'Choose which batch you are selling');
    if (buy) put(i, [{ exp: d.exp, qty, price, ...notes(d.n1, d.n2) }]);
    else { used = take(i, qty, false, d.batch); cost = round(used.reduce((n, u) => n + u.qty * u.price, 0) / qty); }
    i.parts.push(buy ? qty : -qty); sync(i);
    db.trades.push({ id: db.nextId++, kind: buy ? 'buy' : 'sell', itemId: i.id, name: i.name, qty, price, total: qty * price,
      party: d.party.trim(), seller: d.seller?.trim() || '', date: d.date, exp: d.exp || '', ...(buy ? { prevPrice, ...notes(d.n1, d.n2) } : { cost, used, picked: d.batch ?? 'auto' }) });
    log(i.name, `${buy ? 'Bought from' : 'Sold to'} ${d.party}${buy ? '' : ' by ' + d.seller}: ${buy ? '+' : '-'}${qty} at ${price}, total ${old} → ${total(i)}${buy ? '' : `, from batch ${used.map(u => `${batchText(u)} ×${u.qty}`).join(', ')}`}${i.price !== prevPrice ? `, buy price ${prevPrice} → ${i.price}` : ''}`);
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
        for (let k = from.length - 1; k >= 0 && back; k--) { const n = Math.min(from[k].qty, back); from[k].qty -= n; back -= n; put(i, [{ ...from[k], qty: n }], true); }
      } else if (back < 0) from.push(...take(i, -back, false, t.picked));
      t.used = from.filter(u => u.qty);
      t.cost = round(t.used.reduce((n, u) => n + u.qty * u.price, 0) / qty);
    }
    if (change) i.parts.push(change);
    sync(i);
    const was = `${t.qty} at ${t.price}`;
    Object.assign(t, { qty, price, total: qty * price, party: d.party.trim(), seller: d.seller?.trim() || '', date: d.date });
    log(i.name, `Edited ${t.kind} (${t.party}): ${was} → ${qty} at ${price}, stock ${have} → ${left}${i.price !== before ? `, buy price ${before} → ${i.price}` : ''}`);
  },
  // Several medicines sold together: every line is saved, or none
  sale(d) {
    JSON.parse(d.lines).forEach(line => actions.trade({ ...d, ...line, kind: 'sell' }));
  },
  // Several medicines bought together, new ones included: every line is saved, or none
  purchase(d) {
    JSON.parse(d.lines).forEach(line => {
      let { itemId } = line;
      if (line.isNew) {
        const name = (line.newname || '').trim();
        need(!db.items.some(i => i.name.toLowerCase() === name.toLowerCase()), `${name} is already in your list or in this purchase`);
        actions.saveItem({ name, unit: line.unit, low: line.low, note: line.note, total: 0, price: 0, exp: '' });
        itemId = db.nextId - 1;
      }
      need(itemId, 'Search and choose the medicine');
      actions.trade({ ...d, ...line, itemId, n1: line.batchnote, kind: 'buy' });
    });
  },
  undo(d) {
    const t = db.trades.find(x => x.id === +d.id); need(t, 'Record not found');
    const i = find(t.itemId), change = t.kind === 'buy' ? -t.qty : t.qty;
    need(total(i) + change >= 0, 'Cannot undo: that stock was already sold');
    i.batches = batches(i);
    if (t.kind === 'sell') put(i, soldFrom(i, t), true);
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
    const cost = t.used ? sum(t.used, u => u.qty * u.price) : unit * t.qty;
    cogs += cost;
    const m = top.get(t.itemId) || { name: t.name, qty: 0, sales: 0, profit: 0 };
    m.qty += t.qty; m.sales += t.total; m.profit += t.total - cost;
    top.set(t.itemId, m);
  });
  const d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 3);
  const soon = d.toLocaleDateString('en-CA').slice(0, 7);
  const held = db.items.map(i => batches(i).map(b => ({ qty: b.qty, sell: sellPrice(batches(i).length > 1 ? noteText(b) : joinNotes(i.note, noteText(b))) })));
  const sellValue = sum(held.flat(), b => b.qty * (b.sell || 0)), noSell = held.filter(a => a.some(b => b.sell === null)).length;
  return { sellValue, noSell, sales, cogs, profit: sales - cogs, margin: sales ? (sales - cogs) / sales * 100 : 0, estimated,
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
      line('Value of remaining stock', money(s.stock), 'key') + line('Value of stock by selling price', money(s.sellValue), 'key') + line('Expired and expiring (3 months)', money(s.expiring), s.expiring ? 'minus' : '') +
      line('Low stock medicines', s.low) + (s.noSell ? `<p>${s.noSell} medicine(s) have stock with no sell price, not counted.</p>` : ''))) +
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
  ws.addRows([['JEMAL INVENTORY'], ['Annual inventory'], ['No', 'Medicine', 'Unit', 'Qty', 'Total Qty', 'Exp Date', 'Buy Price', 'Sell Price', 'Total Purchase Price', 'Total Sell Price']]);
  db.items.forEach((i, n) => {
    const r = n + 4, qty = hidePrices() ? null : i.parts.map((p, k) => k && p > 0 ? '+' + p : p).join(' ');
    const list = batches(i), sells = list.map(b => sellPrice(list.length > 1 ? noteText(b) : joinNotes(i.note, noteText(b))));
    const prices = [...new Set(sells.filter(p => p !== null))], sellTotal = round(list.reduce((n, b, k) => n + b.qty * (sells[k] || 0), 0));
    const onePrice = prices.length === 1 && !sells.includes(null);
    ws.addRow([n + 1, i.name, i.unit, qty, total(i), i.exp ? i.exp.slice(5) + '/' + i.exp.slice(2, 4) : '',
      hidePrices() ? null : i.price || null,
      onePrice ? prices[0] : prices.join(' / ') || null,
      !hidePrices() && i.price ? (list.length > 1 ? round(value(i)) : { formula: `E${r}*G${r}`, result: total(i) * i.price }) : null,
      !prices.length ? null : onePrice ? { formula: `E${r}*H${r}`, result: sellTotal } : sellTotal]);
  });
  [6, 44, 8, 14, 10, 10, 11, 11, 21, 17].forEach((w, k) => ws.getColumn(k + 1).width = w);
  titleBox(ws, 'J');
  ws.eachRow((row, n) => { if (n > 2) row.eachCell({ includeEmpty: true }, c => {
    c.border = { top: { style: 'thin' }, bottom: { style: 'thin' }, left: { style: 'thin' }, right: { style: 'thin' } };
    if (n === 3) c.font = { bold: true };
  }); });
  const stockValue = db.items.reduce((sum, i) => sum + value(i), 0);
  ws.addRow([]);
  const quantity = db.items.reduce((sum, i) => sum + total(i), 0);
  const count = ws.addRow([null, `Total inventory (${db.items.length} medicines)`, null, null, quantity]);
  const bought = ws.addRow([null, 'Total stock value', null, null, null, null, null, null, hidePrices() ? null : stockValue]);
  const sold = ws.addRow([null, 'Total stock sell value', null, null, null, null, null, null, null, stats().sellValue]);
  [count, bought, sold].forEach(row => ['B', 'E', 'I', 'J'].forEach(c => { row.getCell(c).font = { bold: true }; if (c > 'E') row.getCell(c).numFmt = '#,##0.##'; }));
  await saveFile('jemal-inventory.xlsx', await wb.xlsx.writeBuffer());
}

let db, tab = 'Inventory', query = '', sort = 'no', unit = '', from = '', to = '', submit;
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
// Sell form: the price starts as the set sell price, unless the seller types another
function fillPrice() {
  const f = $('#form').elements;
  if (cartKind !== 'sell' || !f.price || !f.itemId || f.price.dataset.typed) return;
  const id = +f.itemId.value, batch = f.batch?.value;
  let set = null;
  if (id && batch !== 'choose') try {
    set = withCart(() => { const i = find(id); i.batches = batches(i); return setPrice(take(i, +f.qty?.value || 1, false, batch || 'auto')); });
  } catch {}
  f.price.value = set ?? '';
}
$('#form').addEventListener('input', e => { if (e.target.name === 'price') e.target.dataset.typed = e.target.value === '' ? '' : '1'; });
// Sell form: show quantity × price while typing
$('#form').addEventListener('input', showTotals);

// Sell form: a required choice when there are 2 or more batches, otherwise just show the one there is
function batchChooser(id) {
  const i = db.items.find(x => x.id === +id), list = i ? batches(i) : [];
  if (!list.length) return '';
  if (list.length === 1) return `<p class="only">Batch: ${batchHtml(list[0])}, ${list[0].qty} left</p>`;
  const no = db.items.indexOf(i) + 1;
  const option = (value, text, off) => `<button type="button" data-v="${value}" onclick="pickBatch(this)" ${off ? 'disabled' : ''}>${text}</button>`;
  return '<div class="field">Which batch are you selling?<input type="hidden" name="batch" value="choose"><details class="pick"><summary>Choose a batch</summary><div>' + list.map((b, k) => {
    const old = b.exp && b.exp < thisMonth();
    return option(b.exp, `${no}${String.fromCharCode(97 + k)}: ${batchHtml(b)}, ${b.qty} left${old ? ' (expired)' : ''}`, old);
  }).join('') + option('auto', 'More than one batch (earliest expiry first)') + '</div></details></div>';
}
function pickBatch(button) {
  const box = button.closest('.pick');
  $('#form [name=batch]').value = button.dataset.v;
  box.querySelector('summary').innerHTML = button.innerHTML;
  box.querySelectorAll('button').forEach(b => b.classList.toggle('on', b === button));
  box.open = false;
  delete $('#form').elements.price.dataset.typed;
  showTotals();
}
// Tapping anywhere else closes the batch list
document.addEventListener('click', e => document.querySelectorAll('.pick[open]').forEach(p => { if (!p.contains(e.target)) p.open = false; }));
// Buy and Sell forms: medicines already added
let cart = [], cartKind = 'sell';
// Run fn as if the added medicines were saved, then put everything back
function withCart(fn, lines = cart) {
  const before = JSON.stringify(db);
  try {
    if (lines.length) actions[cartKind === 'buy' ? 'purchase' : 'sale']({ lines: JSON.stringify(lines), party: '-', seller: '-', date: today() });
    return fn();
  } finally { db = JSON.parse(before); }
}
function currentLine() {
  const f = $('#form').elements, v = n => f[n]?.value ?? '';
  if (cartKind === 'sell') return { itemId: v('itemId'), batch: f.batch?.value, qty: v('qty'), price: v('price') };
  const line = { itemId: v('itemId'), qty: v('qty'), price: v('price'), exp: v('exp') };
  if (v('isNew')) return { ...line, isNew: true, newname: v('newname'), unit: v('unit'), low: v('low'), note: v('note') };
  return { ...line, batchnote: $('#newbatch').hidden ? '' : v('batchnote') };
}
const lineFilled = () => { const l = currentLine(); return !!(l.itemId || l.isNew || l.qty || l.price || $('#find').value); };
// Buy form: show what is in stock, and ask for a note only when this makes a new batch
function buyHints() {
  if (cartKind !== 'buy' || !$('#newbatch')) return;
  const f = $('#form').elements, id = +f.itemId.value, exp = f.exp.value;
  const list = id ? withCart(() => batches(db.items.find(i => i.id === id))) : [];
  $('#stockinfo').hidden = !list.length;
  $('#stockinfo').textContent = `In stock: ${list.reduce((n, b) => n + b.qty, 0)}, Exp ${list.map(b => month(b.exp) || 'no date').join(', ')}`;
  $('#newbatch').hidden = !(exp && list.length && !list.some(b => b.exp === exp));
}
function showTotals() {
  if (!$('#sum')) return;
  fillPrice();
  buyHints();
  const worth = l => round(l.qty * l.price);
  const added = cart.reduce((n, l) => n + worth(l), 0);
  $('#sum').textContent = cart.length ? `Grand total: ${money(round(added + worth(currentLine())))}` : `Total: ${money(worth(currentLine()))}`;
  $('#cart').hidden = !cart.length;
  $('#cart').innerHTML = `<h3>In this ${cartKind === 'buy' ? 'purchase' : 'sale'} (${cart.length})</h3>` + cart.map((l, n) =>
    `<div class="line"><span>${esc(l.name)}<i>${l.label ? esc(l.label) + (l.tag ? ` (<span class="bn">${esc(l.tag)}</span>)` : '') + ' · ' : ''}${l.qty} × ${money(+l.price)}</i></span><b>${money(worth(l))}</b><button type="button" aria-label="Remove" onclick="removeLine(${n})">✕</button></div>`).join('') +
    `<div class="line"><span>Added so far</span><b>${money(added)}</b></div>`;
}
function addLine() {
  const line = currentLine();
  try {
    need(line.itemId || line.isNew, 'Search and choose the medicine');
    withCart(() => {}, [...cart, line]);
  } catch (e) { $('#error').textContent = e.message; return; }
  const item = () => db.items.find(i => i.id === +line.itemId);
  line.name = line.isNew ? line.newname.trim() : item().name;
  if (cartKind === 'buy') {
    line.label = `Exp ${month(line.exp)}${line.isNew ? ' · new medicine' : $('#newbatch').hidden ? '' : ' · new batch'}`;
  } else line.label = withCart(() => {
    const list = batches(item());
    const chosen = list.length === 1 ? list[0] : list.find(b => b.exp === line.batch);
    if (chosen) line.tag = noteText(chosen);
    return chosen ? `Exp ${month(chosen.exp) || 'no date'}` : 'More than one batch';
  });
  cart.push(line);
  clearLine();
  showTotals();
  $('dialog').scrollTop = 0;
}
function clearLine() {
  const f = $('#form').elements;
  ['itemId', 'qty', 'price', 'exp', 'batchnote', 'isNew', 'newname', 'note'].forEach(n => { if (f[n]) f[n].value = ''; });
  if (f.low) { f.low.value = 3; f.unit.value = 'vial'; $('#newbits').hidden = $('#newnote').hidden = true; }
  $('#find').value = ''; $('#error').textContent = '';
  if (f.price) delete f.price.dataset.typed;
  if ($('#chooser')) $('#chooser').innerHTML = '';
}
function removeLine(n) {
  const rest = cart.filter((_, k) => k !== n);
  try { withCart(() => {}, rest); } catch (e) { $('#error').textContent = e.message; return; }
  cart = rest;
  const id = +$('#form').elements.itemId.value;
  if (id) pickMedicine(id);
  showTotals();
}
// Confirm: the added medicines, plus the one still in the boxes if any
function saveCart(d) {
  const line = currentLine(), buy = cartKind === 'buy';
  if (!cart.length && !line.isNew) return send({ ...d, type: 'trade', kind: cartKind, n1: line.batchnote });
  return send({ ...d, type: buy ? 'purchase' : 'sale', lines: JSON.stringify(lineFilled() ? [...cart, line] : cart) });
}

// Buy and Sell forms: type to search for the medicine, then tap it
function medicineSearch(id) {
  const i = db.items.find(x => x.id === id);
  return `<div class="field pick">Medicine<input type="hidden" name="itemId" value="${i ? i.id : ''}"><input type="search" id="find" value="${esc(i?.name)}" placeholder="Search medicine" aria-label="Search medicine" autocomplete="off" onclick="this.select();findMedicine('')" oninput="typedMedicine(this.value)" onkeydown="if(event.key==='Enter')event.preventDefault()"><div id="found" hidden></div></div>`;
}
function findMedicine(text) {
  const q = text.trim().toLowerCase(), buy = cartKind === 'buy';
  const match = db.items.filter(i => i.name.toLowerCase().includes(q));
  const list = buy ? match : withCart(() => match.map(i => db.items.find(x => x.id === i.id)));
  const fresh = buy && !db.items.some(i => i.name.toLowerCase() === q)
    ? `<button type="button" class="on" onclick="newMedicine()">＋ New medicine${q ? ` “${esc(text.trim())}”` : ''}</button>` : '';
  $('#found').innerHTML = fresh + list.map(i => `<button type="button" onclick="pickMedicine(${i.id})" ${total(i) || buy ? '' : 'disabled'}>${esc(i.name)} (${total(i) ? total(i) + ' in stock' : 'out of stock'})</button>`).join('') || '<p>No medicine found.</p>';
  $('#found').hidden = false;
}
// Changing the search text drops the earlier choice, so the wrong medicine can't be used
function typedMedicine(text) {
  const f = $('#form').elements;
  f.itemId.value = '';
  if (cartKind === 'sell' && f.price) delete f.price.dataset.typed;
  if (f.isNew) { f.isNew.value = ''; $('#newbits').hidden = $('#newnote').hidden = true; }
  if ($('#chooser')) $('#chooser').innerHTML = '';
  findMedicine(text);
  showTotals();
}
function newMedicine() {
  const f = $('#form').elements;
  f.itemId.value = ''; f.isNew.value = '1'; f.newname.value = $('#find').value.trim();
  $('#newbits').hidden = $('#newnote').hidden = false; $('#found').hidden = true; $('#error').textContent = '';
  showTotals();
}
function pickMedicine(id) {
  const f = $('#form').elements;
  $('#error').textContent = '';
  f.itemId.value = id;
  if (f.isNew) { f.isNew.value = ''; $('#newbits').hidden = $('#newnote').hidden = true; }
  $('#find').value = db.items.find(x => x.id === id).name;
  $('#found').hidden = true;
  if ($('#chooser')) $('#chooser').innerHTML = withCart(() => batchChooser(id));
  showTotals();
}
document.addEventListener('click', e => { if ($('#found') && !e.target.closest('#find, #found')) $('#found').hidden = true; });
// Sellers don't see buying prices in the inventory, the edit form or the Excel inventory sheet
const hidePrices = () => window.me?.role !== 'admin';
// One batch looks like a plain medicine. Two or more are listed one by one, each with its note.
function batchFields(i) {
  const list = batches(i), many = list.length > 1;
  return `<input type="hidden" name="was" value="${esc(JSON.stringify(list))}">` + list.map((b, k) => {
    const label = (one, several) => many ? `Batch ${k + 1} ${several}` : one;
    return field(label('Total quantity', 'quantity'), 'bq' + k, b.qty, 'number', 'min="0" required') +
      field(label('Expiry month', 'expiry'), 'be' + k, b.exp, 'month') +
      (hidePrices() ? `<input type="hidden" name="bp${k}" value="${b.price}">` // kept unchanged on save
        : field(label('Buy price', 'buy price'), 'bp' + k, b.price, 'number', 'min="0" step="any" required')) +
      (many ? field(`Batch ${k + 1} sell price`, 'bx' + k, noteText(b), 'text', 'inputmode="decimal"') : '');
  }).join('');
}
function editItem(id) {
  const i = db.items.find(x => x.id === id) || { name: '', unit: 'vial', parts: [], price: 0, low: 3 };
  const many = id && batches(i).length > 1;
  open(id ? 'Edit medicine' : 'Add medicine',
    field(`Number (1 to ${db.items.length + (id ? 0 : 1)})`, 'no', id ? db.items.indexOf(i) + 1 : db.items.length + 1, 'number', `min="1" max="${db.items.length + (id ? 0 : 1)}" step="1" required`) +
    field('Medicine', 'name', i.name, 'text', 'required') + field('Unit', 'unit', i.unit) +
    (id ? batchFields(i) : field('Total quantity', 'total', 0, 'number', 'min="0" required') +
      field('Expiry month', 'exp', '', 'month') + field('Buy price', 'price', 0, 'number', 'min="0" step="any"')) +
    field('Low stock limit', 'low', i.low, 'number', 'min="0"') + (many ? '' : field('Sell price', 'note', id ? itemNote(i) : '', 'text', 'inputmode="decimal"')),
    d => send({ ...d, type: 'saveItem', id }));
}
// New medicine details, shown on the Buy form when it isn't in the list yet
const newFields = () => '<input type="hidden" name="isNew"><div id="newbits" hidden>' + field('New medicine name', 'newname') +
  field('Unit', 'unit', 'vial') + field('Low stock limit', 'low', 3, 'number', 'min="0"') + '</div>';
function trade(kind, id) {
  const buy = kind === 'buy';
  cart = []; cartKind = kind;
  const amounts = field('Quantity', 'qty', '', 'number', 'min="1"') + field(buy ? 'Buying price per unit' : 'Price per unit', 'price', '', 'number', 'min="0" step="any"');
  const more = '<button type="button" class="plain" onclick="addLine()">+ Add another medicine</button>';
  const date = field('Date', 'date', today(), 'date', 'required');
  open(buy ? 'Buy medicine' : 'Sell medicine', buy
    ? field('Bought from (supplier)', 'party', '', 'text', 'required') + date + '<div id="cart" hidden></div>' + medicineSearch(id) + newFields() +
      '<p class="only" id="stockinfo" hidden></p>' + amounts + field('Expiry month', 'exp', '', 'month') +
      '<div id="newnote" hidden>' + field('Sell price', 'note', '', 'text', 'inputmode="decimal"') + '</div>' +
      '<div id="newbatch" hidden><p class="only"><b>New batch</b>: the expiry is different from the stock you have.</p>' + field('Sell price for this batch', 'batchnote', '', 'text', 'inputmode="decimal"') + '</div>' +
      more + '<p id="sum">Total: 0</p>'
    : '<div id="cart" hidden></div>' + medicineSearch(id) + `<div id="chooser">${batchChooser(id)}</div>` + amounts + more +
      field('Sold by', 'seller', '', 'text', 'required') + field('Sold to (customer)', 'party', '', 'text', 'required') + date + '<p id="sum">Total: 0</p>',
    saveCart);
  if (id) { showTotals(); document.activeElement.blur(); } // medicine already chosen: don't open the keyboard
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
// Inventory sort and unit filter. The unit choices always come from the medicines saved now.
const SORTS = [['no', 'Sheet order'], ['name', 'By name'], ['qty', 'Lowest quantity'], ['exp', 'Earliest expiry'], ['updated', 'Recently updated']];
const unitKey = u => (u || '').trim().toLowerCase();
const units = () => [...new Map(db.items.filter(i => unitKey(i.unit)).map(i => [unitKey(i.unit), i.unit.trim()]))].sort((a, b) => a[0].localeCompare(b[0]));
const sortLabel = () => SORTS.find(s => s[0] === sort)[1] + (unit ? ` · ${unit}` : '');
function sortMenu() {
  return `<div class="sorter"><button type="button" class="plain" id="sortbtn" onclick="toggleSort()">${esc(sortLabel())} ▾</button><div id="sortlist" hidden>` +
    SORTS.map(([v, l]) => `<button type="button" class="${v === sort ? 'on' : ''}" onclick="sort='${v}';render()">${l}</button>`).join('') +
    `<button type="button" class="${unit ? 'on' : ''}" onclick="toggleUnits()">Unit ▸</button><div id="unitlist" hidden></div></div></div>`;
}
function toggleSort() { $('#sortlist').hidden = !$('#sortlist').hidden; $('#unitlist').hidden = true; }
// Open the unit types beside the menu (on whichever side has room)
function toggleUnits() {
  const box = $('#unitlist');
  if (!box.hidden) { box.hidden = true; return; }
  box.innerHTML = [['', 'All units'], ...units()].map(([k, name]) => `<button type="button" class="${k === unitKey(unit) ? 'on' : ''}" data-u="${esc(k && name)}" onclick="unit=this.dataset.u;render()">${esc(name)}</button>`).join('');
  box.hidden = false;
  const menu = $('#sortlist').getBoundingClientRect(), width = box.offsetWidth;
  const left = menu.right + 6 + width <= innerWidth ? menu.width + 4 : -width - 6;
  box.style.left = Math.max(left, 4 - menu.left) + 'px';
}
document.addEventListener('click', e => { if ($('#sortlist') && !e.target.closest('.sorter')) $('#sortlist').hidden = true; });

// A plain text note of everything in stock: name -- unit -- expiry
function exportList() {
  const lines = db.items.filter(i => total(i) > 0).map(i =>
    [i.name, i.unit || '-', [...new Set(batches(i).map(b => month(b.exp) || 'no date'))].join(', ')].join(' -- '));
  saveFile('medicine-list.txt', lines.join('\r\n'));
}

function priceMessage(t) {
  const set = setPrice(t.used);
  if (set === null || t.price === set) return '';
  return `<small class="${t.price < set ? 'minus' : 'plus'}">Sold ${t.price < set ? 'below' : 'above'} the set sell price</small>`;
}

function rows() {
  const match = x => x.name.toLowerCase().includes(query.toLowerCase());
  if (unit && !units().some(([k]) => k === unitKey(unit))) { unit = ''; if ($('#sortbtn')) $('#sortbtn').textContent = `${sortLabel()} ▾`; }
  if (tab === 'Inventory') {
    const now = today().slice(0, 7), d = new Date(); d.setDate(1); d.setMonth(d.getMonth() + 3);
    const soon = d.toLocaleDateString('en-CA').slice(0, 7);
    const list = db.items.map((i, n) => ({ ...i, no: n + 1 })).filter(match).filter(i => !unit || unitKey(i.unit) === unitKey(unit));
    const updated = new Map();
    db.log.forEach(l => {
      if (!updated.has(l.name) || l.at > updated.get(l.name)) updated.set(l.name, l.at);
    });
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name));
    if (sort === 'qty') list.sort((a, b) => total(a) - total(b));
    if (sort === 'exp') list.sort((a, b) => (a.exp || '9999').localeCompare(b.exp || '9999'));
    if (sort === 'updated') list.sort((a, b) =>
      (updated.get(b.name) || '').localeCompare(updated.get(a.name) || '') || a.no - b.no);
    return head(['No', 'Medicine', 'Unit', ...(hidePrices() ? [] : ['Qty']), 'Total Qty', 'Exp Date', ...(hidePrices() ? [] : ['Buy Price', 'Total Price']), 'Actions']) + list.map(i =>
      `<tr class="${!i.exp ? '' : i.exp < now ? 'expired' : i.exp <= soon ? 'soon' : ''}"><td>${i.no}</td><td>${esc(i.name)}<small>${esc(itemNote(i))}</small>${batches(i).length > 1 ? batches(i).map((b, k) => `<small class="batch"><b>${i.no}${String.fromCharCode(97 + k)}</b> Exp ${month(b.exp) || 'no date'}, ${b.qty}${hidePrices() ? ' left' : ` at ${money(b.price)}`}${b.exp && b.exp < now ? ' (expired)' : ''}${noteText(b) ? '<br>' + noteTag(b) : ''}</small>`).join('') : ''}</td><td>${esc(i.unit)}</td>
      ${hidePrices() ? '' : `<td class="num">${i.parts.map((p, k) => k ? mark(p) : p).join(' ')}</td>`}<td class="num ${total(i) <= i.low ? 'low' : ''}">${total(i)}</td>
      <td>${month(i.exp)}</td>${hidePrices() ? '' : `<td>${batches(i).length > 1 ? [...new Set(batches(i).map(b => money(b.price)))].join(' / ') : i.price ? money(i.price) : ''}</td><td>${i.price ? money(value(i)) : ''}</td>`}
      <td>${hidePrices() ? `<button class="sell staffsell" onclick="trade('sell',${i.id})">💰 Sell</button>` : `<details class="menu"><summary aria-label="Actions">☰</summary><div class="drop">
      <button class="buy" onclick="trade('buy',${i.id})">🛒 Buy</button> <button class="sell" onclick="trade('sell',${i.id})">💰 Sell</button>
      ${hidePrices() ? '' : `<button class="plain wide" onclick="act('clearMarks',${i.id},'Clear the + and - for this medicine?')">🧹 Clear + and -</button>`} <button class="plain" aria-label="Edit" title="Edit" onclick="editItem(${i.id})">✏️ Edit</button> <button class="plain" aria-label="Delete" title="Delete" onclick="act('deleteItem',${i.id},'Delete this medicine?')">🗑️ Delete</button></div></details>`}</td></tr>`).join('');
  }
  if (tab === 'History') return head(['Date and time', 'Medicine', 'Change']) + db.log.filter(l => match(l) && recent(new Date(l.at).toLocaleDateString('en-CA'))).reverse()
    .map(l => `<tr><td>${new Date(l.at).toLocaleString()}</td><td>${esc(l.name)}${l.by ? ` <span class="tag">${esc(l.by)}</span>` : ''}</td><td>${esc(l.text).replace(/(^|\s)([+-]\d+)/g, (m, gap, n) => gap + mark(+n))}</td></tr>`).join('');
  const list = db.trades.filter(t => tab === 'Reports' ? (window.me?.role === 'admin' || t.kind !== 'buy') && (!from || t.date >= from) && (!to || t.date <= to) : t.kind === tab.toLowerCase() && match(t) && recent(t.date)).reverse();
  return head(['Date', 'Type', 'Medicine', 'Supplier / Customer', tab === 'Buy' ? 'Bought by' : 'Sold by', 'Qty', 'Price', 'Total', '']) + list.map(t =>
    `<tr><td>${esc(t.date)}</td><td class="${t.kind === 'buy' ? 'plus' : 'minus'}">${t.kind}</td><td>${esc(t.name)}${(t.kind === 'sell' ? t.used || [] : [t]).filter(u => t.kind === 'sell' || noteText(u)).map(u => `<small>${batchHtml(u)}${t.kind === 'sell' ? ` ×${u.qty}` : ''}</small>`).join('')}${tab === 'Sell' ? priceMessage(t) : ''}</td><td>${esc(t.party)}</td><td>${esc(tab === 'Buy' ? t.by : t.seller)}</td><td>${mark(t.kind === 'buy' ? t.qty : -t.qty)}</td><td>${money(t.price)}</td><td>${money(t.total)}</td>
    <td><details class="menu"><summary aria-label="Actions">☰</summary><div class="drop">
    <button class="plain" aria-label="Edit" onclick="editTrade(${t.id})">✏️ Edit</button> <button class="plain" aria-label="Delete" onclick="act('undo',${t.id},'Delete this record and reverse its stock?')">🗑️ Delete</button></div></details></td></tr>`).join('');
}
function tools() {
  if (tab === 'Reports') {
    const date = (label, name, value) => `<label class="date">${label}<input type="date" value="${value}" onchange="${name}=this.value;render()"></label>`;
    return date('From', 'from', from) + date('To', 'to', to) + panels();
  }
  const add = { Inventory: `<button onclick="editItem()">Add medicine</button>`, Buy: `<button class="buy" onclick="trade('buy')">New purchase</button>`, Sell: `<button class="sell addsell" onclick="trade('sell')">＋ Add sell</button>` }[tab] || '';
  const order = tab === 'Inventory' ? sortMenu() : '';
  const chips = ['History', 'Buy', 'Sell'].includes(tab) ? ['All', 'Today', 'Week', 'Month'].map(p => `<button class="${p === period ? '' : 'plain'}" onclick="period='${p}';render()">${p}</button>`).join('') : '';
  return `${chips && `<div class="chips">${chips}</div>`}${add}<input type="search" placeholder="Search medicine" value="${esc(query)}" oninput="query=this.value;$('#table').innerHTML=rows()">${order}`;
}
function render() {
  // Staff have no Buy or History tab
  if (hidePrices() && (tab === 'Buy' || tab === 'History')) tab = 'Inventory';
  $('nav').innerHTML = (hidePrices() ? ['Inventory', 'Sell', 'Reports'] : ['Inventory', 'Buy', 'Sell', 'History', 'Reports']).map(t =>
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
