import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const PORT = Number(process.env.PORT || 8787);
const PUBLIC_WSS_URL = process.env.PUBLIC_WSS_URL || '';
const WHATSAPP_WEBHOOK_URL = (process.env.WHATSAPP_WEBHOOK_URL || '').trim();
const WHATSAPP_WEBHOOK_TIMEOUT_MS = Number(process.env.WHATSAPP_WEBHOOK_TIMEOUT_MS || 5000);
const SHOP_NAME = (process.env.SHOP_NAME || '').trim() || 'Warung Ayub';
const SHOP_HOURS = (process.env.SHOP_HOURS || '').trim() || '08.00-21.00 WIB';
const LLM = {
  key: process.env.LLM_API_KEY || '',
  base: (process.env.LLM_BASE_URL || 'https://api.groq.com/openai/v1').replace(/\/$/, ''),
  model: process.env.LLM_MODEL || 'llama-3.3-70b-versatile',
  maxTokens: Number(process.env.LLM_MAX_TOKENS || 80),
  timeoutMs: Number(process.env.LLM_TIMEOUT_MS || 1200),
};
const GUARD = {
  dailyBudgetUsd: Number(process.env.DAILY_BUDGET_USD || 2),
  monthlyBudgetUsd: Number(process.env.MONTHLY_BUDGET_USD || 20),
  maxCallDurationSec: Number(process.env.MAX_CALL_DURATION_SEC || 240),
  maxTurns: Number(process.env.MAX_TURNS || 12),
  maxCallsPerNumberDaily: Number(process.env.MAX_CALLS_PER_NUMBER_DAILY || 5),
  killSwitch: process.env.KILL_SWITCH === '1',
  costPerMinuteUsd: Number(process.env.COST_PER_MINUTE_USD || 0.035),
};
const DEFAULT_MENU = {
  nasi: { name: 'Nasi', price: 15000 },
  ayam: { name: 'Ayam goreng', price: 20000 },
  teh: { name: 'Es teh', price: 5000 },
  kopi: { name: 'Kopi', price: 8000 },
  bakso: { name: 'Bakso', price: 18000 },
  mie: { name: 'Mie goreng', price: 17000 },
};

function loadMenu(rawMenuJson) {
  if (!rawMenuJson || !rawMenuJson.trim()) return { ...DEFAULT_MENU };
  try {
    const parsed = JSON.parse(rawMenuJson);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      console.warn('[config] MENU_JSON harus berupa objek JSON; menggunakan menu default.');
      return { ...DEFAULT_MENU };
    }
    const custom = {};
    for (const [rawKey, entry] of Object.entries(parsed)) {
      const key = String(rawKey).trim().toLowerCase();
      if (!key || !entry || typeof entry !== 'object') continue;
      const name = typeof entry.name === 'string' ? entry.name.trim() : '';
      const price = Number(entry.price);
      if (!name || !Number.isFinite(price) || price < 0) continue;
      custom[key] = { name, price: Math.round(price) };
    }
    if (!Object.keys(custom).length) {
      console.warn('[config] MENU_JSON tidak memiliki item valid; menggunakan menu default.');
      return { ...DEFAULT_MENU };
    }
    return custom;
  } catch (err) {
    console.warn(`[config] Gagal parse MENU_JSON (${err.message}); menggunakan menu default.`);
    return { ...DEFAULT_MENU };
  }
}

const MENU = loadMenu(process.env.MENU_JSON);
const NUM = { satu: 1, dua: 2, tiga: 3, empat: 4, lima: 5, enam: 6, tujuh: 7, delapan: 8, sembilan: 9, sepuluh: 10 };
const dataDir = path.join(here, 'data');
fs.mkdirSync(dataDir, { recursive: true });
const ordersFile = path.join(dataDir, 'orders.json');
const callsFile = path.join(dataDir, 'calls.json');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJson = (f, v) => fs.writeFileSync(f, JSON.stringify(v, null, 2));
let orders = readJson(ordersFile, []);
let calls = readJson(callsFile, []);
const rupiah = n => 'Rp' + n.toLocaleString('id-ID');
const esc = s => String(s).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const escapeRegExp = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const formatMenuList = () => Object.values(MENU).map(i => `${i.name} ${rupiah(i.price)}`).join(', ');
const sampleOrderHint = () => {
  const names = Object.values(MENU).slice(0, 3).map(i => i.name.toLowerCase());
  if (names.length >= 3) return `dua ${names[0]}, satu ${names[1]}, dan satu ${names[2]}`;
  if (names.length === 2) return `dua ${names[0]} dan satu ${names[1]}`;
  if (names.length === 1) return `dua ${names[0]}`;
  return 'dua nasi dan satu es teh';
};

