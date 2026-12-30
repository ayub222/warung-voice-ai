# Warung Voice AI — Devpost Submission Draft (Ready to Paste)

> Copy and paste the sections below directly into your Devpost submission form.

---

## Project Name
**Warung Voice AI**

## Tagline (Elevator Pitch)
An affordable Indonesian voice ordering assistant for micro food stalls (warung) with deterministic pricing, hard cost guardrails, and a live owner dashboard.

## Public Links
- **GitHub Repository (MIT License):** https://github.com/ayub222/warung-voice-ai
- **Live Owner Dashboard:** https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard
- **Interactive Judge Phone Simulator (No Phone Number Needed):** `simulator.html` (standalone single-file web simulator included in the repository)

---

## Inspiration
Across Indonesia, millions of small family-run food stalls (*warung*) lose phone orders every day simply because the owner's hands are busy cooking, serving dine-in customers, or handling cash. Hiring a dedicated cashier is out of reach, and mainstream voice AI agents are both too expensive and prone to hallucinating menu items or prices.

**Warung Voice AI** solves this by answering calls in natural Bahasa Indonesia, understanding everyday ordering speech (such as *"dua nasi, satu ayam, satu es teh"*), calculating guaranteed deterministic totals, asking for explicit confirmation, and logging confirmed orders directly to a lightweight Owner Dashboard — all protected by strict cost guardrails built for micro-business economics.

---

## What It Does
- **Indonesian Voice Phone Ordering:** Powered by **Twilio ConversationRelay** for natural Indonesian speech recognition (STT), text-to-speech (TTS), and live barge-in (callers can interrupt naturally).
- **Deterministic Menu & Pricing Engine:** Parses Indonesian number words and digits (*"satu/dua/tiga"* or *"1/2/3"*) against a fixed, hallucination-proof catalog:
  - Nasi — Rp15,000
  - Ayam — Rp20,000
  - Bakso — Rp18,000
  - Mie — Rp17,000
  - Kopi — Rp8,000
  - Es Teh — Rp5,000
- **Read-Back & Explicit Confirmation:** Automatically computes the exact total (e.g., `2 nasi + 1 ayam + 1 es teh = Rp55,000`), reads the itemized order back to the caller, and only records the order once confirmed.
- **Instant Warung FAQ Handling:** Answers common customer questions on menu availability, opening hours, location, and payment options (Cash / QRIS), while safely refusing to invent off-menu items or prices.
- **Live Owner Dashboard:** Real-time visibility into confirmed orders, call logs, recorded revenue (IDR), and estimated daily AI/telephony cost (USD) at [warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard](https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard).
- **5 Built-In Cost Guardrails:** Protects micro-businesses from surprise bills with a daily budget cap (`$2.00/day`), maximum call duration (`240 seconds`), maximum conversation turns per call, per-caller daily rate limit, and an instant kill switch.
- **Zero-Number Judge Simulator (`simulator.html`):** A zero-dependency, responsive browser simulator that lets judges test the entire Indonesian ordering, auto-total, confirmation, and guardrail experience immediately without dialing a phone number.

---

## Architecture

```mermaid
flowchart LR
    A["Caller (Indonesian Voice)"] --> B["Twilio Phone Number\n(Pending Promo Credit)"]
    B --> C["Twilio ConversationRelay\n(STT + TTS + Barge-In)"]
    C <-->|"WSS /relay"| D["Node.js WebSocket Backend\n(Live on Cloady.io)"]
    D --> E["Deterministic Order Parser\n& Fixed Price Engine"]
    D --> F["Free-Tier LLM Fallback\n(DeepSeek for Open Q&A)"]
    D --> G["Cost Guardrails\n($2/day, 240s, Turn Cap, Kill Switch)"]
    E --> H["Order & Call Store"]
    H --> I["Live Owner Dashboard\n(/dashboard)"]
    J["Judge Browser\n(simulator.html)"] -.->|"Standalone Local Simulation"| E
```

### Request & Order Pipeline
```text
Caller -> Twilio Number -> Twilio ConversationRelay (STT/TTS/Barge-In)
       -> WSS /relay -> Node.js Backend
       -> Deterministic Indonesian Parser + Fixed Pricing (+ Free-Tier LLM fallback)
       -> Order Store -> Live Owner Dashboard (/dashboard)
```

---

