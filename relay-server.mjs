import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const PUBLIC_WSS_URL = process.env.PUBLIC_WSS_URL || '';
const LLM={key:process.env.LLM_API_KEY||'',base:(process.env.LLM_BASE_URL||'https://api.groq.com/openai/v1').replace(/\/$/,''),model:process.env.LLM_MODEL||'llama-3.3-70b-versatile',maxTokens:Number(process.env.LLM_MAX_TOKENS||180)};
const GUARD = {
  dailyBudgetUsd: Number(process.env.DAILY_BUDGET_USD || 2),
  monthlyBudgetUsd: Number(process.env.MONTHLY_BUDGET_USD || 20),
  maxCallDurationSec: Number(process.env.MAX_CALL_DURATION_SEC || 240),
  maxTurns: Number(process.env.MAX_TURNS || 12),
  maxCallsPerNumberDaily: Number(process.env.MAX_CALLS_PER_NUMBER_DAILY || 5),
  killSwitch: process.env.KILL_SWITCH === '1',
  costPerMinuteUsd: Number(process.env.COST_PER_MINUTE_USD || 0.035),
};
const MENU = {
  nasi: { name: 'Nasi', price: 15000 },
  ayam: { name: 'Ayam goreng', price: 20000 },
  teh: { name: 'Es teh', price: 5000 },
  kopi: { name: 'Kopi', price: 8000 },
  bakso: { name: 'Bakso', price: 18000 },
  mie: { name: 'Mie goreng', price: 17000 },
};
const NUM = { satu:1, dua:2, tiga:3, empat:4, lima:5, enam:6, tujuh:7, delapan:8, sembilan:9, sepuluh:10 };
const dataDir = path.join(here, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const ordersFile = path.join(dataDir, 'orders.json');
const callsFile = path.join(dataDir, 'calls.json');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2));
let orders = readJson(ordersFile, []);
let calls = readJson(callsFile, []);
const rupiah = n => 'Rp' + n.toLocaleString('id-ID');
const esc = s => String(s).replace(/&/g,'&amp;').replace(/</g,'&lt;').replace(/>/g,'&gt;').replace(/"/g,'&quot;');

function parseItems(text) {
  const t = ' ' + text.toLowerCase().replace(/[^a-z0-9 ]/g, ' ') + ' ';
  const items = [];
  for (const [key, item] of Object.entries(MENU)) {
    const re = new RegExp(`(?:(\\d+|${Object.keys(NUM).join('|')})\\s+(?:porsi\\s+|gelas\\s+|bungkus\\s+)?)?${key}\\b`);
    const m = t.match(re);
    if (m) {
      const qty = m[1] ? (NUM[m[1]] || Number(m[1]) || 1) : 1;
      items.push({ sku: key, name: item.name, qty, price_idr: item.price, subtotal_idr: qty * item.price });
    }
  }
  return items;
}
function summarize(items) {
  const total = items.reduce((a, i) => a + i.subtotal_idr, 0);
  const list = items.map(i => `${i.qty} ${i.name}`).join(', ');
  return { list, total };
}
async function askLlm(text){
 if(!LLM.key)return null;
 try{
  const r=await fetch(LLM.base+'/chat/completions',{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+LLM.key},body:JSON.stringify({model:LLM.model,max_tokens:LLM.maxTokens,temperature:0.4,messages:[{role:'system',content:'Kamu asisten suara Warung Ayub. Jawab bahasa Indonesia singkat maksimal 2 kalimat. Menu: nasi Rp15.000, ayam goreng Rp20.000, bakso Rp18.000, mie goreng Rp17.000, kopi Rp8.000, es teh Rp5.000. Buka 08.00-21.00 WIB. Jangan mengarang menu, harga, promo, atau janji. Arahkan ke pesanan bila cocok.'},{role:'user',content:text}]})});
  if(!r.ok)return null;const j=await r.json();return j.choices?.[0]?.message?.content?.trim()||null;
 }catch{return null}
}
function faq(text){
 const t=text.toLowerCase();
 if(/buka|tutup|jam/.test(t))return 'Kami buka setiap hari pukul delapan pagi sampai sembilan malam. Mau pesan apa?';
 if(/alamat|lokasi|di mana|dimana/.test(t))return 'Alamat lengkap bisa kami kirim lewat WhatsApp. Mau pesan dulu?';
 if(/bayar|pembayaran|qris|tunai/.test(t))return 'Pembayaran bisa tunai atau QRIS saat pesanan diambil. Mau pesan apa?';
 if(/halo|hai|selamat/.test(t))return 'Halo, selamat datang di Warung Ayub. Mau pesan apa hari ini?';
 if(/terima kasih|makasih/.test(t))return 'Sama-sama. Ada lagi yang mau dipesan?';
 return null;
}
function todayCost() {
  const day = new Date().toISOString().slice(0, 10);
  return calls.filter(c => (c.started_at || '').startsWith(day)).reduce((a, c) => a + (c.estimated_cost_usd || 0), 0);
}
function callsTodayFrom(from) {
  const day = new Date().toISOString().slice(0, 10);
  return calls.filter(c => c.from_number === from && (c.started_at || '').startsWith(day)).length;
}

