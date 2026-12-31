# Warung Voice AI — Final Devpost Submission (Ready to Paste)

> **Status:** Final draft ready to paste into the Devpost submission form (not yet submitted).

---

## Project Name
**Warung Voice AI**

## Tagline (Elevator Pitch)
An affordable Indonesian voice ordering assistant for micro food stalls (*warung*) built with Twilio ConversationRelay, DeepSeek, deterministic pricing, hard cost guardrails, and a live owner dashboard.

## Public Links
- **Public GitHub Repository (MIT License):** https://github.com/ayub222/warung-voice-ai
- **Live Owner Dashboard (Cloady.io):** https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard
- **Interactive Judge Phone Simulator:** `simulator.html` (standalone single-file web simulator in the repository — no phone number or install required)
- **Demo Video:** Locked **Demo v30** (with **English subtitles**)

---

## Inspiration

**The problem in 10 seconds:** the warung owner's hands are busy cooking and serving walk-in customers — phone orders ring out and are lost.

**ROI:** ~**US$0.03 (~Rp500)** telephony + AI captures a **Rp55,000** order (**<1% of revenue**), protected by a hard **US$2/day guardrail** so the owner never gets a surprise bill.
Across Indonesia, millions of small family-run food stalls (*warung*) miss phone orders every day because the owner's hands are busy cooking, plating food, or handling cash. Hiring a dedicated phone cashier is financially out of reach, while typical voice AI agents are either too expensive for Rp5,000–Rp20,000 dishes or prone to hallucinating menu items and prices.

**Warung Voice AI** solves this by answering incoming calls in natural Bahasa Indonesia, parsing everyday speech (such as *"dua nasi, satu ayam, satu es teh"*), computing guaranteed deterministic totals, reading back the order for explicit confirmation, and logging confirmed orders directly to a live Owner Dashboard — all protected by strict cost guardrails designed for micro-business unit economics.

---

## What It Does
- **Indonesian Voice Ordering via Twilio ConversationRelay:** Uses **Twilio ConversationRelay** over persistent WebSockets (`WSS /relay`) for Indonesian speech-to-text (STT), text-to-speech (TTS), and natural barge-in.
- **Deterministic Menu & Pricing Engine (Zero Hallucination):** Parses Indonesian number words and digits (*"satu/dua/tiga"* or *"1/2/3"*) against a fixed, code-enforced menu catalog:
  - Nasi — Rp15,000
  - Ayam — Rp20,000
  - Bakso — Rp18,000
  - Mie — Rp17,000
  - Kopi — Rp8,000
  - Es Teh — Rp5,000
- **Read-Back & Explicit Confirmation:** Automatically computes exact totals (e.g., `2 nasi + 1 ayam + 1 es teh = Rp55,000`), reads the itemized order back to the caller, and only records the order after explicit confirmation.
- **DeepSeek-Powered Warung FAQ Fallback:** Handles open-ended customer questions (menu availability, opening hours, location, Cash/QRIS payment) via **DeepSeek**, while strictly refusing to invent off-menu items or prices.
- **Live Owner Dashboard (Cloady.io):** Real-time visibility into confirmed orders, call logs, recorded revenue (IDR), and daily guardrail telemetry at [https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard](https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard).
- **Hard Cost Guardrails:** Protects micro-businesses from runaway bills with a **$2.00/day budget cap**, **240-second max call duration**, maximum conversation turns per call, per-caller daily rate limit, and an instant kill switch.
- **Zero-Number Judge Simulator (`simulator.html`):** A zero-dependency, responsive browser simulator so judges can immediately test Indonesian voice ordering, deterministic totals, confirmation receipts, and guardrail behavior without dialing a phone number.

---

## Architecture

```mermaid
flowchart LR
    A["Pelanggan Telepon"] --> B["Twilio ConversationRelay
STT/TTS id-ID + Barge-in"]
    B <-->|"WSS /relay"| C["relay-server.mjs
Deterministic parser + $2/day guardrail"]
    C -->|"Open-ended Q&A only"| D["DeepSeek AI"]
    C --> E["Dashboard Pemilik"]
    C --> F["Notif WhatsApp"]
```

---