## How We Built It
1. **Telephony & Voice Layer:** Configured **Twilio ConversationRelay** to handle phone call signaling, Indonesian speech-to-text, text-to-speech, and caller interruption over a persistent WebSocket (`WSS /relay`).
2. **Backend & Deterministic Pricing:** Built a lightweight **Node.js WebSocket backend** that separates *order parsing & pricing* (100% deterministic code, never delegated to an LLM) from *open-ended Q&A* (handled optionally via a free-tier DeepSeek LLM).
3. **Cost Protection First:** Implemented hard runtime limits (daily USD budget ceiling, 240-second max call duration, max turn limit, per-number daily quota, and an owner kill switch) so a viral spike or prank call cannot drain a small business's budget.
4. **Lightweight Frontend (Zero CDN):** Designed both the **Live Owner Dashboard** and the **Interactive Phone Simulator (`simulator.html`)** using pure semantic HTML5, CSS custom properties (Warm Cream, Sambal Red, Leaf Green *Warung Nusantara* palette), and vanilla JavaScript — zero external CDNs, fast on low-end phones, and WCAG AA accessible.
5. **Free-Tier Deployment:** Hosted the live backend and owner dashboard on a free WebSocket-capable tier (`cloady.io`) and published the full source under the **MIT License**.

---

## Honest Deployment Status (Transparency Note for Judges)
- **Live & Ready Today:** The Node.js ConversationRelay backend, WebSocket `/relay` handler, deterministic Indonesian pricing engine, cost guardrails, and **Live Owner Dashboard** ([https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard](https://warung-voice-ai-kcyunmj3-bold-maple-12.cloady.io/dashboard)) are deployed and publicly accessible.
- **Phone Number Status:** Provisioning a live Indonesian/Twilio phone number is currently **pending Twilio promotional credit approval** (to keep the build 100% accessible without requiring a credit card upfront).
- **How Judges Can Test Immediately:** Open **`simulator.html`** in any desktop or mobile browser (no install, no phone number, no CDN required) to test the full interactive phone call flow — try typing or clicking *"dua nasi, satu ayam, satu es teh"* to verify the automatic `Rp55,000` calculation, anti-hallucination off-menu check, confirmation receipt, and guardrail telemetry.

---

## Challenges We Ran Into
- **Micro-Business Unit Economics:** Designing a voice AI agent where the cost per completed order stays low enough for a warung selling Rp5,000–Rp20,000 dishes.
- **Zero-Hallucination Order Accuracy:** Parsing casual Indonesian quantities (*"dua nasi, satu ayam, satu es teh"*, *"tambah 1 bakso"*) reliably without ever inventing menu items or miscalculating totals.
- **Runaway Call Cost Protection:** Enforcing strict duration, turn, per-number, and daily budget guardrails inside a real-time WebSocket call loop.
- **Free Persistent WebSocket Hosting:** Finding a zero-credit-card hosting provider capable of serving persistent `WSS` connections for Twilio ConversationRelay alongside the owner dashboard.

---

## Accomplishments That We're Proud Of
- End-to-end **Twilio ConversationRelay** backend with Indonesian ordering flow, read-back, and explicit confirmation.
- Verified deterministic order calculation via automated testing: **`2 nasi + 1 ayam + 1 es teh = Rp55,000`**.
- **Live Owner Dashboard** displaying real-time orders, call history, revenue (IDR), and daily guardrail cost meter (USD) with honest live zero-state telemetry.
- Standalone, single-file **Interactive Phone Simulator (`simulator.html`)** so any judge can experience the full ordering flow immediately without needing an active phone number.
- Clean, lightweight, MIT-licensed public repository: [https://github.com/ayub222/warung-voice-ai](https://github.com/ayub222/warung-voice-ai).

---

## What We Learned
Voice AI for micro-businesses cannot be judged only on conversational fluency — it must be judged on **cost per completed order** and **pricing accuracy**. Pairing deterministic business logic (fixed menu parsing + explicit read-back confirmation) with strict cost guardrails is essential before letting an LLM answer open-ended customer questions.

---

## What's Next for Warung Voice AI
- Activate the dedicated **Twilio phone number** as soon as promotional credit is approved and run live Indonesian PSTN call tests to tune voice pacing and barge-in.
- Send instant confirmed order notifications to the warung owner via **WhatsApp**.
- Add **multi-warung onboarding** with customizable menus, opening hours, and dynamic **QRIS payment links**.
- Add **kitchen print / audio chime alerts** directly in the Owner Dashboard when a new phone order is confirmed.

---

## Built With (Devpost Tags)
`twilio`, `conversationrelay`, `nodejs`, `websockets`, `javascript`, `html5`, `css3`, `deepseek`, `voice-ai`, `indonesia`