// Minimal WebSocket server (RFC6455 text frames) - no external dependency.
function wsAccept(req, socket) {
  const key = req.headers['sec-websocket-key'];
  if (!key) { socket.destroy(); return false; }
  const accept = crypto.createHash('sha1').update(key + '258EAFA5-E914-47DA-95CA-C5AB0DC85B11').digest('base64');
  socket.write('HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ' + accept + '\r\n\r\n');
  return true;
}
function wsSend(socket, obj) {
  const payload = Buffer.from(JSON.stringify(obj));
  let header;
  if (payload.length < 126) { header = Buffer.from([0x81, payload.length]); }
  else if (payload.length < 65536) { header = Buffer.alloc(4); header[0]=0x81; header[1]=126; header.writeUInt16BE(payload.length,2); }
  else { header = Buffer.alloc(10); header[0]=0x81; header[1]=127; header.writeBigUInt64BE(BigInt(payload.length),2); }
  socket.write(Buffer.concat([header, payload]));
}
function wsFrames(socket, onText, onClose) {
  let buf = Buffer.alloc(0);
  socket.on('data', chunk => {
    buf = Buffer.concat([buf, chunk]);
    while (buf.length >= 2) {
      const opcode = buf[0] & 0x0f;
      const masked = (buf[1] & 0x80) !== 0;
      let len = buf[1] & 0x7f, off = 2;
      if (len === 126) { if (buf.length < 4) return; len = buf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (buf.length < 10) return; len = Number(buf.readBigUInt64BE(2)); off = 10; }
      const maskOff = off; if (masked) off += 4;
      if (buf.length < off + len) return;
      let payload = buf.subarray(off, off + len);
      if (masked) { const mask = buf.subarray(maskOff, maskOff + 4); payload = Buffer.from(payload.map((b, i) => b ^ mask[i % 4])); }
      buf = buf.subarray(off + len);
      if (opcode === 8) { socket.end(); onClose(); return; }
      if (opcode === 9) continue;
      if (opcode === 1) onText(payload.toString('utf8'));
    }
  });
  socket.on('close', onClose);
  socket.on('error', onClose);
}

