# Warung Voice AI

Real-time Indonesian voice ordering agent for small food businesses (*warung*), built for the **Twilio Voice AI Hackathon** with a zero-dependency Node.js backend, deterministic order pricing, **DeepSeek AI** fallback, a **Neon** owner dashboard, and **WhatsApp** order notifications.

**Live Demo (Neon Dashboard):** https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard

---

## The Problem (10 seconds)

The warung owner's hands are busy cooking and serving walk-in customers — so phone orders ring out and are lost. Warung Voice AI answers every call in Bahasa Indonesia, takes the order, and puts it on the owner's dashboard.

## Unit Economics (ROI)

One completed voice order costs about **US$0.03 (~Rp500)** in telephony + AI to capture a **Rp55,000** order — **under 1% of revenue** — with a hard **US$2/day guardrail** (plus 240s max call, per-number cap, kill switch) so the owner can never be surprised by a bill.

## Architecture

```mermaid
flowchart LR
  Caller["Pelanggan Telepon"] --> Twilio["Twilio ConversationRelay\nSTT/TTS id-ID + Barge-in"]
  Twilio <-->|WSS /relay| Relay["relay-server.mjs\nDeterministic parser + guardrails"]
  Relay -->|Open-ended Q&A only| DeepSeek["DeepSeek AI\n(timeout 1.2s, 1 short sentence)"]
  Relay --> Dash["Dashboard Pemilik"]
  Relay --> WA["Notif WhatsApp\n(order + fallback format)"]
```

Voice config: `language`/`ttsLanguage`/`transcriptionLanguage` = `id-ID`, `interruptible` + `welcomeGreetingInterruptible` = true (barge-in), menu hints for STT. No specific TTS voice ID is hard-coded (avoids an invalid voice); set `TTS_VOICE` env only after verifying a voice on the live Twilio account. Local terms (`nasgor gak pake kecap`, `teh tawar anget`), mid-order revisions (`ganti ayam jadi bakso`, `batal tehnya`), and a 2x-miss fallback to a WhatsApp order format / owner handoff are covered by `test-edge.mjs` (10/10 local). **Live PSTN call is not yet proven — waiting for the Twilio promo number (balance US$0).**

---

## Key Features

- **Twilio Voice & ConversationRelay (`id-ID`):** Handles real-time bidirectional voice sessions over WebSocket (`WS /relay`) with Bahasa Indonesia speech recognition, text-to-speech, and interruption (barge-in) support.
- **Deterministic Order Engine + DeepSeek AI Fallback:** Parses Indonesian quantities (`satu`–`sepuluh` and digits) and menu SKUs deterministically with two-step caller confirmation so prices and IDR totals never hallucinate. Unmatched or open-ended questions fall back to rule-based store FAQs and **DeepSeek AI** via an OpenAI-compatible Chat Completions API.
- **Neon Owner Dashboard (`/dashboard`):** Live operational dashboard tracking confirmed orders, call history, recorded revenue (IDR), estimated daily cost, and service/guardrail status.
- **Per-Warung Menu & Multi-Tenant Config:** Configure `SHOP_NAME`, `SHOP_HOURS`, and `MENU_JSON` per shop via environment variables—no code changes required. Invalid or empty `MENU_JSON` safely falls back to the built-in default menu, and shop settings automatically propagate to greetings, FAQs, and DeepSeek prompts.
- **Non-Blocking WhatsApp Webhook:** Sends confirmed orders as structured JSON (`event`, `shop_name`, `shop_hours`, `order`, `summary`) via async HTTP `POST` to `WHATSAPP_WEBHOOK_URL` with a bounded timeout and isolated error handling so webhook failures never block order confirmation.
- **Built-In Cost & Abuse Guardrails:** Enforces daily/monthly USD budget caps, max call duration, max turns per call, per-number daily call limits, and an instant `KILL_SWITCH`.
- **Zero-Dependency Node.js Runtime:** Uses native `node:http` and `node:crypto` (minimal RFC6455 WebSocket server) for fast cold starts and low memory overhead.

---

## Architecture

```mermaid
flowchart LR
  Caller["Caller (Phone / PSTN)"] -->|Inbound Call| Twilio["Twilio Voice + ConversationRelay"]
  Twilio -->|POST /voice| Server["relay-server.mjs (Node.js HTTP + WS)"]
  Server -->|TwiML ConversationRelay| Twilio
  Twilio <-->|WSS /relay| Server

  Server --> Guard["Cost & Abuse Guardrails"]
  Guard --> Parser["Deterministic Order Parser"]
  Parser -->|Unmatched| FAQ["Store FAQ -> DeepSeek AI Fallback"]

  Parser -->|Confirmed Order| Store["Local JSON Store (orders / calls)"]
  Parser -.->|Async JSON POST| WA["Owner WhatsApp Webhook"]
  Owner["Warung Owner"] -->|GET /dashboard| Server
```

For full sequence diagrams and security notes, see [ARCHITECTURE.md](./ARCHITECTURE.md).

