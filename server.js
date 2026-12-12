import 'dotenv/config';
import express from 'express';
import http from 'node:http';
import path from 'node:path';
import fs from 'node:fs';
import { timingSafeEqual } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import pino from 'pino';
import makeWASocket, { useMultiFileAuthState, DisconnectReason, Browsers } from '@whiskeysockets/baileys';
import QRCode from 'qrcode';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const app = express();
const server = http.createServer(app);
const dashboardOrigins = (process.env.DASHBOARD_ORIGINS || '*').split(',').map(v => v.trim()).filter(Boolean);
const originAllowed = origin => !origin || dashboardOrigins.includes('*') || dashboardOrigins.includes(origin);
const io = new Server(server, { cors: { origin: dashboardOrigins.includes('*') ? '*' : dashboardOrigins, methods: ['GET', 'POST'] } });
app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (originAllowed(origin) && origin) res.setHeader('Access-Control-Allow-Origin', dashboardOrigins.includes('*') ? '*' : origin);
  res.setHeader('Vary', 'Origin');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, x-bot-token');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  if (req.method === 'OPTIONS') return res.sendStatus(204);
  next();
});
app.use(express.json({ limit: '1mb' }));
app.use(express.static(path.join(__dirname, 'public')));

const PORT = Number(process.env.PORT || 3000);
const AUTH_DIR = process.env.AUTH_DIR || path.join(__dirname, 'auth_info');
const DATA_DIR = process.env.DATA_DIR || path.join(__dirname, 'data');
const SETTINGS_FILE = path.join(DATA_DIR, 'settings.json');
fs.mkdirSync(path.dirname(SETTINGS_FILE), { recursive: true });
fs.mkdirSync(AUTH_DIR, { recursive: true });

const defaults = {
  ownerStatus: 'offline',
  replyMode: 'hybrid',
  awayReason: 'Away from my phone',
  returnTime: 'soon',
  awayMessage: "Hello! I am currently away. I have received your message and will reply as soon as I can.",
  cooldown: true
};
let settings = { ...defaults };
try { settings = { ...settings, ...JSON.parse(fs.readFileSync(SETTINGS_FILE, 'utf8')) }; } catch {}
function saveSettings() { fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2)); }

let sock = null;
let activeAuthState = null;
let connectionStatus = 'disconnected';
let linkedPhone = '';
let latestQr = null;
let connecting = false;
const replied = new Map();
const logger = pino({ level: process.env.LOG_LEVEL || 'warn' });

