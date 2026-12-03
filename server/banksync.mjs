#!/usr/bin/env node
/**
 * The only thing in Coast that knows a BankSync credential.
 *
 * BankSync authenticates with an X-API-Key header, or a bearer token from its
 * OAuth app install. Neither can live in an Expo bundle, so the app talks to
 * this and this talks to BankSync.
 *
 * It is deliberately a passthrough: it sets headers, forwards paths and follows
 * cursors, and returns BankSync's rows unchanged. Every mapping decision —
 * natures, pence, the sign of an amount, account naming — lives in
 * @coast/core/providers where it is pure and tested. A server that also mapped
 * would put the decisions that corrupt a finance app in the one place with no
 * unit tests.
 *
 * The contract it speaks is recorded in
 * docs/superpowers/specs/2026-12-03-budgeting-app-spec.md §R.5, taken from a
 * working integration rather than from documentation.
 */
import { createServer } from 'node:http';
import { readFileSync, existsSync } from 'node:fs';
import { createHash, randomBytes } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const HERE = dirname(fileURLToPath(import.meta.url));
const API = 'https://api.banksync.io/v1';
const AUTH = 'https://auth.banksync.io/token';
const INSTALL = 'https://app.banksync.io/connect';
const PORT = Number(process.env.PORT ?? 4000);

function loadEnv() {
  const path = join(HERE, '.env');
  if (!existsSync(path)) return;
  for (const line of readFileSync(path, 'utf8').split('\n')) {
    const m = /^([A-Z0-9_]+)\s*=\s*(.*)$/.exec(line.trim());
    // Strip matching quotes: KEY="abc" otherwise yields a key with literal
    // quotes in it and a baffling 401.
    if (m && process.env[m[1]] === undefined) {
      process.env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
    }
  }
}
loadEnv();

const API_KEY = process.env.BANKSYNC_API_KEY;
const CLIENT_ID = process.env.BANKSYNC_CLIENT_ID;
const APP_SLUG = process.env.BANKSYNC_APP_SLUG;
const RETURN_TO = process.env.COAST_RETURN_TO ?? `http://localhost:${PORT}/done`;
const HISTORY_DAYS = Number(process.env.BANKSYNC_HISTORY_DAYS ?? 90);

const mode = API_KEY ? 'api_key' : CLIENT_ID && APP_SLUG ? 'oauth' : 'none';
if (mode === 'none') {
  console.error(
    'Missing BANKSYNC_API_KEY (or BANKSYNC_CLIENT_ID and BANKSYNC_APP_SLUG for the\n' +
      'one-tap install). Copy server/.env.example to server/.env and fill it in.',
  );
  process.exit(1);
}

// Set by POST /connect, consumed by the callback. In-memory only: a PKCE
// verifier is single-use and must not outlive the process.
let pkce = null;
let bearer = null;

const authHeaders = () =>
  bearer ? { Authorization: `Bearer ${bearer}` } : { 'X-API-Key': API_KEY ?? '' };

async function banksync(path, label) {
  const res = await fetch(`${API}${path}`, {
    headers: { ...authHeaders(), Accept: 'application/json' },
  });
  const text = await res.text();
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    json = { message: text.slice(0, 200) };
  }
  if (!res.ok) {
    const err = new Error(json?.message ?? json?.error ?? `BankSync ${label} returned ${res.status}`);
    err.status = res.status;
    throw err;
  }
  return json;
}

/**
 * BankSync's list envelopes are inconsistent — a list may arrive bare or under
 * any of these keys. The working integration reads all of them, so this does.
 */
function list(j) {
  if (Array.isArray(j)) return j;
  const o = j ?? {};
  for (const k of ['data', 'items', 'results', 'banks', 'accounts', 'transactions', 'balances']) {
    if (Array.isArray(o[k])) return o[k];
  }
  return [];
}

