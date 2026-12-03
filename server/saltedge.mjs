#!/usr/bin/env node
/**
 * The only thing in Coast that knows a Salt Edge credential.
 *
 * Salt Edge authenticates every request with an App-id and a Secret header.
 * Neither can live in an Expo bundle, so the app talks to this and this talks
 * to Salt Edge. It holds no financial data: everything it fetches goes straight
 * back to the device, which is where Coast stores it.
 */
import { createServer } from 'node:http';
import { readFileSync, writeFileSync, existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASE = 'https://www.saltedge.com/api/v6';
const PORT = Number(process.env.PORT ?? 4000);
const STATE_FILE = join(HERE, '.state.json');

// A .env next to this file, so the credentials are never passed on a command
// line where a shell history would keep them.
function loadEnv() {
  const path = join(HERE, '.env');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line.trim());
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim();
  }
}
loadEnv();

const APP_ID = process.env.SALTEDGE_APP_ID;
const SECRET = process.env.SALTEDGE_SECRET;
const CUSTOMER_IDENTIFIER = process.env.SALTEDGE_CUSTOMER_IDENTIFIER ?? 'coast-dev-1';
const RETURN_TO = process.env.COAST_RETURN_TO ?? `http://localhost:${PORT}/done`;

const missing = Object.entries({ SALTEDGE_APP_ID: APP_ID, SALTEDGE_SECRET: SECRET })
  .filter(([, v]) => !v)
  .map(([k]) => k);
if (missing.length > 0) {
  console.error(`Missing ${missing.join(' and ')}. Copy server/.env.example to server/.env and fill it in.`);
  process.exit(1);
}

/**
 * Request signing. Optional in Test status, mandatory Live.
 *
 * When it is needed: an Expires-at header (UNIX seconds, at most an hour ahead)
 * and a Signature header, base64 SHA256 over
 * `Expires-at|method|url|body` with the client's private key.
 */
function sign(/* method, url, body */) {
  return {};
}

async function saltedge(path, { method = 'GET', body } = {}) {
  const url = `${BASE}${path}`;
  const payload = body === undefined ? undefined : JSON.stringify(body);
  const res = await fetch(url, {
    method,
    headers: {
      'App-id': APP_ID,
      Secret: SECRET,
      Accept: 'application/json',
      'Content-type': 'application/json',
      ...sign(method, url, payload ?? ''),
    },
    body: payload,
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { error: { class: 'NonJsonResponse', message: text.slice(0, 200) } };
  }
  if (!res.ok) {
    const err = new Error(json?.error?.message ?? `Salt Edge returned ${res.status}`);
    err.status = res.status;
    err.class = json?.error?.class ?? 'Unknown';
    throw err;
  }
  return json;
}

/** Follow meta.next_page, which already carries from_id. Capped so a bad cursor cannot loop. */
async function saltedgeAll(path) {
  const out = [];
  let next = path;
  for (let page = 0; page < 20 && next; page++) {
    const body = await saltedge(next);
    out.push(...(body.data ?? []));
    const np = body.meta?.next_page;
    next = np ? np.replace(/^\/api\/v6/, '') : null;
  }
  return out;
}

const readState = () => (existsSync(STATE_FILE) ? JSON.parse(readFileSync(STATE_FILE, 'utf8')) : {});
const writeState = (s) => writeFileSync(STATE_FILE, JSON.stringify(s, null, 2));

/** One customer per install. Reused, because creating a second returns DuplicatedCustomer. */
async function ensureCustomer() {
  const state = readState();
  if (state.customerId) return state.customerId;
  const body = await saltedge('/customers', {
    method: 'POST',
    body: { data: { identifier: CUSTOMER_IDENTIFIER } },
  });
  const customerId = String(body.data.customer_id);
  writeState({ ...state, customerId });
  return customerId;
}

const ROUTES = {
  'GET /health': async () => ({ ok: true, configured: true, customerId: readState().customerId ?? null }),

  'POST /customer': async () => ({ customerId: await ensureCustomer() }),

  'POST /connect': async (_q, body) => {
    const customerId = await ensureCustomer();
    const res = await saltedge('/connections/connect', {
      method: 'POST',
      body: {
        data: {
          customer_id: customerId,
          consent: { scopes: ['accounts', 'transactions'], period_days: 90 },
          attempt: {
            fetch_scopes: ['accounts', 'balance', 'transactions'],
            return_to: body?.returnTo ?? RETURN_TO,
          },
          provider: { include_sandboxes: true },
          return_connection_id: true,
          return_error_class: true,
        },
      },
    });
    return { url: res.data.connect_url, expiresAt: res.data.expires_at };
  },

  'GET /connections': async () => {
    const customerId = await ensureCustomer();
    return await saltedgeAll(`/connections?customer_id=${encodeURIComponent(customerId)}`);
  },

  'GET /consents': async (q) =>
    await saltedgeAll(`/consents?connection_id=${encodeURIComponent(q.get('connectionId'))}`),

  'GET /accounts': async (q) =>
    await saltedgeAll(`/accounts?connection_id=${encodeURIComponent(q.get('connectionId'))}`),

  'GET /transactions': async (q) => {
    const params = new URLSearchParams({ connection_id: q.get('connectionId') });
    if (q.get('accountId')) params.set('account_id', q.get('accountId'));
    if (q.get('pending') === 'true') params.set('pending', 'true');
    return await saltedgeAll(`/transactions?${params}`);
  },

  'POST /refresh': async (_q, body) => {
    await saltedge(`/connections/${encodeURIComponent(body.connectionId)}/refresh`, {
      method: 'POST',
      body: { data: { attempt: { fetch_scopes: ['accounts', 'balance', 'transactions'] } } },
    });
    return { ok: true };
  },

  'GET /done': async () => ({ ok: true, message: 'Connected. You can close this and return to Coast.' }),
};

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const handler = ROUTES[`${req.method} ${url.pathname}`];
  const send = (status, payload) => {
    res.writeHead(status, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  };

  if (!handler) return send(404, { error: `No route for ${req.method} ${url.pathname}` });

  try {
    let body;
    if (req.method === 'POST') {
      const chunks = [];
      for await (const c of req) chunks.push(c);
      const raw = Buffer.concat(chunks).toString('utf8');
      body = raw ? JSON.parse(raw) : {};
    }
    send(200, await handler(url.searchParams, body));
  } catch (e) {
    // Pass Salt Edge's own error class through: the app shows the user plain
    // language, but a developer needs to know which wall they hit.
    send(e.status ?? 500, { error: e.message, class: e.class ?? 'ServerError' });
  }
// Loopback only. Node's default is every interface, which would let anyone on
// the same Wi-Fi read every account and transaction this credential reaches —
// the server holds a secret precisely so that cannot happen. The iOS Simulator
// shares the host's network, so localhost is all it needs; a physical device
// would need a LAN bind AND a shared secret, not an open port.
}).listen(PORT, '127.0.0.1', () => {
  console.log(`Salt Edge server on http://localhost:${PORT} (customer: ${readState().customerId ?? 'not yet created'})`);
});