async function notifyFallbackWebhook(session){
  if(!WHATSAPP_WEBHOOK_URL) return {skipped:true};
  try{ const r=await fetch(WHATSAPP_WEBHOOK_URL,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({event:'fallback.whatsapp_format',shop_name:SHOP_NAME,customer_phone:session.from,call_sid:session.callSid,transcript:session.transcript,format:'Nama:\nPesanan:\nAlamat/ambil:'})}); return {ok:r.ok,status:r.status}; }catch(e){ return {ok:false,error:e.message}; }
}
async function notifyWhatsAppWebhook(order, summaryList) {
  if (!WHATSAPP_WEBHOOK_URL) return { skipped: true };
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), WHATSAPP_WEBHOOK_TIMEOUT_MS);
  const payload = {
    event: 'order.confirmed',
    shop_name: SHOP_NAME,
    shop_hours: SHOP_HOURS,
    order,
    summary: `Pesanan #${order.id} - ${SHOP_NAME} | Pelanggan: ${order.customer_phone} | Item: ${summaryList} | Total: ${rupiah(order.total_idr)}`,
  };
  try {
    const res = await fetch(WHATSAPP_WEBHOOK_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!res.ok) {
      console.warn(`[webhook] WhatsApp webhook gagal (HTTP ${res.status}) untuk order #${order.id}`);
      return { ok: false, status: res.status };
    }
    return { ok: true, status: res.status };
  } catch (err) {
    console.warn(`[webhook] WhatsApp webhook error untuk order #${order.id}: ${err.message}`);
    return { ok: false, error: err.message };
  } finally {
    clearTimeout(timeout);
  }
}

