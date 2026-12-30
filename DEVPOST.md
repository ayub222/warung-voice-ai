# Warung Voice AI

## Inspiration
Small Indonesian food businesses often miss phone orders while the owner is cooking or serving customers. Warung Voice AI answers the phone in Indonesian, explains the menu, takes the order, confirms the total, and records it for the owner.

## What it does
- Answers a real phone call through Twilio ConversationRelay.
- Speaks Indonesian and supports interruption.
- Answers menu, opening hours, location, and payment questions.
- Understands orders such as "dua nasi, satu ayam, satu es teh".
- Reads back the order and total, asks for confirmation, and records confirmed orders.
- Shows orders, calls, recorded revenue, and estimated daily cost on an owner dashboard.
- Enforces cost guardrails: daily budget, maximum call duration, maximum turns, per-number daily limit, and a kill switch.

## How we built it
Twilio ConversationRelay handles the phone call, speech recognition, text-to-speech, and barge-in. A Node.js WebSocket backend receives conversation prompts, parses Indonesian order quantities, applies deterministic pricing, and optionally calls a free-tier LLM for open-ended questions. The backend is deployed on a free hosting tier and the source is public under the MIT license.

Architecture:
Caller -> Twilio number -> ConversationRelay -> WSS /relay -> Node.js backend -> order store + owner dashboard

## Challenges
- Keeping the agent affordable for very small businesses.
- Preventing runaway call costs with hard guardrails.
- Parsing Indonesian quantities reliably without inventing menu items or prices.
- Finding free hosting that supports persistent WebSockets without a credit card.

## Accomplishments
- Working ConversationRelay backend with Indonesian ordering flow.
- Public MIT-licensed repository.
- Live owner dashboard with orders, calls, revenue, and estimated cost.
- Deterministic totals verified by automated test: 2 nasi + 1 ayam + 1 es teh = Rp55,000.

## What we learned
Voice AI for micro-businesses must be judged by cost per completed order, not only by conversation quality. Deterministic pricing and confirmation are essential before adding open-ended AI.

## What's next
- Connect the Twilio number after promotional credit is approved.
- Test real calls and tune Indonesian speech prompts.
- Send confirmed orders to the owner through WhatsApp.
- Add per-shop menus, opening hours, and payment links.
