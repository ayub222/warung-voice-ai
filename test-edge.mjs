// Edge-case warung tests: local terms, revision, 2x-miss fallback, TwiML barge-in.
// Run: PORT=18788 node relay-server.mjs &  BASE=http://127.0.0.1:18788 node test-edge.mjs
const base = process.env.BASE || 'http://127.0.0.1:18788';
let pass = 0, fail = 0;
const check = (name, cond, extra='') => { console.log((cond?'PASS':'FAIL'), name, extra); cond?pass++:fail++; };

const voice = await (await fetch(base + '/voice')).text();
check('TwiML interruptible (barge-in)', voice.includes('interruptible="true"'));
check('TwiML welcomeGreetingInterruptible', voice.includes('welcomeGreetingInterruptible="true"'));
check('TwiML id-ID tts+transcription', voice.includes('ttsLanguage="id-ID"') && voice.includes('transcriptionLanguage="id-ID"'));
check('TwiML hints istilah lokal', voice.includes('nasgor'));

async function convo(prompts, from) {
  const ws = new WebSocket(base.replace('http','ws') + '/relay');
  const replies = []; const t0 = Date.now(); let firstMs = null;
  await new Promise((resolve, reject) => {
    let i = 0;
    ws.onopen = () => { ws.send(JSON.stringify({type:'setup',callSid:'CA-edge-'+from,from,to:'+1000'}));
      ws.send(JSON.stringify({type:'prompt',voicePrompt:prompts[0]})); };
    ws.onmessage = ev => { const m = JSON.parse(ev.data);
      if (m.type === 'text') { if (firstMs===null) firstMs = Date.now()-t0; replies.push(m.token);
        i++; if (i < prompts.length) ws.send(JSON.stringify({type:'prompt',voicePrompt:prompts[i]})); }
      if (m.type === 'end') { ws.close(); resolve(); } };
    ws.onerror = reject; setTimeout(()=>{try{ws.close()}catch{}; resolve();}, 6000);
  });
  return { replies, firstMs };
}

// 1. Istilah lokal: nasgor gak pake kecap + teh tawar anget
let r = await convo(['satu nasgor gak pake kecap, satu teh tawar anget','ya betul'], '+6281200000011');
check('nasgor+teh tawar anget dipahami', r.replies.join(' ').includes('tanpa kecap') && r.replies.join(' ').includes('tawar'), r.replies[0]||'');
check('latensi balasan pertama lokal <1200ms', r.firstMs !== null && r.firstMs < 1200, r.firstMs+'ms');

// 2. Revisi mendadak: ganti ayam jadi bakso, lalu batal teh
r = await convo(['dua nasi satu ayam satu teh','eh ganti ayamnya jadi bakso','batal tehnya','ya betul'], '+6281200000012');
check('revisi ganti ayam->bakso', (r.replies[1]||'').includes('Bakso'), r.replies[1]||'');
check('revisi batal teh', !(r.replies[2]||'').includes('Es teh') && (r.replies[2]||'').includes('Rp48.000'), r.replies[2]||'');

// 3. Fallback 2x gagal paham -> WhatsApp format / pemilik
r = await convo(['blabla zzz qqq','xyzzy plugh foobar'], '+6281200000013');
check('fallback 2x miss -> WA/pemilik', r.replies.join(' ').includes('WhatsApp'), r.replies.at(-1)||'');
const calls = await (await fetch(base + '/calls')).json();
check('call log flag fallback', calls.some(c => c.fallback === true && c.miss_count >= 2));

console.log(`EDGE TEST ${pass}/${pass+fail} PASS`);
if (fail) process.exit(1);
