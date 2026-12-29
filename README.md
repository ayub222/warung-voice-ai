# Warung Voice AI

Real-time Indonesian voice ordering agent for small food businesses, built for the Twilio Voice AI Hackathon.

## Architecture
Caller -> Twilio number -> POST /voice (TwiML ConversationRelay) -> WSS /relay -> order engine -> orders/calls store -> owner dashboard/API.

## Run locally
```bash
node relay-server.mjs
node test-relay.mjs
```

## Endpoints
- POST /voice: TwiML that connects the call to ConversationRelay
- WS /relay: ConversationRelay setup/prompt messages, text/end replies
- GET /health, /menu, /orders, /calls

## Guardrails
Daily budget, max call duration, max turns, max calls per number per day, and kill switch via environment variables. See .env.example.

## Status
Local ConversationRelay flow tested end to end. Live Twilio number pending promotional credit; no paid upgrade.
