const base = process.env.BASE || 'http://127.0.0.1:8787';
const voice = await (await fetch(base + '/voice')).text();
console.log('VOICE', voice);
const health = await (await fetch(base + '/health')).json();
console.log('HEALTH', JSON.stringify(health));
const ws = new WebSocket(base.replace('http', 'ws') + '/relay');
const replies = [];
await new Promise((resolve, reject) => {
  ws.onopen = () => {
    ws.send(JSON.stringify({ type: 'setup', callSid: 'CA-test-001', from: '+6281200000000', to: '+10000000000' }));
    ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'dua nasi satu ayam satu teh' }));
  };
  ws.onmessage = ev => {
    const msg = JSON.parse(ev.data);
    replies.push(msg);
    console.log('REPLY', JSON.stringify(msg));
    if (replies.length === 1) ws.send(JSON.stringify({ type: 'prompt', voicePrompt: 'ya betul' }));
    if (msg.type === 'end') { ws.close(); resolve(); }
  };
  ws.onerror = reject;
  setTimeout(() => reject(new Error('timeout')), 8000);
});
const orders = await (await fetch(base + '/orders')).json();
console.log('ORDERS', JSON.stringify(orders.slice(-1)));
if (!voice.includes('ConversationRelay')) throw new Error('TwiML bukan ConversationRelay');
if (!orders.length || orders.at(-1).total_idr !== 55000) throw new Error('Total order salah');
console.log('TEST PASS total=55000');