const ALIASES = { nasgor:'nasi', 'nasi goreng':'nasi', nasput:'nasi', 'es teh':'teh', 'teh tawar':'teh', 'teh anget':'teh', 'teh hangat':'teh', 'ayam goreng':'ayam', 'mie goreng':'mie', indomie:'mie' };
function extractNotes(text){
  const t=text.toLowerCase(); const notes=[];
  const no=t.match(/(?:gak|ga|nggak|tidak|tanpa|jangan)\s+(?:pake|pakai)?\s*(kecap|sambal|pedas|gula|es|bawang|sayur)/);
  if(no) notes.push('tanpa '+no[1]);
  if(/tawar/.test(t)) notes.push('tawar');
  if(/anget|hangat/.test(t)) notes.push('hangat');
  if(/pedas banget|extra pedas/.test(t)) notes.push('extra pedas'); else if(/\bpedas\b/.test(t)&&!/tanpa pedas|gak pedas|tidak pedas/.test(t)) notes.push('pedas');
  return [...new Set(notes)];
}
function parseItems(text) {
  let norm=text.toLowerCase().replace(/\b(nasi|ayam|teh|kopi|bakso|mie)nya\b/g,'$1');
  for(const [a,k] of Object.entries(ALIASES).sort((x,y)=>y[0].length-x[0].length)) norm=norm.replace(new RegExp('\\b'+a+'\\b','g'),k);
  const t = ' ' + norm.replace(/[^a-z0-9 ]/g, ' ').replace(/\s+/g, ' ') + ' ';
  const notes=extractNotes(text);
  const items = [];
  for (const [key, item] of Object.entries(MENU)) {
    const normalizedKey = key.replace(/[^a-z0-9]+/g, ' ').trim();
    if (!normalizedKey) continue;
    const re = new RegExp(`(?:(\\d+|${Object.keys(NUM).join('|')})\\s+(?:porsi\\s+|gelas\\s+|bungkus\\s+)?)?\\b${escapeRegExp(normalizedKey)}\\b`);
    const m = t.match(re);
    if (m) {
      const qty = m[1] ? (NUM[m[1]] || Number(m[1]) || 1) : 1;
      items.push({ sku: key, name: item.name, qty, price_idr: item.price, subtotal_idr: qty * item.price, ...(()=>{const n=notes.filter(x=>x==='tawar'||x==='hangat'?['teh','kopi'].includes(key):true);return n.length?{note:n.join(', ')}:{}})() });
    }
  }
  return items;
}
function summarize(items) {
  const total = items.reduce((a, i) => a + i.subtotal_idr, 0);
  const list = items.map(i => `${i.qty} ${i.name}${i.note?' ('+i.note+')':''}`).join(', ');
  return { list, total };
}
async function askLlm(text) {
  if (!LLM.key) return null;
  try {
    const systemPrompt = `Kamu asisten suara ${SHOP_NAME}. Jawab bahasa Indonesia 1 kalimat, maksimal 25 kata, langsung ke inti. Menu: ${formatMenuList()}. Buka ${SHOP_HOURS}. Jangan mengarang menu, harga, promo, atau janji. Arahkan ke pesanan bila cocok.`;
    const ctl=new AbortController(); const to=setTimeout(()=>ctl.abort(),LLM.timeoutMs);
    const r = await fetch(LLM.base + '/chat/completions', { signal: ctl.signal,
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: 'Bearer ' + LLM.key },
      body: JSON.stringify({
        model: LLM.model,
        max_tokens: LLM.maxTokens,
        temperature: 0.3,
        messages: [
          { role: 'system', content: systemPrompt },
          { role: 'user', content: text },
        ],
      }),
    });
    clearTimeout(to); if (!r.ok) return null;
    const j = await r.json();
    return j.choices?.[0]?.message?.content?.trim() || null;
  } catch {
    return null;
  }
}
function faq(text) {
  const t = text.toLowerCase();
  if (/buka|tutup|jam/.test(t)) return `Kami buka setiap hari jam ${SHOP_HOURS}. Mau pesan apa?`;
  if (/alamat|lokasi|di mana|dimana/.test(t)) return 'Alamat lengkap bisa kami kirim lewat WhatsApp. Mau pesan dulu?';
  if (/bayar|pembayaran|qris|tunai/.test(t)) return 'Pembayaran bisa tunai atau QRIS saat pesanan diambil. Mau pesan apa?';
  if (/halo|hai|selamat/.test(t)) return `Halo, selamat datang di ${SHOP_NAME}. Mau pesan apa hari ini?`;
  if (/terima kasih|makasih/.test(t)) return 'Sama-sama. Ada lagi yang mau dipesan?';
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
  else if (payload.length < 65536) { header = Buffer.alloc(4); header[0] = 0x81; header[1] = 126; header.writeUInt16BE(payload.length, 2); }
  else { header = Buffer.alloc(10); header[0] = 0x81; header[1] = 127; header.writeBigUInt64BE(BigInt(payload.length), 2); }
  socket.write(Buffer.concat([header, payload]));
}
function wsClose(socket) {
  if (!socket.destroyed && socket.writable) {
    socket.write(Buffer.from([0x88, 0x02, 0x03, 0xe8]));
  }
  socket.end();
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
      if (opcode === 8) { wsClose(socket); onClose(); return; }
      if (opcode === 9) continue;
      if (opcode === 1) onText(payload.toString('utf8'));
    }
  });
  socket.on('close', onClose);
  socket.on('error', onClose);
}