const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/voice') {
      const host = req.headers.host || `localhost:${PORT}`;
      const wss = PUBLIC_WSS_URL || `wss://${host}/relay`;
      res.writeHead(200, { 'Content-Type': 'text/xml' });
      res.end(`<?xml version="1.0" encoding="UTF-8"?><Response><Connect><ConversationRelay url="${esc(wss)}" welcomeGreeting="Halo, selamat datang di Warung Ayub. Mau pesan apa hari ini?" language="id-ID" interruptible="true" /></Connect></Response>`);
    } else if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ ok: true, service: 'twilio-conversation-relay', guardrails: GUARD, today_cost_usd: todayCost(), orders: orders.length, calls: calls.length }));
    } else if (url.pathname === '/orders') {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(orders));
    } else if (url.pathname === '/calls') {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(calls));
    } else if (url.pathname === '/dashboard') {
      const revenue=orders.reduce((a,o)=>a+(o.total_idr||0),0);
      const rows=orders.slice(-20).reverse().map(o=>`<tr><td>${o.id}</td><td>${esc(o.customer_phone||'')}</td><td>${esc((o.items||[]).map(i=>i.qty+' '+i.name).join(', '))}</td><td>${rupiah(o.total_idr||0)}</td><td>${esc(o.status||'')}</td></tr>`).join('');
      const callRows=calls.slice(-20).reverse().map(c=>`<tr><td>${esc(c.from_number||'')}</td><td>${c.duration_sec||0} dtk</td><td>${c.turns||0}</td><td>$${c.estimated_cost_usd||0}</td><td>${esc(c.status||'')}</td></tr>`).join('');
      res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});
      res.end(`<!doctype html><html lang="id"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Warung Voice AI Dashboard</title><style>body{font-family:system-ui;margin:20px;background:#fff8ec;color:#222} .cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}.card{background:white;border-radius:16px;padding:16px;box-shadow:0 2px 10px #0001}.big{font-size:28px;font-weight:800}table{width:100%;border-collapse:collapse;background:white;border-radius:12px;overflow:hidden}td,th{padding:10px;border-bottom:1px solid #eee;text-align:left}</style></head><body><h1>Warung Voice AI</h1><div class="cards"><div class="card">Pesanan<div class="big">${orders.length}</div></div><div class="card">Pendapatan tercatat<div class="big">${rupiah(revenue)}</div></div><div class="card">Panggilan<div class="big">${calls.length}</div></div><div class="card">Biaya hari ini<div class="big">$${todayCost().toFixed(4)}</div></div></div><h2>Pesanan terakhir</h2><table><tr><th>ID</th><th>Telepon</th><th>Item</th><th>Total</th><th>Status</th></tr>${rows||'<tr><td colspan="5">Belum ada pesanan</td></tr>'}</table><h2>Panggilan terakhir</h2><table><tr><th>Dari</th><th>Durasi</th><th>Giliran</th><th>Estimasi biaya</th><th>Status</th></tr>${callRows||'<tr><td colspan="5">Belum ada panggilan</td></tr>'}</table></body></html>`);
    } else if (url.pathname === '/menu') {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(MENU));
    } else {
      res.writeHead(200, { 'Content-Type': 'text/plain' });
      res.end('Twilio Conversation Relay backend siap. Endpoint: /voice /relay /health /menu /orders /calls');
    }
  });
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/relay') { socket.destroy(); return; }
  if (!wsAccept(req, socket)) return;
  const started = Date.now();
  const session = { callSid: 'local-' + crypto.randomUUID(), from: 'unknown', to: 'unknown', turns: 0, items: [], stage: 'order', transcript: [], closed: false };
  const say = text => wsSend(socket, { type: 'text', token: text, last: true });
  const finish = (status = 'completed') => {
    if (session.closed) return; session.closed = true;
    const duration = Math.max(1, Math.round((Date.now() - started) / 1000));
    calls.push({ call_sid: session.callSid, from_number: session.from, to_number: session.to, status, duration_sec: duration, turns: session.turns, estimated_cost_usd: Number(((duration / 60) * GUARD.costPerMinuteUsd).toFixed(4)), transcript: session.transcript.join('\n'), started_at: new Date(started).toISOString(), ended_at: new Date().toISOString() });
    writeJson(callsFile, calls);
  };
  const timer = setTimeout(() => { say('Maaf, waktu panggilan habis. Terima kasih sudah menghubungi Warung Ayub.'); wsSend(socket, { type: 'end' }); finish('blocked'); socket.end(); }, GUARD.maxCallDurationSec * 1000);
  wsFrames(socket, async raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'setup') {
      session.callSid = msg.callSid || session.callSid;
      session.from = msg.from || session.from;
      session.to = msg.to || session.to;
      if (GUARD.killSwitch || todayCost() >= GUARD.dailyBudgetUsd || callsTodayFrom(session.from) >= GUARD.maxCallsPerNumberDaily) {
        say('Maaf, layanan pesan suara sedang berhenti sementara. Silakan hubungi kami lewat WhatsApp.');
        wsSend(socket, { type: 'end' }); finish('blocked'); clearTimeout(timer); socket.end();
      }
      return;
    }
    if (msg.type !== 'prompt') return;
    const text = String(msg.voicePrompt || msg.text || '').trim();
    if (!text) return;
    session.turns++;
    session.transcript.push('caller: ' + text);
    if (session.turns > GUARD.maxTurns) {
      say('Maaf, percakapan terlalu panjang. Pesanan belum kami catat, silakan hubungi lewat WhatsApp.');
      wsSend(socket, { type: 'end' }); finish('blocked'); clearTimeout(timer); socket.end(); return;
    }
    const low = text.toLowerCase();
    if (/\b(menu|apa saja|daftar)\b/.test(low) && session.stage === 'order') {
      say('Menu kami: nasi lima belas ribu, ayam goreng dua puluh ribu, bakso delapan belas ribu, mie goreng tujuh belas ribu, kopi delapan ribu, es teh lima ribu. Mau pesan apa?');
      return;
    }
    if (session.stage === 'confirm') {
      if (/\b(ya|iya|betul|benar|oke|ok|setuju|lanjut)\b/.test(low)) {
        const { list, total } = summarize(session.items);
        const order = { id: orders.length + 1, call_sid: session.callSid, customer_phone: session.from, items: session.items, total_idr: total, status: 'confirmed', created_at: new Date().toISOString() };
        orders.push(order); writeJson(ordersFile, orders);
        say(`Siap, pesanan ${list} total ${rupiah(total)} sudah tercatat. Terima kasih.`);
        wsSend(socket, { type: 'end' }); finish('completed'); clearTimeout(timer); socket.end();
      } else if (/\b(tidak|batal|ubah|ganti)\b/.test(low)) {
        session.items = []; session.stage = 'order';
        say('Baik, pesanan dibatalkan. Mau pesan apa sebagai gantinya?');
      } else {
        say('Mohon jawab ya untuk konfirmasi, atau tidak untuk membatalkan.');
      }
      return;
    }
    const items = parseItems(text);
    if (!items.length) {
      const answer = faq(text) || await askLlm(text);
      say(answer || 'Maaf, saya belum menangkap pesanannya. Sebutkan misalnya: dua nasi, satu ayam, dan satu es teh.');
      return;
    }
    session.items = items; session.stage = 'confirm';
    const { list, total } = summarize(items);
    say(`Pesanan Anda: ${list}. Total ${rupiah(total)}. Apakah sudah betul?`);
  }, () => { clearTimeout(timer); finish('completed'); });
});

server.listen(PORT, () => console.log(`Conversation Relay backend listening on ${PORT}`));
