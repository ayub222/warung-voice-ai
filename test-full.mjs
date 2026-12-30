#!/usr/bin/env node
/**
 * Automated End-to-End Test Suite for Warung Voice AI Backend
 * Target: https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io
 */

const BASE_URL = process.env.WARUNG_BASE_URL || "https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io";
const WS_URL = BASE_URL.replace(/^http/, "ws") + "/relay";
const TIMEOUT_MS = 12000;

const RUN_ID = Date.now();
const randomPhone = () => {
  const suffix = String(Math.floor(10000000 + Math.random() * 89999999));
  return `+62812${suffix}`;
};

const results = [];

function recordResult(name, passed, detail = "") {
  results.push({ name, passed, detail });
  const badge = passed ? "PASS" : "FAIL";
  const suffix = detail ? ` — ${detail}` : "";
  console.log(`[${badge}] ${name}${suffix}`);
}

async function runTest(name, fn) {
  try {
    const detail = await fn();
    recordResult(name, true, detail || "");
  } catch (err) {
    recordResult(name, false, err?.message || String(err));
  }
}

function assert(condition, message) {
  if (!condition) {
    throw new Error(message);
  }
}

async function fetchWithTimeout(path, options = {}) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(`${BASE_URL}${path}`, {
      ...options,
      signal: controller.signal,
    });
    return res;
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Helper session for Twilio ConversationRelay WebSocket (/relay)
 */
class RelaySession {
  constructor(callSid, fromNumber, toNumber = "+10000000000") {
    this.callSid = callSid;
    this.fromNumber = fromNumber;
    this.toNumber = toNumber;
    this.ws = null;
    this.queue = [];
    this.waiters = [];
    this.closed = false;
    this.intentionalClose = false;
    this.fatalError = null;
  }

  connect() {
    return new Promise((resolve, reject) => {
      const ws = new WebSocket(WS_URL);
      this.ws = ws;

      const timer = setTimeout(() => {
        this.close();
        reject(new Error(`WebSocket connect timeout (${TIMEOUT_MS}ms)`));
      }, TIMEOUT_MS);

      ws.addEventListener("open", () => {
        clearTimeout(timer);
        ws.send(
          JSON.stringify({
            type: "setup",
            callSid: this.callSid,
            from: this.fromNumber,
            to: this.toNumber,
          })
        );
        resolve();
      });

      ws.addEventListener("message", (event) => {
        let msg;
        try {
          msg = JSON.parse(String(event.data));
        } catch {
          msg = { type: "raw", raw: String(event.data) };
        }
        if (this.waiters.length > 0) {
          const waiter = this.waiters.shift();
          waiter.resolve(msg);
        } else {
          this.queue.push(msg);
        }
      });

      ws.addEventListener("error", () => {
        if (!this.intentionalClose && !this.closed) {
          this.fatalError = new Error("WebSocket error");
          while (this.waiters.length > 0) {
            this.waiters.shift().reject(this.fatalError);
          }
        }
      });

      ws.addEventListener("close", () => {
        clearTimeout(timer);
        this.closed = true;
        while (this.waiters.length > 0) {
          this.waiters.shift().resolve({ type: "__closed__" });
        }
      });
    });
  }

  nextMessage(timeoutMs = TIMEOUT_MS) {
    if (this.queue.length > 0) {
      return Promise.resolve(this.queue.shift());
    }
    if (this.closed) {
      return Promise.resolve({ type: "__closed__" });
    }
    if (this.fatalError) {
      return Promise.reject(this.fatalError);
    }
    return new Promise((resolve, reject) => {
      const waiter = {
        resolve: (val) => {
          clearTimeout(timer);
          resolve(val);
        },
        reject: (err) => {
          clearTimeout(timer);
          reject(err);
        },
      };
      const timer = setTimeout(() => {
        const idx = this.waiters.indexOf(waiter);
        if (idx >= 0) this.waiters.splice(idx, 1);
        reject(new Error(`Timeout menunggu balasan /relay (${timeoutMs}ms)`));
      }, timeoutMs);
      this.waiters.push(waiter);
    });
  }

  async sendPrompt(voicePrompt) {
    assert(this.ws && this.ws.readyState === WebSocket.OPEN, "WebSocket tidak terbuka");
    this.ws.send(
      JSON.stringify({
        type: "prompt",
        voicePrompt,
      })
    );

    const tokens = [];
    let ended = false;
    while (true) {
      const msg = await this.nextMessage();
      if (msg.type === "text") {
        if (typeof msg.token === "string") tokens.push(msg.token);
        if (msg.last === true) break;
      } else if (msg.type === "end") {
        ended = true;
        break;
      } else if (msg.type === "__closed__") {
        break;
      }
    }

    return {
      text: tokens.join("").trim(),
      ended,
    };
  }