## How We Built It
1. **Telephony & Voice Layer:** Built around **Twilio ConversationRelay** to manage call signaling, Indonesian STT/TTS, and live barge-in over a persistent WebSocket (`WSS /relay`).
2. **Backend & Deterministic Pricing:** Implemented a lightweight **Node.js WebSocket backend** hosted live on **Cloady.io**, strictly separating *order parsing and pricing* (100% deterministic code) from *open-ended Q&A* (handled by **DeepSeek**).
3. **Cost Protection First:** Enforced runtime guardrails inside the call loop — a **$2.00/day** daily spend ceiling, **240-second** max call duration, max turns per call, per-caller rate limiting, and an owner kill switch.
4. **Lightweight Zero-CDN Frontend:** Built both the **Live Owner Dashboard** and the **Interactive Phone Simulator (`simulator.html`)** with pure HTML5, CSS3, and vanilla JavaScript so they load fast on low-end mobile devices.
5. **End-to-End Verification:** Verified the live backend and webhook pipeline using `mock-webhook-test.mjs`, confirming a full order lifecycle (`orders: 1`, `calls: 1`, `total: Rp55,000` for `2 nasi + 1 ayam + 1 es teh`).

---

## Honest Deployment & Testing Status (Transparency Note for Judges)
- **Live & Verified Today:** The Node.js ConversationRelay backend, WebSocket `/relay` handler, deterministic Indonesian pricing engine, DeepSeek FAQ fallback, cost guardrails (`$2.00/day`, `240s`), and **Live Owner Dashboard** ([https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard](https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard)) are live and publicly accessible.
- **Edge-Case Tests Passed (local):** `test-edge.mjs` 10/10 — local terms (*nasgor gak pake kecap*, *teh tawar anget*), mid-order revision (*ganti ayam jadi bakso*, *batal tehnya*), 2x-miss fallback to WhatsApp order format/owner, barge-in TwiML, first-reply latency ~30ms locally (deterministic path; live DeepSeek/STT latency still to measure on a real call).
- **Mock Webhook Verification Passed:** Running `mock-webhook-test.mjs` against the backend passed end-to-end with **`orders: 1`**, **`calls: 1`**, and **`total: Rp55,000`**.
- **PSTN Phone Number Status (Honest Disclosure):** Provisioning a live Twilio PSTN phone number is currently **pending Twilio promotional credit after January 4**. Our Twilio account balance is currently **$0.00**, so **no live PSTN phone calls have been placed yet**.
- **How Judges Can Experience It Now:**
  - Watch the locked **Demo v30** video with **English subtitles**.
  - Inspect the **Live Owner Dashboard** on Cloady.io.
  - Open **`simulator.html`** from the public GitHub repository in any browser to test the complete Indonesian ordering flow (*"dua nasi, satu ayam, satu es teh"* -> `Rp55,000`) immediately without needing a phone number.

---

## Challenges We Ran Into
- **Micro-Business Unit Economics:** Keeping per-order voice AI costs viable for small food stalls selling Rp5,000–Rp20,000 items.
- **Zero-Hallucination Accuracy:** Parsing casual Indonesian quantities reliably without ever inventing menu items or miscalculating totals.
- **Runaway Call Cost Protection:** Enforcing strict **$2.00/day** and **240-second** guardrails inside a real-time WebSocket call session.
- **Free-Tier WebSocket Hosting:** Deploying a persistent `WSS` backend and live dashboard without requiring a credit card upfront.

---

## Accomplishments That We're Proud Of
- Live **Twilio ConversationRelay** Node.js backend and **Owner Dashboard** deployed on **Cloady.io** with **DeepSeek** FAQ fallback.
- Passing end-to-end **mock webhook smoke test** (`mock-webhook-test.mjs`) verifying **`orders: 1`**, **`calls: 1`**, and **`total: Rp55,000`**.
- Strict built-in cost guardrails (**$2.00/day** budget cap, **240s** max call duration, turn cap, rate limit, and kill switch).
- Locked **Demo v30** with **English subtitles** plus a standalone **Interactive Phone Simulator (`simulator.html`)** for immediate judge testing.
- Clean, MIT-licensed public repository: [https://github.com/ayub222/warung-voice-ai](https://github.com/ayub222/warung-voice-ai).

---

## What We Learned
Voice AI for micro-businesses must be judged first on **cost per completed order** and **pricing accuracy**, not just conversational fluency. Keeping menu parsing and totals 100% deterministic — while pairing DeepSeek for open-ended FAQ and hard `$2.00/day` / `240s` guardrails — makes voice automation practical for real-world *warung* owners.

---

## What's Next for Warung Voice AI
- Activate the live **Twilio PSTN phone number** once promotional credit is approved after **January 4** and run live Indonesian PSTN call tests to tune voice pacing and barge-in.
- Send instant confirmed order notifications to the *warung* owner via **WhatsApp**.
- Support **multi-warung onboarding** with customizable menus, opening hours, and dynamic **QRIS payment links**.
- Add **kitchen print / audio chime alerts** directly in the Owner Dashboard when a new order is confirmed.

---

## Built With
`twilio`, `conversationrelay`, `deepseek`, `nodejs`, `websockets`, `javascript`, `html5`, `css3`, `cloady`, `voice-ai`, `indonesia`