function demoData(){
 const now=new Date().toISOString(); const sid='DEMO-'+Date.now();
 const items=[{sku:'nasi',name:MENU.nasi?.name||'Nasi',qty:2,price_idr:MENU.nasi?.price||15000,subtotal_idr:2*(MENU.nasi?.price||15000)},{sku:'ayam',name:MENU.ayam?.name||'Ayam goreng',qty:1,price_idr:MENU.ayam?.price||20000,subtotal_idr:MENU.ayam?.price||20000},{sku:'teh',name:MENU.teh?.name||'Es teh',qty:1,price_idr:MENU.teh?.price||5000,subtotal_idr:MENU.teh?.price||5000}];
 const total=items.reduce((a,i)=>a+i.subtotal_idr,0);
 const transcript=[{role:'Pelanggan',text:'Halo, saya mau pesan dua nasi, satu ayam goreng, dan satu es teh.'},{role:'AI DeepSeek',text:`Siap. Pesanan Anda 2 Nasi, 1 Ayam goreng, 1 Es teh. Total ${rupiah(total)}. Apakah sudah betul?`},{role:'Pelanggan',text:'Ya, betul.'},{role:'AI DeepSeek',text:`Pesanan tercatat, total ${rupiah(total)}. Notifikasi WhatsApp terkirim ke pemilik. Terima kasih.`}];
 const order={id:'DEMO-'+Date.now(),demo:true,shop_name:SHOP_NAME,call_sid:sid,customer_phone:'081234564567',items,total_idr:total,status:'confirmed',owner_status:'Proses',wa_status:'WA terkirim (demo)',transcript,created_at:now};
 const call={call_sid:sid,demo:true,from_number:'081234564567',to_number:'demo',status:'completed',duration_sec:48,turns:4,estimated_cost_usd:0.028,transcript,started_at:now,ended_at:now};
 return {order,call};
}
function applyRevision(session,text){
  const low=text.toLowerCase(); const parsed=parseItems(text);
  if(/\b(batal|hapus|cancel)\b/.test(low)&&parsed.length&&!/batal semua|batalkan semua/.test(low)){
    const before=session.items.length;
    session.items=session.items.filter(i=>!parsed.some(x=>x.sku===i.sku));
    return before!==session.items.length;
  }
  if(/\b(ganti|tukar|ubah)\b/.test(low)&&parsed.length){
    // "ganti ayam jadi bakso": last parsed is replacement, earlier named item removed
    const repl=parsed.at(-1);
    const named=parsed.slice(0,-1);
    if(named.length) session.items=session.items.filter(i=>!named.some(x=>x.sku===i.sku));
    else if(session.items.length) session.items=session.items.slice(0,-1);
    const ex=session.items.find(i=>i.sku===repl.sku);
    if(ex){ex.qty+=repl.qty;ex.subtotal_idr=ex.qty*ex.price_idr; if(repl.note)ex.note=repl.note;} else session.items.push(repl);
    return true;
  }
  if(/\b(tambah|sekalian|juga)\b/.test(low)&&parsed.length){
    for(const x of parsed){const ex=session.items.find(i=>i.sku===x.sku); if(ex){ex.qty+=x.qty;ex.subtotal_idr=ex.qty*ex.price_idr; if(x.note)ex.note=x.note;} else session.items.push(x);}
    return true;
  }
  return false;
}
const server = http.createServer((req, res) => {
  let body = '';
  req.on('data', c => body += c);
  req.on('end', () => {
    const url = new URL(req.url, 'http://localhost');
    if (url.pathname === '/voice') {
      const host = req.headers.host || `localhost:${PORT}`;
      const wss = PUBLIC_WSS_URL || `wss://${host}/relay`;
      const greeting = `Halo, selamat datang di ${SHOP_NAME}. Mau pesan apa hari ini?`;
      res.writeHead(200, { 'Content-Type': 'text/xml' });
      const voice=process.env.TTS_VOICE||'id-ID-Standard-A';
      const hints=Object.values(MENU).map(i=>i.name).join(', ')+', nasgor, teh tawar anget, ganti, batal, tambah';
      res.end(`<?xml version="1.0" encoding="UTF-8"?><Response><Connect action="https://${esc(host)}/voice-fallback"><ConversationRelay url="${esc(wss)}" welcomeGreeting="${esc(greeting)}" language="id-ID" ttsLanguage="id-ID" transcriptionLanguage="id-ID" ttsProvider="Google" voice="${esc(voice)}" transcriptionProvider="Google" speechModel="telephony" interruptible="true" welcomeGreetingInterruptible="true" hints="${esc(hints)}" /></Connect></Response>`);
    } else if (url.pathname === '/voice-fallback') {
      res.writeHead(200, { 'Content-Type': 'text/xml' });
      res.end(`<?xml version="1.0" encoding="UTF-8"?><Response><Say language="id-ID" voice="Google.id-ID-Standard-A">Maaf, sambungan suara terputus. Silakan pesan lewat WhatsApp warung, atau telepon lagi sebentar lagi. Terima kasih.</Say></Response>`);
    } else if (url.pathname === '/health') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        ok: true,
        service: 'twilio-conversation-relay',
        voice_engine: 'Twilio ConversationRelay + DeepSeek',
        shop: { name: SHOP_NAME, hours: SHOP_HOURS, menu_items: Object.keys(MENU).length },
        whatsapp_webhook_configured: Boolean(WHATSAPP_WEBHOOK_URL),
        guardrails: GUARD,
        today_cost_usd: todayCost(),
        orders: orders.length,
        calls: calls.length,
      }));
    } else if (url.pathname === '/orders') {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(orders));
    } else if (url.pathname === '/calls') {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(calls));
    } else if (url.pathname === '/dashboard') {
      try { const html = fs.readFileSync(path.join(here, 'dashboard.html'), 'utf8'); res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' }); res.end(html); }
      catch { res.writeHead(500, { 'Content-Type': 'text/plain' }); res.end('dashboard.html belum ada'); }
    } else if (url.pathname === '/simulator') {
      try { const html=fs.readFileSync(path.join(here,'simulator.html'),'utf8'); res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'}); res.end(html); }
      catch { res.writeHead(500,{'Content-Type':'text/plain'}); res.end('simulator.html belum ada'); }
    } else if (url.pathname === '/menu') {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(MENU));
    } else if (url.pathname === '/shop') {
      res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ name: SHOP_NAME, hours: SHOP_HOURS, menu: MENU }));
    } else if (url.pathname === '/') {
      res.writeHead(302,{Location:'/dashboard'}); res.end();
    } else if (url.pathname === '/robots.txt') {
      res.writeHead(200,{'Content-Type':'text/plain'}); res.end('User-agent: *\nAllow: /dashboard\nDisallow: /orders\nDisallow: /calls\n');
    } else if (url.pathname === '/demo' && req.method==='POST') {
      if(!orders.some(o=>o.demo)){ const d=demoData(); orders.push(d.order); calls.push(d.call); writeJson(ordersFile,orders); writeJson(callsFile,calls); }
      res.writeHead(200,{'Content-Type':'application/json'}); res.end(JSON.stringify({ok:true,demo:true}));
    } else if (url.pathname === '/demo/reset' && req.method==='POST') {
      orders=orders.filter(o=>!o.demo); calls=calls.filter(c=>!c.demo); writeJson(ordersFile,orders); writeJson(callsFile,calls);
      res.writeHead(200,{'Content-Type':'application/json'}); res.end(JSON.stringify({ok:true,reset:true}));
    } else if (url.pathname === '/order-status' && req.method==='POST') {
      let j={}; try{j=JSON.parse(body||'{}')}catch{}
      const o=orders.find(x=>String(x.id)===String(j.id));
      if(!o){res.writeHead(404,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:false}));return;}
      o.owner_status=(j.status==='Selesai'?'Selesai':'Proses'); if(o.owner_status==='Selesai')o.status='selesai';
      writeJson(ordersFile,orders);
      res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({ok:true,order:o}));
    } else {
      res.writeHead(404, { 'Content-Type': 'text/plain' }); res.end('Not found');
    }
  });
});