  async close() {
    if (!this.ws) return;
    this.intentionalClose = true;
    try {
      if (this.ws.readyState === WebSocket.OPEN || this.ws.readyState === WebSocket.CONNECTING) {
        this.ws.close();
      }
    } catch {
      // ignore close errors
    }
    // Give server a brief moment to persist call/order state on close
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function main() {
  console.log(`=== Warung Voice AI Live Test Suite ===`);
  console.log(`Target: ${BASE_URL}`);
  console.log(`Run ID: ${RUN_ID}\n`);

  let healthData = null;

  // 1. Health
  await runTest("1. Health endpoint (/health)", async () => {
    const res = await fetchWithTimeout("/health");
    assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
    healthData = await res.json();
    assert(healthData.ok === true, `Expected ok=true, got ${JSON.stringify(healthData.ok)}`);
    assert(
      healthData.service === "twilio-conversation-relay",
      `Unexpected service: ${healthData.service}`
    );
    return `ok=${healthData.ok}, service=${healthData.service}`;
  });

  // 2. Guardrail budget US$2
  await runTest("2. Guardrail budget US$2", async () => {
    assert(healthData && healthData.guardrails, "Data guardrails tidak ditemukan di /health");
    const budget = healthData.guardrails.dailyBudgetUsd;
    assert(budget === 2, `Expected dailyBudgetUsd=2, got ${budget}`);
    return `dailyBudgetUsd=${budget} USD`;
  });

  // 3. Durasi 240
  await runTest("3. Guardrail durasi maksimal 240 detik", async () => {
    assert(healthData && healthData.guardrails, "Data guardrails tidak ditemukan di /health");
    const maxDuration = healthData.guardrails.maxCallDurationSec;
    assert(maxDuration === 240, `Expected maxCallDurationSec=240, got ${maxDuration}`);
    return `maxCallDurationSec=${maxDuration}s`;
  });

  // 4. TwiML ConversationRelay id-ID
  await runTest("4. TwiML ConversationRelay id-ID (/voice)", async () => {
    const body = new URLSearchParams({
      CallSid: `CA-voice-${RUN_ID}`,
      From: randomPhone(),
    });
    const res = await fetchWithTimeout("/voice", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: body.toString(),
    });
    assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
    const contentType = res.headers.get("content-type") || "";
    assert(contentType.includes("xml"), `Expected XML content-type, got ${contentType}`);
    const xml = await res.text();
    assert(xml.includes("<Response>") && xml.includes("<Connect>"), "TwiML tidak mengandung <Response><Connect>");
    assert(xml.includes("<ConversationRelay"), "TwiML tidak mengandung <ConversationRelay>");
    assert(xml.includes('language="id-ID"'), 'TwiML tidak mengandung language="id-ID"');
    assert(xml.includes("/relay"), "TwiML tidak mengandung URL /relay");
    return `XML valid, ConversationRelay language="id-ID"`;
  });

  // 5. Menu nasi 15000
  await runTest("5. Menu nasi 15000 (/menu)", async () => {
    const res = await fetchWithTimeout("/menu");
    assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
    const menu = await res.json();
    assert(menu && menu.nasi, "Item 'nasi' tidak ada di /menu");
    assert(menu.nasi.price === 15000, `Expected nasi.price=15000, got ${menu.nasi.price}`);
    return `nasi=${menu.nasi.name} Rp${menu.nasi.price}`;
  });

  // 6. Dashboard
  await runTest("6. Dashboard HTML (/dashboard)", async () => {
    const res = await fetchWithTimeout("/dashboard");
    assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
    const contentType = res.headers.get("content-type") || "";
    assert(contentType.includes("text/html"), `Expected text/html, got ${contentType}`);
    const html = await res.text();
    assert(/<html/i.test(html) && /dashboard/i.test(html), "Konten HTML dashboard tidak valid");
    assert(/warung voice ai/i.test(html), "Judul Warung Voice AI tidak ditemukan di dashboard");
    return `HTTP 200, HTML ${html.length} bytes`;
  });

  // 7. Tanya menu via WS /relay
  await runTest("7. Tanya menu (/relay)", async () => {
    const session = new RelaySession(`CA-menu-${RUN_ID}`, randomPhone());
    try {
      await session.connect();
      const { text } = await session.sendPrompt("menu apa saja");
      assert(text.length > 0, "Balasan kosong untuk tanya menu");
      const lower = text.toLowerCase();
      assert(
        lower.includes("nasi") && lower.includes("ayam") && lower.includes("teh"),
        `Balasan menu tidak lengkap: "${text}"`
      );
      return `"${text}"`;
    } finally {
      await session.close();
    }
  });

  // 8. Jam buka via WS /relay
  await runTest("8. Jam buka (/relay)", async () => {
    const session = new RelaySession(`CA-hours-${RUN_ID}`, randomPhone());
    try {
      await session.connect();
      const { text } = await session.sendPrompt("jam buka berapa");
      assert(text.length > 0, "Balasan kosong untuk tanya jam buka");
      const lower = text.toLowerCase();
      assert(
        lower.includes("buka") || lower.includes("jam") || /\d/.test(lower),
        `Balasan tidak menjelaskan jam buka: "${text}"`
      );
      return `"${text}"`;
    } finally {
      await session.close();
    }
  });

  // 9 & 10. Pesanan dua nasi satu ayam satu teh total 55000 + Konfirmasi
  const orderCallSid = `CA-order-${RUN_ID}`;
  const orderSession = new RelaySession(orderCallSid, randomPhone());
  let orderSessionConnected = false;

  await runTest("9. Pesanan dua nasi satu ayam satu teh total 55000 (/relay)", async () => {
    await orderSession.connect();
    orderSessionConnected = true;
    const { text } = await orderSession.sendPrompt("dua nasi satu ayam satu teh");
    assert(text.length > 0, "Balasan kosong untuk pesanan");
    const lower = text.toLowerCase();
    const mentions55k =
      lower.includes("55000") ||
      lower.includes("55.000") ||
      lower.includes("55,000") ||
      lower.includes("lima puluh lima ribu");
    assert(mentions55k, `Total 55000 tidak disebut di balasan: "${text}"`);
    assert(
      lower.includes("nasi") && lower.includes("ayam") && lower.includes("teh"),
      `Item pesanan tidak lengkap di balasan: "${text}"`
    );
    return `"${text}"`;
  });

  await runTest("10. Konfirmasi pesanan (/relay)", async () => {
    try {
      assert(orderSessionConnected, "Sesi pesanan belum tersambung");
      const { text } = await orderSession.sendPrompt("ya betul");
      assert(text.length > 0, "Balasan kosong untuk konfirmasi pesanan");
      const lower = text.toLowerCase();
      const confirmed =
        lower.includes("catat") ||
        lower.includes("konfirmasi") ||
        lower.includes("proses") ||
        lower.includes("terima kasih") ||
        lower.includes("diterima") ||
        lower.includes("siap") ||
        lower.includes("pesanan");
      assert(confirmed, `Balasan tidak menunjukkan konfirmasi: "${text}"`);
      return `"${text}"`;
    } finally {
      await orderSession.close();
    }
  });

  // 11. Batal pesanan via WS /relay
  const cancelCallSid = `CA-cancel-${RUN_ID}`;
  await runTest("11. Batal pesanan (/relay)", async () => {
    const session = new RelaySession(cancelCallSid, randomPhone());
    try {
      await session.connect();
      const first = await session.sendPrompt("satu bakso");
      assert(first.text.length > 0, "Balasan kosong saat pesan bakso sebelum batal");
      const second = await session.sendPrompt("tidak batal");
      assert(second.text.length > 0, "Balasan kosong untuk pembatalan");
      const lower = second.text.toLowerCase();
      const cancelled =
        lower.includes("batal") ||
        lower.includes("tidak jadi") ||
        lower.includes("ulang") ||
        lower.includes("hapus") ||
        lower.includes("baik");
      assert(cancelled, `Balasan tidak menunjukkan pembatalan: "${second.text}"`);
      return `"${second.text}"`;
    } finally {
      await session.close();
    }
  });

  // 12. Orders array (/orders)
  await runTest("12. Orders array (/orders)", async () => {
    const res = await fetchWithTimeout("/orders");
    assert(res.status === 200, `Expected HTTP 200, got ${res.status}`);
    const orders = await res.json();
    assert(Array.isArray(orders), `Expected array dari /orders, got ${typeof orders}`);
    assert(orders.length > 0, "Array /orders kosong");

    const matchedOrder = orders.find((o) => o.call_sid === orderCallSid);
    assert(matchedOrder, `Pesanan terkonfirmasi (${orderCallSid}) tidak ditemukan di /orders`);
    assert(
      matchedOrder.total_idr === 55000,
      `Expected total_idr=55000 pada order ${orderCallSid}, got ${matchedOrder.total_idr}`
    );
    assert(
      matchedOrder.status === "confirmed",
      `Expected status="confirmed", got ${matchedOrder.status}`
    );

    const cancelledOrder = orders.find((o) => o.call_sid === cancelCallSid);
    assert(!cancelledOrder, `Pesanan yang dibatalkan (${cancelCallSid}) seharusnya tidak tercatat di /orders`);

    return `Array valid (total ${orders.length} order), order ${orderCallSid} total_idr=${matchedOrder.total_idr} status=${matchedOrder.status}, batal tidak tersimpan`;
  });

  // Summary
  const passedCount = results.filter((r) => r.passed).length;
  const failedCount = results.length - passedCount;
  console.log(`\n=== SUMMARY ===`);
  console.log(`TOTAL: ${passedCount}/${results.length} PASS, ${failedCount} FAIL`);

  if (failedCount > 0) {
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error("Fatal error:", err);
  process.exitCode = 1;
});
