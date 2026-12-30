#!/usr/bin/env node

const BASE_URL = 'https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io';
const CALL_SID = `CA_mock_${Date.now()}`;
const SESSION_ID = `VX_mock_${Date.now()}`;
const FROM_NUMBER = '+62895374884648';
const TO_NUMBER = '+15550001234';

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getOrders() {
  const res = await fetch(`${BASE_URL}/orders`);
  const text = await res.text();
  let data;
  try {
    data = JSON.parse(text);
  } catch {
    data = text;
  }
  const list = Array.isArray(data)
    ? data
    : Array.isArray(data?.orders)
      ? data.orders
      : Array.isArray(data?.data)
        ? data.data
        : [];
  return { status: res.status, raw: data, list, count: list.length };
}

async function main() {
  console.log('=== Mock Webhook Twilio ConversationRelay Test ===');
  console.log(`Target: ${BASE_URL}`);
  console.log(`CallSid: ${CALL_SID}\n`);

  // 1. Baseline /orders
  console.log('1) Cek baseline GET /orders...');
  const beforeOrders = await getOrders();
  console.log(`   HTTP ${beforeOrders.status} | Jumlah order awal: ${beforeOrders.count}`);

  // 2. POST /voice
  console.log('\n2) POST /voice (simulasi webhook Twilio)...');
  const formBody = new URLSearchParams({
    CallSid: CALL_SID,
    AccountSid: 'AC_mock_account',
    From: FROM_NUMBER,
    To: TO_NUMBER,
    CallStatus: 'ringing',
    Direction: 'inbound',
  });

  const voiceRes = await fetch(`${BASE_URL}/voice`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: formBody.toString(),
  });
  const twiml = await voiceRes.text();
  console.log(`   HTTP ${voiceRes.status}`);
  console.log(`   TwiML:\n${twiml.trim()}\n`);

  const hasConversationRelay = /<ConversationRelay\b/i.test(twiml);
  const urlMatch = twiml.match(/<ConversationRelay[^>]*\burl=["']([^"']+)["']/i);
  const wsUrl = urlMatch ? urlMatch[1] : null;

  if (!hasConversationRelay || !wsUrl) {
    console.error('FAIL: TwiML tidak mengandung <ConversationRelay url="wss://...">');
    process.exit(1);
  }
  console.log(`   OK: ConversationRelay ditemukan -> ${wsUrl}`);

  // 3. Connect WebSocket
  console.log('\n3) Koneksi WebSocket ke relay...');
  const turns = [];
  let currentBuffer = '';
  let turnResolver = null;
  let idleTimer = null;

  const waitForTurnResponse = (timeoutMs = 20000) =>
    new Promise((resolve) => {
      currentBuffer = '';
      let settled = false;
      const done = (reason) => {
        if (settled) return;
        settled = true;
        clearTimeout(hardTimer);
        clearTimeout(idleTimer);
        turnResolver = null;
        resolve({ text: currentBuffer.trim(), reason });
      };
      const hardTimer = setTimeout(() => done('timeout'), timeoutMs);
      turnResolver = (isLast) => {
        clearTimeout(idleTimer);
        if (isLast) {
          idleTimer = setTimeout(() => done('last'), 600);
        } else {
          idleTimer = setTimeout(() => done('idle'), 2000);
        }
      };
    });

  const ws = new WebSocket(wsUrl);

  await new Promise((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('WebSocket open timeout')), 15000);
    ws.addEventListener('open', () => {
      clearTimeout(t);
      resolve();
    });
    ws.addEventListener('error', (err) => {
      clearTimeout(t);
      reject(new Error(`WebSocket error: ${err?.message || 'connection failed'}`));
    });
  });
  console.log('   OK: WebSocket connected');

  ws.addEventListener('message', (event) => {
    const raw = typeof event.data === 'string' ? event.data : event.data.toString();
    let msg;
    try {
      msg = JSON.parse(raw);
    } catch {
      console.log(`   [WS RAW] ${raw}`);
      return;
    }
    if (msg.type === 'text') {
      const token = msg.token ?? msg.text ?? '';
      currentBuffer += token;
      if (turnResolver) turnResolver(Boolean(msg.last));
    } else {
      console.log(`   [WS EVENT] ${raw}`);
      if (msg.type === 'end' && turnResolver) {
        turnResolver(true);
      }
    }
  });

  // 3a. Send setup
  console.log('\n4) Kirim setup...');
  const setupWait = waitForTurnResponse(5000);
  ws.send(
    JSON.stringify({
      type: 'setup',
      sessionId: SESSION_ID,
      callSid: CALL_SID,
      from: FROM_NUMBER,
      to: TO_NUMBER,
      direction: 'inbound',
    })
  );
  const setupResp = await setupWait;
  if (setupResp.text) {
    console.log(`   [AI Greeting] ${setupResp.text}`);
    turns.push({ step: 'setup', ai: setupResp.text });
  } else {
    console.log('   (Tidak ada greeting otomatis setelah setup, lanjut kirim prompt)');
  }

  // 3b. Send order prompt
  const orderPrompt = 'Saya mau pesan dua nasi, satu ayam, dan satu es teh';
  console.log(`\n5) Kirim prompt pesanan: "${orderPrompt}"`);
  const orderWait = waitForTurnResponse(25000);
  ws.send(
    JSON.stringify({
      type: 'prompt',
      voicePrompt: orderPrompt,
      lang: 'id-ID',
      last: true,
    })
  );
  const orderResp = await orderWait;
  console.log(`   [AI Order Resp] (${orderResp.reason}): ${orderResp.text}`);
  turns.push({ step: 'order', ai: orderResp.text });

  // 3c. Send confirmation prompt
  const confirmPrompt = 'Ya, konfirmasi pesanannya';
  console.log(`\n6) Kirim prompt konfirmasi: "${confirmPrompt}"`);
  const confirmWait = waitForTurnResponse(25000);
  ws.send(
    JSON.stringify({
      type: 'prompt',
      voicePrompt: confirmPrompt,
      lang: 'id-ID',
      last: true,
    })
  );
  const confirmResp = await confirmWait;
  console.log(`   [AI Confirm Resp] (${confirmResp.reason}): ${confirmResp.text}`);
  turns.push({ step: 'confirm', ai: confirmResp.text });

  // Close WS cleanly
  await sleep(1000);
  ws.close();
  await sleep(500);

  // 4. Verify /orders after
  console.log('\n7) Cek GET /orders setelah konfirmasi...');
  const afterOrders = await getOrders();
  console.log(`   HTTP ${afterOrders.status} | Jumlah order akhir: ${afterOrders.count}`);

  const ordersIncreased = afterOrders.count > beforeOrders.count;
  const newestOrder = afterOrders.list[afterOrders.list.length - 1] || afterOrders.list[0] || null;
  const allAiText = turns.map((t) => t.ai).join(' ');
  const aiMentions55000 = /55[\.,]?000|lima puluh lima ribu/i.test(allAiText);
  const orderHas55000 =
    newestOrder &&
    (Number(newestOrder.total) === 55000 ||
      Number(newestOrder.total_price) === 55000 ||
      Number(newestOrder.totalPrice) === 55000 ||
      JSON.stringify(newestOrder).includes('55000'));

  console.log('\n=== RINGKASAN VERIFIKASI ===');
  console.log(`- POST /voice TwiML ConversationRelay : ${hasConversationRelay && wsUrl ? 'PASS' : 'FAIL'}`);
  console.log(`- WebSocket setup + prompt + confirm  : ${orderResp.text && confirmResp.text ? 'PASS' : 'FAIL'}`);
  console.log(`- Total 55000 di respons AI           : ${aiMentions55000 ? 'PASS' : 'FAIL'}`);
  console.log(`- /orders bertambah (${beforeOrders.count} -> ${afterOrders.count})       : ${ordersIncreased ? 'PASS' : 'FAIL'}`);
  console.log(`- Total 55000 di data /orders terbaru : ${orderHas55000 ? 'PASS' : 'FAIL'}`);
  if (newestOrder) {
    console.log(`- Order terbaru:\n${JSON.stringify(newestOrder, null, 2)}`);
  }

  const allPass =
    hasConversationRelay &&
    Boolean(wsUrl) &&
    Boolean(orderResp.text) &&
    Boolean(confirmResp.text) &&
    ordersIncreased &&
    (aiMentions55000 || orderHas55000);

  console.log(`\nSTATUS AKHIR: ${allPass ? 'ALL PASS' : 'FAILED'}`);
  process.exit(allPass ? 0 : 1);
}

main().catch((err) => {
  console.error('ERROR:', err);
  process.exit(1);
});
