# Immmhenz Bot — real WhatsApp connection

This project turns the supplied HTML dashboard into a Node.js application with a real WhatsApp Web companion-device connection using Baileys.

## What is real, and what is not

- WhatsApp account linking uses a real WhatsApp pairing code requested from the live WhatsApp Web session.
- Incoming direct messages are received by the running Node.js process.
- When the owner status is **Offline Auto-Reply**, the server sends one reply per chat per six hours by default.
- If `GEMINI_API_KEY` is configured, replies are generated through the Gemini API. Without a key, the bot uses the saved away-message template.
- The dashboard's local chat is a test console, not a real WhatsApp conversation.
- Telegram, media downloading, anti-delete, group moderation, status reactions, and other visual plugin switches from the original simulator are not implemented as live services in this build.

## Requirements

- Node.js 20 or newer
- Internet connection
- Your own WhatsApp account and phone
- Optional Gemini API key for AI replies

## Run locally

```bash
npm install
cp .env.example .env
# Optional: edit .env and add GEMINI_API_KEY
npm start
```

Open `http://localhost:3000`.

## Link WhatsApp

1. Keep the Node.js server running.
2. In the dashboard, enter your WhatsApp number with country code, digits only. For Uganda, start with `256` (do not type `+`).
3. Select **Generate Pair Code**.
4. On your phone open WhatsApp → **Linked Devices** → **Link a Device** → **Link with phone number instead**.
5. Enter the code shown in the dashboard.
6. Once connected, set **Offline Auto-Reply** and save the preset to activate replies while this server remains running.

You can also link using a QR code if the server emits one; the dashboard displays it when available.

## Deploying

Deploy as a persistent Node.js service, not as a static-site-only host. Set the start command to `npm start`, use Node 20+, and configure:
- `GEMINI_API_KEY` (optional)
- `GEMINI_MODEL` (optional)
- `AUTO_CONNECT=true`

**Important:** the `auth_info/` session directory must be stored on a persistent disk/volume. If the host deletes it during redeploy/restart, you will need to link WhatsApp again. Do not commit or share `auth_info/`, `.env`, pairing codes, or QR images. Do not run two instances using the same WhatsApp session directory.

## Security and responsible use

This is an unofficial WhatsApp Web integration, not the official WhatsApp Business Platform. It can stop working if WhatsApp changes its web protocol and may be subject to WhatsApp restrictions. Use it for your own account, reply only to people who contact you, respect privacy, and do not send bulk or unsolicited messages. Keep the dashboard private; this starter project does not include multi-user authentication or an internet-facing admin login. Do not expose it publicly without adding access control and HTTPS.

## Health check

`GET /health` returns the server status. `GET /api/status` reports whether the WhatsApp socket is connected.
