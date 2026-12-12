# Imrania / Immmhenz Bot — Cloudflare dashboard + real WhatsApp backend

This package keeps the existing dark dashboard design and makes its WhatsApp controls connect to a separate Node.js backend. The dashboard stays on your Cloudflare address (`https://ioaq.workers.dev`); Baileys runs on a normal Node.js service with persistent disk storage.

## What is real in this build

- WhatsApp Web pairing-code flow through Baileys.
- Incoming direct text messages and automatic replies while `Owner Status` is set to Offline.
- Optional Gemini-generated replies when `GEMINI_API_KEY` is configured; otherwise the saved away message is used.
- Saved settings and WhatsApp multi-file session, provided the backend's `/var/data` mount is persistent.
- Dashboard-to-backend access-token check and origin allow-list.

Groups, Telegram, media downloading, anti-delete, group moderation and status reactions are not implemented. The dashboard's local sandbox is only a local preview; it does not send a WhatsApp message.

## Important hosting facts

Cloudflare Workers can host the dashboard, but this Baileys server is a long-running Node.js process and needs persistent filesystem storage for `auth_info`. Do not deploy `server.js` as a Cloudflare Worker.

A free Render web service has an ephemeral filesystem and spins down when idle; it cannot safely preserve this WhatsApp session. See https://render.com/docs/free and https://render.com/docs/disks. The included `render.yaml` uses a paid Render Starter service with a persistent disk. Railway currently has a $0 Free plan with a $1 monthly usage allowance and a 0.5 GB volume; services can sleep and stop when the allowance is exhausted. It is not a guaranteed always-on free service. See https://docs.railway.com/pricing/free-plan and https://docs.railway.com/volumes/reference.

For dependable 24/7 replies, choose an always-on Node.js service and persistent volume. No hosting provider can be promised to be lifetime-free.

## Update the existing Cloudflare dashboard

The `cloudflare-dashboard/` folder contains a Workers Static Assets deployment for the existing `ioaq.workers.dev` script name. It uses the same updated dashboard file as the Node backend package. If your current Cloudflare Worker has a different script name, change `name` in `cloudflare-dashboard/wrangler.jsonc` to that exact existing name before deploying.

From the project root, run:

```bash
cd cloudflare-dashboard
npx wrangler@latest login
npx wrangler@latest deploy
```

This updates the dashboard on Cloudflare; it does not deploy or run the WhatsApp backend. Deploy the backend separately using one of the options below.

## Deploy the backend

### Option A — Render (persistent disk)

1. Push this folder to a GitHub repository.
2. In Render, choose **New → Blueprint** and select the repository. Render reads `render.yaml`.
3. The blueprint creates a paid Starter web service and a 1 GB persistent disk mounted at `/var/data`.
4. After creation, open the service's Environment page. Confirm `BOT_API_TOKEN` has a long random value (Render generates one). Keep it private. Confirm `DASHBOARD_ORIGINS=https://ioaq.workers.dev`.
5. If you use another Cloudflare hostname, update `DASHBOARD_ORIGINS` to that exact origin, without a trailing slash.
6. Wait until the service is Live. Copy its HTTPS URL, for example `https://your-service.onrender.com`.

### Option B — Railway

1. Create a Railway project from this GitHub repository and deploy using the included Dockerfile.
2. Add a Volume and mount it at `/var/data`.
3. Set variables: `PORT=3000`, `BOT_API_TOKEN` (random secret, at least 24 characters), `DASHBOARD_ORIGINS=https://ioaq.workers.dev`, `DATA_DIR=/var/data/data`, `AUTH_DIR=/var/data/auth_info`, `AUTO_CONNECT=true`, `GEMINI_MODEL=gemini-2.5-flash`.
4. Generate a public HTTPS domain for the service and wait for `/health` to return `{ "ok": true, ... }`.
5. Monitor Railway usage. The Free plan has a small monthly usage allowance; it is not an unlimited 24/7 plan.

## Connect the Cloudflare dashboard

1. Open `https://ioaq.workers.dev`.
2. In **Pair Code & Session Linker → Backend connection settings**, enter the backend HTTPS URL and the exact `BOT_API_TOKEN` value from the backend environment.
3. Tap **Save backend connection**. The dashboard should report that it reached the backend.
4. Enter your WhatsApp number in international format using digits only (Uganda example: `2567XXXXXXXX`; do not add `+`, spaces, or the leading `0`).
5. Tap **Generate Pair Code**. On the WhatsApp account's phone, open **Linked devices → Link a device → Link with phone number instead**, then enter the fresh code immediately.
6. Keep `Owner Status` set to **Offline Auto-Reply** and save the away preset to enable automatic replies.

The backend token is saved in this browser's local storage. Do not use a shared/public browser for the dashboard. Do not share the token, QR code, pairing code, or the `auth_info` folder.

## Environment variables

- `BOT_API_TOKEN`: required private API/socket token, minimum 24 characters.
- `DASHBOARD_ORIGINS`: comma-separated allowed dashboard origins. Set to your exact Cloudflare origin.
- `AUTH_DIR`: persistent directory for Baileys login credentials.
- `DATA_DIR`: persistent directory for bot settings.
- `GEMINI_API_KEY`: optional Google AI Studio API key. Keep it on the backend only; never put it in the Cloudflare page.
- `GEMINI_MODEL`: defaults to `gemini-2.5-flash`.
- `AUTO_CONNECT`: reconnect saved WhatsApp session after backend restart.

## Local testing

Requires Node.js 20 or newer:

```bash
npm install
cp .env.example .env
```

Edit `.env` and set a long random `BOT_API_TOKEN` (you can generate one with `openssl rand -hex 32`), then run:

```bash
npm start
```

Open `http://localhost:3000` for the local dashboard, or set the remote dashboard's backend URL to your HTTPS backend URL. For local browser testing, set `DASHBOARD_ORIGINS` to the exact origin where the page is served.

## Git safety

`.env`, `auth_info/`, and `data/` are excluded by `.gitignore`. Never commit WhatsApp session files, API keys, or the backend access token. If a session folder is lost, you must pair WhatsApp again.

## WhatsApp notice

Baileys is an unofficial WhatsApp Web integration, not the official WhatsApp Business Platform. WhatsApp can change its protocol or restrict accounts using unofficial automation. Use only your own account, follow WhatsApp's terms, and avoid unsolicited bulk messaging. This project cannot guarantee uninterrupted service or account safety.