const ROUTES = {
  // No `configured` field: the process exits when it is not, so it could only
  // ever report true and would read as a check that had been made.
  'GET /health': async () => ({ ok: true, mode, bearer: bearer !== null }),

  'GET /connections': async () => list(await banksync('/banks', 'banks')),

  'GET /accounts': async (q) => {
    const bankId = q.get('connectionId');
    if (!bankId) throw Object.assign(new Error('connectionId is required'), { status: 400 });
    const accounts = list(await banksync(`/banks/${encodeURIComponent(bankId)}/accounts`, 'accounts'));
    // The balances call is only made when the account row has none, because the
    // working integration found it is often absent and sometimes unavailable.
    return await Promise.all(
      accounts.map(async (a) => {
        if (a.balance != null) return a;
        try {
          const bj = await banksync(
            `/banks/${encodeURIComponent(bankId)}/accounts/${encodeURIComponent(String(a.id))}/balances`,
            'balances',
          );
          return { ...a, _balances: bj?.data ?? bj ?? {} };
        } catch {
          return a; // balance is optional; an account without one is still real
        }
      }),
    );
  },

  'GET /transactions': async (q) => {
    const bankId = q.get('connectionId');
    const accountId = q.get('accountId');
    if (!bankId || !accountId) {
      throw Object.assign(new Error('connectionId and accountId are required'), { status: 400 });
    }
    const from =
      q.get('from') ?? new Date(Date.now() - HISTORY_DAYS * 86400000).toISOString().slice(0, 10);
    const out = [];
    let cursor = '';
    let pages = 0;
    let more = false;
    for (; pages < 20; pages++) {
      const path =
        `/banks/${encodeURIComponent(bankId)}/accounts/${encodeURIComponent(accountId)}` +
        `/transactions?from=${encodeURIComponent(from)}` +
        `${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`;
      const j = await banksync(path, 'transactions');
      out.push(...list(j));
      const meta = j?.meta ?? {};
      cursor = String(meta.cursor ?? '');
      more = meta.hasMore === true && Boolean(cursor);
      if (!more) break;
    }
    // requestedFrom is the floor we asked for. historyFromDate is the oldest
    // transaction that actually came back, which is what the spec means by
    // recording a partial history rather than implying a full period — a bank
    // that returned 32 days must not let a screen claim 90. Null when there is
    // nothing to derive it from; the caller must not substitute the request.
    const dates = out.map((t) => String(t?.date ?? '').slice(0, 10)).filter(Boolean).sort();
    // truncated matters in a finance app: stopping at the page cap and looking
    // complete is a wrong figure, not a missing feature.
    return {
      transactions: out,
      requestedFrom: from,
      historyFromDate: dates[0] ?? null,
      pages: pages + 1,
      truncated: more,
    };
  },

  'POST /connect': async (_q, body) => {
    if (!CLIENT_ID || !APP_SLUG) {
      return {
        needed: false,
        message:
          'This server is in API-key mode, which needs no consent flow: the key already ' +
          'carries read access to the banks linked in your BankSync account.',
      };
    }
    const verifier = randomBytes(32).toString('base64url');
    const challenge = createHash('sha256').update(verifier).digest('base64url');
    const state = randomBytes(16).toString('hex');
    const callback = body?.returnTo ?? RETURN_TO;
    // The token exchange must send back the SAME redirect_uri, or it is a hard
    // RFC 6749 failure. Keep it with the verifier rather than re-deriving it.
    pkce = { verifier, state, callback };
    const params = new URLSearchParams({
      intent: 'install',
      response_type: 'code',
      client_id: CLIENT_ID,
      redirect_uri: callback,
      return_to: callback,
      code_challenge: challenge,
      code_challenge_method: 'S256',
      scope: 'banks:read',
      state,
      country: 'GB',
    });
    return { needed: true, url: `${INSTALL}/${encodeURIComponent(APP_SLUG)}?${params}` };
  },

  'GET /done': async (q) => {
    const code = q.get('code');
    const state = q.get('state');
    if (!code || !pkce || state !== pkce.state) {
      return { ok: false, message: 'Nothing to exchange. Returning without a code is fine in API-key mode.' };
    }
    const res = await fetch(AUTH, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: pkce.verifier,
        client_id: CLIENT_ID ?? '',
        redirect_uri: pkce.callback,
        ...(process.env.BANKSYNC_CLIENT_SECRET
          ? { client_secret: process.env.BANKSYNC_CLIENT_SECRET }
          : {}),
      }),
    });
    const j = await res.json();
    pkce = null; // single use, whatever the outcome
    if (!res.ok) return { ok: false, message: j?.error_description ?? j?.error ?? 'Token exchange failed' };
    bearer = j.access_token;
    return { ok: true, message: 'Connected. You can close this and return to Coast.' };
  },

  // BankSync is fetched live on every request, so there is nothing to refresh
  // and no cooldown to respect. Said plainly rather than faked, so no caller
  // builds a retry loop around a no-op.
  'POST /refresh': async () => ({ ok: true, note: 'BankSync is read live; there is nothing to refresh.' }),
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
    send(e.status ?? 500, { error: e.message });
  }
// Loopback only. Node's default is every interface, which would let anyone on
// the same Wi-Fi read every account and transaction this credential reaches —
// the server holds a secret precisely so that cannot happen. The iOS Simulator
// shares the host's network, so localhost is all it needs; a physical device
// would need a LAN bind AND a shared secret, not an open port.
}).listen(PORT, '127.0.0.1', () => {
  console.log(`BankSync server on http://localhost:${PORT} (mode: ${mode})`);
});