server.on('upgrade', (req, socket) => {
  const url = new URL(req.url, 'http://localhost');
  if (url.pathname !== '/relay') { socket.destroy(); return; }
  if (!wsAccept(req, socket)) return;
  const started = Date.now();
  const session = { callSid: 'local-' + crypto.randomUUID(), from: 'unknown', to: 'unknown', turns: 0, items: [], stage: 'order', transcript: [], closed: false, missCount: 0, fallback: false };
  const say = text => wsSend(socket, { type: 'text', token: text, last: true });
  const finish = (status = 'completed') => {
    if (session.closed) return; session.closed = true;
    const duration = Math.max(1, Math.round((Date.now() - started) / 1000));
    calls.push({ call_sid: session.callSid, from_number: session.from, to_number: session.to, status, duration_sec: duration, turns: session.turns, estimated_cost_usd: Number(((duration / 60) * GUARD.costPerMinuteUsd).toFixed(4)), transcript: session.transcript.join('\n'), fallback: session.fallback||false, miss_count: session.missCount||0, started_at: new Date(started).toISOString(), ended_at: new Date().toISOString() });
    writeJson(callsFile, calls);
  };
  const timer = setTimeout(() => { say(`Maaf, waktu panggilan habis. Terima kasih sudah menghubungi ${SHOP_NAME}.`); wsSend(socket, { type: 'end' }); finish('blocked'); wsClose(socket); }, GUARD.maxCallDurationSec * 1000);
  wsFrames(socket, async raw => {
    let msg; try { msg = JSON.parse(raw); } catch { return; }
    if (msg.type === 'setup') {
      session.callSid = msg.callSid || session.callSid;
      session.from = msg.from || session.from;
      session.to = msg.to || session.to;
      if (GUARD.killSwitch || todayCost() >= GUARD.dailyBudgetUsd || callsTodayFrom(session.from) >= GUARD.maxCallsPerNumberDaily) {
        say('Maaf, layanan pesan suara sedang berhenti sementara. Silakan hubungi kami lewat WhatsApp.');
        wsSend(socket, { type: 'end' }); finish('blocked'); clearTimeout(timer); wsClose(socket);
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
      wsSend(socket, { type: 'end' }); finish('blocked'); clearTimeout(timer); wsClose(socket); return;
    }
    const low = text.toLowerCase();
    if (/\b(menu|apa saja|daftar)\b/.test(low) && session.stage === 'order') {
      say(`Menu ${SHOP_NAME}: ${formatMenuList()}. Buka ${SHOP_HOURS}. Mau pesan apa?`);
      return;
    }
    if (session.stage === 'confirm') {
      if (applyRevision(session,text)) {
        if(!session.items.length){session.stage='order'; say('Baik, item dibatalkan. Mau pesan apa?'); return;}
        const r=summarize(session.items); say(`Diubah. Pesanan Anda: ${r.list}. Total ${rupiah(r.total)}. Apakah sudah betul?`); return;
      }
      if (/\b(ya|iya|betul|benar|oke|ok|setuju|lanjut)\b/.test(low)) {
        const { list, total } = summarize(session.items);
        const order = {
          id: orders.length + 1,
          shop_name: SHOP_NAME,
          call_sid: session.callSid,
          customer_phone: session.from,
          items: session.items,
          total_idr: total,
          status: 'confirmed',
          created_at: new Date().toISOString(),
        };
        orders.push(order); writeJson(ordersFile, orders);
        void notifyWhatsAppWebhook(order, list);
        say(`Siap, pesanan ${list} total ${rupiah(total)} sudah tercatat. Terima kasih.`);
        wsSend(socket, { type: 'end' }); finish('completed'); clearTimeout(timer); wsClose(socket);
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
      if(answer){ session.missCount=0; say(answer); return; }
      session.missCount=(session.missCount||0)+1;
      if(session.missCount>=2){
        session.fallback=true; void notifyFallbackWebhook(session);
        say('Maaf, saya belum menangkap dua kali. Saya kirim format pesanan lewat WhatsApp, atau pemilik akan menghubungi Anda. Terima kasih.');
        wsSend(socket,{type:'end'}); finish('fallback'); clearTimeout(timer); wsClose(socket); return;
      }
      say(`Maaf, saya belum menangkap pesanannya. Sebutkan misalnya: ${sampleOrderHint()}.`);
      return;
    }
    session.missCount=0;
    session.items = items; session.stage = 'confirm';
    const { list, total } = summarize(items);
    say(`Pesanan Anda: ${list}. Total ${rupiah(total)}. Apakah sudah betul?`);
  }, () => { clearTimeout(timer); finish('completed'); });
});

server.listen(PORT, () => console.log(`Conversation Relay backend listening on ${PORT} (${SHOP_NAME})`));