---

## Endpoints

| Method / Protocol | Path | Description |
| :--- | :--- | :--- |
| `GET` / `POST` | `/voice` | Returns TwiML connecting inbound calls to `<ConversationRelay>` (`id-ID`) |
| `WS` / `WSS` | `/relay` | Handles ConversationRelay `setup`, `prompt`, `text`, and `end` messages |
| `GET` | `/dashboard` | Live Neon owner dashboard (orders, calls, revenue, cost, status) |
| `GET` | `/health` | Service health, guardrail state, and boolean webhook status (no secrets exposed) |
| `GET` | `/shop` | Active warung metadata (`SHOP_NAME`, `SHOP_HOURS`) |
| `GET` | `/menu` | Active per-warung menu and IDR prices |
| `GET` | `/orders` | Recorded confirmed orders |
| `GET` | `/calls` | Recorded call logs, duration, and estimated cost |

---

## Run Locally & Tests

Requires **Node.js 18+** (no `npm install` needed).

```bash
# 1. Copy environment template and configure optional variables
cp .env.example .env

# 2. Start the HTTP + WebSocket server
node relay-server.mjs

# 3. Run the automated end-to-end test suite (in another terminal)
node test-relay.mjs
node test-edge.mjs   # edge-case warung: istilah lokal, revisi, fallback 2x
```

### Automated Verification: `12/12` Passing
`node test-relay.mjs` validates **12/12** end-to-end scenarios covering:
- TwiML `/voice` response and ConversationRelay WebSocket handshake
- Deterministic Indonesian quantity/SKU parsing and exact IDR pricing (e.g., `2 nasi + 1 ayam + 1 es teh = Rp55,000`)
- Two-step confirmation flow and order/call persistence
- Per-warung `SHOP_NAME`, `SHOP_HOURS`, and `MENU_JSON` overrides with safe fallback
- FAQ / DeepSeek AI fallback handling
- Cost & abuse guardrails (budget caps, turn limits, per-number cap, kill switch)
- Fault-tolerant WhatsApp webhook delivery and `/health`, `/shop`, `/menu`, `/orders`, `/calls`, `/dashboard` endpoints

---

## Environment Variables

Configure via `.env` or your hosting provider's environment settings. **Never commit real keys or webhook secrets.**

| Variable | Required | Example / Placeholder | Purpose |
| :--- | :---: | :--- | :--- |
| `PORT` | No | `8787` | HTTP/WebSocket listen port |
| `PUBLIC_WSS_URL` | Prod | `wss://<your-host>/relay` | Public WebSocket URL embedded in TwiML |
| `SHOP_NAME` | No | `Warung Mbak Sari` | Shop name used in voice greetings, FAQs, and webhooks |
| `SHOP_HOURS` | No | `08:00 - 21:00 WIB` | Opening hours for voice FAQ and dashboard |
| `MENU_JSON` | No | `[{"id":"nasi","name":"Nasi Putih","price":10000}]` | Per-warung JSON menu override (falls back safely if invalid) |
| `LLM_BASE_URL` | No | `https://api.deepseek.com/v1` | OpenAI-compatible base URL for DeepSeek AI fallback |
| `LLM_MODEL` | No | `deepseek-chat` | Model ID for open-ended customer queries |
| `LLM_API_KEY` | No | `sk-your-deepseek-key` | API key for DeepSeek AI (omit to run 100% deterministic/FAQ) |
| `WHATSAPP_WEBHOOK_URL` | No | `https://<your-webhook-host>/order` | Async webhook URL for confirmed order alerts |
| `DAILY_BUDGET_USD` | No | `1.00` | Daily spend cap before new calls are blocked |
| `MONTHLY_BUDGET_USD` | No | `10.00` | Monthly spend cap |
| `MAX_CALL_DURATION_SEC` | No | `180` | Max duration per call in seconds |
| `MAX_TURNS` | No | `12` | Max conversation turns per call |
| `MAX_CALLS_PER_NUMBER_DAILY` | No | `5` | Daily call limit per caller phone number |
| `KILL_SWITCH` | No | `0` | Set to `1` to immediately reject new calls |

---

## Current Status & Transparency

- **Live & Verified:** Deployed live backend and Neon dashboard (`https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard`), deterministic order engine, DeepSeek AI integration, per-warung menu config, WhatsApp webhook support, cost guardrails, and **12/12** passing automated ConversationRelay tests.
- **Twilio Phone Number (Honest Status):** Live PSTN phone number provisioning is **pending Twilio's US$25 hackathon promotional credit review (expected after January 4, 2027)**. The Twilio account balance is currently **US$0**, so **no live PSTN phone calls have been placed or received yet**. All ConversationRelay call flows have been verified end-to-end via the automated WebSocket test harness (`test-relay.mjs`); once the promotional credit is approved, connecting a live Twilio number only requires pointing its Voice webhook to `POST /voice`.

---

## License

MIT
