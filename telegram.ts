import { createClient } from 'npm:@supabase/supabase-js@2.45.4';
import ExcelJS from 'npm:exceljs@4.4.0';
const env = (k: string) => Deno.env.get(k)!;
const db = createClient(env('SUPABASE_URL'), env('SUPABASE_SERVICE_ROLE_KEY'));
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type' };

async function tg(method: string, fields: Record<string, string>, file?: [string, BlobPart]) {
  for (const chat of env('CHAT_IDS').split(',')) {
    const f = new FormData();
    f.set('chat_id', chat.trim());
    for (const k in fields) f.set(k, fields[k]);
    if (file) f.set('document', new Blob([file[1]]), file[0]);
    await fetch(`https://api.telegram.org/bot${env('BOT_TOKEN')}/${method}`, { method: 'POST', body: f });
  }
}
const data = async () => (await db.from('stock').select('data').eq('id', 1).single()).data!.data;
const backup = async (d: unknown) => tg('sendDocument', {}, ['backup.json', JSON.stringify(d)]);

async function nightly() {
  const d = await data(), wb = new ExcelJS.Workbook();
  const day = new Date(Date.now() + 3 * 36e5).toISOString().slice(0, 10);
  const soon = new Date(Date.now() + 90 * 864e5).toISOString().slice(0, 7);
  const qty = (i: any) => i.parts.reduce((a: number, b: number) => a + b, 0);
  const sum = (k: string) => d.trades.filter((t: any) => t.kind === k && t.date === day).reduce((n: number, t: any) => n + t.total, 0);
  const alerts = [...d.items.filter((i: any) => qty(i) <= i.low).map((i: any) => `Low: ${i.name} (${qty(i)})`),
    ...d.items.filter((i: any) => i.exp && i.exp <= soon).map((i: any) => `Expiry: ${i.name} ${i.exp}`)];
  const value = d.items.reduce((n: number, i: any) => n + qty(i) * (i.price || 0), 0);
  wb.addWorksheet('Summary').addRows([['Date', day], ['Stock value', value], ['Sales', sum('sell')], ['Purchases', sum('buy')], ...alerts.map(a => [a])]);
  wb.addWorksheet('Stock').addRows([['Medicine', 'Unit', 'Qty', 'Expiry', 'Price'], ...d.items.map((i: any) => [i.name, i.unit, qty(i), i.exp, i.price])]);
  await tg('sendMessage', { text: `${day}\nSales ${sum('sell')}\nPurchases ${sum('buy')}\n${alerts.join('\n')}`.slice(0, 4000) });
  await tg('sendDocument', {}, ['summary.xlsx', await wb.xlsx.writeBuffer()]);
  await backup(d);
}

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors });
  if (req.headers.get('x-cron') === env('CRON_SECRET')) await nightly();
  else {
    const token = req.headers.get('Authorization')?.replace('Bearer ', '') ?? '';
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return new Response('no', { status: 401, headers: cors });
    const { data: p } = await db.from('profiles').select().eq('id', user.id).single();
    const body = await req.json();
    if (body.backup) { if (p?.role !== 'admin') return new Response('no', { status: 403, headers: cors }); await backup(await data()); }
    else await tg('sendMessage', { text: String(body.text).slice(0, 4000) });
  }
  return new Response('ok', { headers: cors });
});