function publishStatus(message='') {
  io.emit('status', { status: connectionStatus, phone: linkedPhone, message });
}
function templateReply() {
  return String(settings.awayMessage || defaults.awayMessage)
    .replaceAll('{reason}', settings.awayReason || 'away')
    .replaceAll('{return}', settings.returnTime || 'soon');
}
async function aiReply(text, pushName) {
  const key = process.env.GEMINI_API_KEY;
  if (!key) return templateReply();
  const prompt = [
    'You are a helpful, natural WhatsApp personal assistant replying on behalf of the account owner.',
    'Be warm, concise, honest, and conversational. Do not claim to be the owner.',
    `The sender name is ${pushName || 'unknown'}. The owner is away: ${settings.awayReason}. Expected return: ${settings.returnTime}.`,
    'If a request needs the owner, say you will pass the message along. Do not make commitments or share private information.',
    `Incoming message: ${text}`
  ].join('\n');
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(key)}`;
  const response = await fetch(url, {
    method: 'POST', headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ contents: [{ role: 'user', parts: [{ text: prompt }] }] })
  });
  const data = await response.json();
  if (!response.ok) throw new Error(data?.error?.message || `Gemini HTTP ${response.status}`);
  return data?.candidates?.[0]?.content?.parts?.map(p => p.text || '').join('').trim() || templateReply();
}

async function handleIncoming(message) {
  const key = message.key;
  if (!key || key.fromMe || key.remoteJid === 'status@broadcast' || key.remoteJid?.endsWith('@g.us')) return;
  const text = message.message?.conversation ||
    message.message?.extendedTextMessage?.text ||
    message.message?.imageMessage?.caption ||
    message.message?.videoMessage?.caption;
  if (!text?.trim()) return;
  const jid = key.remoteJid;
  const pushName = message.pushName || jid.split('@')[0];
  io.emit('incoming-message', { from: jid, pushName, text });
  if (settings.ownerStatus !== 'offline') return;
  const now = Date.now();
  const last = replied.get(jid) || 0;
  if (settings.cooldown && now - last < 6 * 60 * 60 * 1000) return;
  try {
    const reply = settings.replyMode === 'template' ? templateReply() : await aiReply(text, pushName);
    if (!sock || connectionStatus !== 'connected') return;
    await sock.sendMessage(jid, { text: reply });
    replied.set(jid, now);
    io.emit('bot-reply', { to: jid, text: reply, offline: true });
  } catch (error) {
    logger.error(error);
    io.emit('bot-error', { message: 'Auto-reply failed: ' + error.message });
  }
}

async function startWhatsApp() {
  if (connecting || connectionStatus === 'connected') return;
  connecting = true;
  connectionStatus = 'connecting'; publishStatus('Starting WhatsApp Web session…');
  try {
    const { state, saveCreds } = await useMultiFileAuthState(AUTH_DIR);
    activeAuthState = state;
    sock = makeWASocket({
      auth: state,
      browser: Browsers.ubuntu('Immmhenz Bot'),
      logger,
      markOnlineOnConnect: false,
      syncFullHistory: false,
      getMessage: async () => undefined
    });
    sock.ev.on('creds.update', saveCreds);
    sock.ev.on('connection.update', async update => {
      const { connection, lastDisconnect, qr } = update;
      if (qr) {
        latestQr = await QRCode.toDataURL(qr);
        connectionStatus = 'qr';
        io.emit('qr', { qr: latestQr });
        publishStatus('Scan the QR from WhatsApp → Linked Devices.');
      }
      if (connection === 'open') {
        connectionStatus = 'connected';
        linkedPhone = sock.user?.id?.split(':')[0] || '';
        latestQr = null;
        publishStatus('WhatsApp account linked successfully.');
        connecting = false;
      }
      if (connection === 'close') {
        const code = lastDisconnect?.error?.output?.statusCode;
        connectionStatus = 'disconnected';
        linkedPhone = '';
        publishStatus('WhatsApp connection closed.');
        connecting = false;
        if (code !== DisconnectReason.loggedOut) {
          setTimeout(() => startWhatsApp().catch(e => logger.error(e)), 3000);
        } else {
          fs.rmSync(AUTH_DIR, { recursive: true, force: true });
          io.emit('bot-error', { message: 'WhatsApp logged out. Link again with a fresh QR or pairing code.' });
        }
      }
    });
    sock.ev.on('messages.upsert', async ({ messages, type }) => {
      if (type !== 'notify') return;
      for (const message of messages) await handleIncoming(message);
    });
  } catch (error) {
    connecting = false; connectionStatus = 'disconnected';
    publishStatus(error.message); throw error;
  }
}

const apiToken = process.env.BOT_API_TOKEN || '';
if (apiToken.length < 24 || apiToken.toLowerCase().includes('replace_with')) {
  console.error('BOT_API_TOKEN is missing or too short. Set a random secret of at least 24 characters before deployment.');
  process.exit(1);
}
function requireApiToken(req, res, next) {
  const supplied = Buffer.from(String(req.headers['x-bot-token'] || ''));
  const expected = Buffer.from(apiToken);
  if (supplied.length !== expected.length || !timingSafeEqual(supplied, expected)) {
    return res.status(401).json({ error: 'Unauthorized: check the backend access token in the dashboard.' });
  }
  if (!originAllowed(req.headers.origin)) return res.status(403).json({ error: 'Dashboard origin is not allowed.' });
  next();
}
app.use('/api', requireApiToken);
io.use((socket, next) => {
  const supplied = String(socket.handshake.auth?.token || '');
  if (supplied !== apiToken) return next(new Error('Unauthorized bot dashboard connection.'));
  const origin = socket.handshake.headers.origin;
  if (!originAllowed(origin)) return next(new Error('Dashboard origin is not allowed.'));
  next();
});

app.get('/api/status', (_req, res) => res.json({
  status: connectionStatus, phone: linkedPhone, qr: latestQr, ownerStatus: settings.ownerStatus
}));
app.get('/api/settings', (_req, res) => res.json(settings));
app.post('/api/settings', (req, res) => {
  const allowed = ['ownerStatus','replyMode','awayReason','returnTime','awayMessage','cooldown'];
  for (const key of allowed) if (req.body?.[key] !== undefined) settings[key] = req.body[key];
  saveSettings(); res.json({ ok: true, settings });
});
app.post('/api/connect/pair', async (req, res) => {
  const phone = String(req.body?.phone || '').replace(/\D/g, '');
  if (phone.length < 7 || phone.length > 15) return res.status(400).json({ error: 'Enter a valid number with country code, digits only.' });
  try {
    if (!sock || connectionStatus === 'disconnected') await startWhatsApp();
    if (!sock) return res.status(503).json({ error: 'WhatsApp socket is not ready. Try again in a few seconds.' });
    if (activeAuthState?.creds?.registered) return res.status(409).json({ error: 'A WhatsApp account is already linked. Log out from Linked Devices before linking another.' });
    const code = await sock.requestPairingCode(phone);
    connectionStatus = 'pairing'; publishStatus('WhatsApp pairing code generated.');
    io.emit('pairing-code', { code });
    res.json({ ok: true, code });
  } catch (error) {
    res.status(500).json({ error: error.message || 'Could not request pairing code.' });
  }
});
app.post('/api/disconnect', async (_req, res) => {
  try {
    if (sock) await sock.logout();
    sock = null; activeAuthState = null; connectionStatus = 'disconnected'; linkedPhone = '';
    res.json({ ok: true });
  } catch (e) { res.status(500).json({ error: e.message }); }
});
app.get('/health', (_req, res) => res.json({ ok: true, status: connectionStatus }));

io.on('connection', socket => {
  socket.emit('status', { status: connectionStatus, phone: linkedPhone });
  if (latestQr) socket.emit('qr', { qr: latestQr });
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Immmhenz Bot dashboard: http://localhost:${PORT}`);
  if (process.env.AUTO_CONNECT === 'true' && fs.existsSync(path.join(AUTH_DIR, 'creds.json'))) {
    startWhatsApp().catch(e => logger.error(e));
  }
});
