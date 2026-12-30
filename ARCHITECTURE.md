# Warung Voice AI — System Architecture

## Overview

**Warung Voice AI** is a zero-dependency Node.js backend that turns standard phone calls into automated, low-latency food orders for Indonesian neighborhood food stalls (*warung*). Built on **Twilio Voice** and **Twilio ConversationRelay**, it answers callers in Bahasa Indonesia, captures structured item orders deterministically, answers store FAQs (with optional LLM fallback), enforces strict cost/abuse guardrails, persists order and call logs locally, and pushes confirmed orders to the shop owner's WhatsApp via a non-blocking webhook.

## High-Level Architecture

```mermaid
flowchart LR
  Caller["Caller (Phone / PSTN)"] -->|Inbound Call| Twilio["Twilio Voice + ConversationRelay"]
  Twilio -->|HTTP /voice| Server["relay-server.mjs (Node.js HTTP + RFC6455 WS)"]
  Server -->|TwiML ConversationRelay| Twilio
  Twilio <-->|Bi-directional WS /relay| Server

  subgraph Core["Voice Processing Pipeline"]
    Guard["Cost & Abuse Guardrails"]
    Parser["Deterministic Order & Qty Parser"]
    FAQ["Rule-Based Store FAQ"]
    LLM["Optional OpenAI-Compatible LLM"]
  end

  Server --> Guard
  Guard --> Parser
  Parser -->|Unmatched utterance| FAQ
  FAQ -->|Fallback| LLM

  Parser -->|Confirmed Order| Store["Local JSON Store (data/orders.json, data/calls.json)"]
  Parser -.->|Async Fire-and-Forget JSON POST| WA["Owner WhatsApp Webhook (WHATSAPP_WEBHOOK_URL)"]
  Owner["Warung Owner / Ops"] -->|GET /health /shop /menu /orders /calls /dashboard| Server
```

## Call & Order Lifecycle

```mermaid
sequenceDiagram
  participant C as Caller
  participant T as Twilio ConversationRelay
  participant S as relay-server.mjs
  participant D as data/*.json
  participant W as WhatsApp Webhook

  C->>T: Dials Warung phone number
  T->>S: GET/POST /voice
  S-->>T: TwiML <ConversationRelay url="wss://.../relay" language="id-ID" />
  T->>S: WS Upgrade /relay + {type: "setup"}
  S->>S: Check kill switch, daily budget, per-number daily cap
  C->>T: Speaks order ("dua nasi dan satu es teh")
  T->>S: {type: "prompt", voicePrompt: "..."}
  S->>S: Parse SKU & quantities against active MENU
  S-->>T: Confirmation prompt with itemized total (IDR)
  C->>T: "Ya, betul"
  T->>S: {type: "prompt", voicePrompt: "Ya, betul"}
  S->>D: Persist confirmed order to orders.json
  S--)W: Best-effort POST order JSON (isolated try/catch + timeout)
  S-->>T: Order confirmed + {type: "end"}
  S->>D: Persist call transcript, duration, and cost to calls.json
```

## Key Components

1. **Zero-Dependency HTTP + WebSocket Server (`relay-server.mjs`)**
   - Implements a minimal RFC6455 text-frame WebSocket server directly on `node:http` and `node:crypto`, eliminating external npm dependencies for fast cold starts and minimal RAM/CPU usage.
   - Exposes operational endpoints: `/voice` (TwiML), `/relay` (WebSocket), `/health`, `/shop`, `/menu`, `/orders`, `/calls`, and `/dashboard`.

2. **Per-Warung Multi-Tenant Configuration**
   - Configured cleanly via environment variables without code edits: `SHOP_NAME`, `SHOP_HOURS`, and optional `MENU_JSON`.
   - `MENU_JSON` is validated on startup; malformed or empty overrides automatically fall back to the built-in default menu so deployments stay resilient.
   - Dynamic shop name, opening hours, and menu items propagate automatically into TwiML greetings, voice menu readouts, FAQ responses, and LLM system prompts.

3. **Deterministic-First Order Engine + Optional LLM Fallback**
   - Recognizes Indonesian numeric words (`satu`–`sepuluh`) and digits paired with menu SKUs to avoid LLM hallucinations on prices and totals.
   - Uses a two-step state machine (`order` -> `confirm`) so callers explicitly verify items and total IDR before recording.
   - Only falls back to rule-based FAQs and an optional OpenAI-compatible chat completion API (`LLM_BASE_URL` / `LLM_MODEL`, e.g., Groq Llama 3.3) when an utterance is not a direct order.

4. **Built-In Cost & Abuse Guardrails**
   - Enforces `DAILY_BUDGET_USD`, `MONTHLY_BUDGET_USD`, `MAX_CALL_DURATION_SEC`, `MAX_TURNS`, `MAX_CALLS_PER_NUMBER_DAILY`, and an instant `KILL_SWITCH=1` emergency cutoff before and during active sessions.

5. **Fault-Tolerant Owner WhatsApp Notification**
   - On order confirmation, `notifyWhatsAppWebhook()` sends a structured JSON payload (`event`, `shop_name`, `shop_hours`, `order`, `summary`) via HTTP `POST` to `WHATSAPP_WEBHOOK_URL` with a bounded timeout.
   - Delivery is completely decoupled from order persistence: network errors, timeouts, or non-2xx responses are logged as warnings and **never** fail or block order confirmation.

## Security & Operational Notes

- **No hardcoded secrets:** API keys (`LLM_API_KEY`) and webhook endpoints (`WHATSAPP_WEBHOOK_URL`) are injected strictly via environment variables; `/health` reports only a boolean configuration flag (`whatsapp_webhook_configured`).
- **TwiML safety:** Dynamic strings injected into XML attributes (`PUBLIC_WSS_URL`, `SHOP_NAME`) are XML-escaped to prevent malformed TwiML or injection.
