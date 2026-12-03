/**
 * SPIKE — TrueLayer Data V3 token holder + proxy. Throwaway.
 *
 * Exists for one reason: Data V3 authenticates with a client_secret and
 * 60-minute client_credentials tokens, and there is no documented PKCE or
 * native flow. A secret in a React Native bundle is a secret anyone can
 * pull out of the IPA, so it lives here instead and the app talks to this.
 *
 * No dependencies. Node 18+ (global fetch).
 *   node --env-file=.env server.mjs
 */
import { createServer } from 'node:http';

const {
  TL_CLIENT_ID,
  TL_CLIENT_SECRET,
  TL_RETURN_URI,
  TL_API_HOST = 'https://api.truelayer-sandbox.com',
  // The docs conflict here: the Data V3 pages hardcode auth.truelayer.com,
  // while the auth reference lists a sandbox host. Sandbox client ids are
  // prefixed `sandbox-`, so we start with the sandbox host and fall back.
  TL_AUTH_HOST = 'https://auth.truelayer-sandbox.com',
  TL_AUTH_HOST_FALLBACK = 'https://auth.truelayer.com',
  PORT = '4000',
} = process.env;

for (const [k, v] of Object.entries({ TL_CLIENT_ID, TL_CLIENT_SECRET, TL_RETURN_URI })) {
  if (!v) {
    console.error(`Missing ${k}. Copy .env.example to .env and fill it in.`);
    process.exit(1);
  }
}
if (!TL_CLIENT_ID.startsWith('sandbox-')) {
  console.warn(
    `WARNING: TL_CLIENT_ID does not start with "sandbox-".\n` +
    `  This spike is only meant to run against the sandbox. If these are live\n` +
    `  credentials, stop and reconsider: nothing here is hardened.`,
  );
}

let cached = null; // { token, expiresAt, host }

async function mintToken() {
  if (cached && Date.now() < cached.expiresAt - 60_000) return cached.token;

  const body = new URLSearchParams({
    grant_type: 'client_credentials',
    client_id: TL_CLIENT_ID,
    client_secret: TL_CLIENT_SECRET,
    scope: 'data',
  });

  const hosts = cached?.host ? [cached.host] : [TL_AUTH_HOST, TL_AUTH_HOST_FALLBACK];
  let lastErr = '';

  for (const host of hosts) {
    const res = await fetch(`${host}/connect/token`, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded' },
      body,
    });
    const text = await res.text();
    if (res.ok) {
      const json = JSON.parse(text);
      cached = {
        token: json.access_token,
        expiresAt: Date.now() + (json.expires_in ?? 3600) * 1000,
        host,
      };
      console.log(`token minted from ${host}, good for ${json.expires_in ?? 3600}s`);
      return cached.token;
    }
    lastErr = `${host} -> ${res.status} ${text.slice(0, 300)}`;
    console.warn(`token attempt failed: ${lastErr}`);
  }
  throw new Error(`could not mint a token. Last attempt: ${lastErr}`);
}

async function tl(path, { method = 'GET', connectionId, body } = {}) {
  const token = await mintToken();
  const headers = { authorization: `Bearer ${token}` };
  if (connectionId) headers['connection-id'] = connectionId;
  if (body) headers['content-type'] = 'application/json';

  const res = await fetch(`${TL_API_HOST}${path}`, {
    method,
    headers,
    body: body ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch { /* keep raw */ }
  if (!res.ok) {
    const err = new Error(`${method} ${path} -> ${res.status}`);
    err.status = res.status;
    err.detail = json ?? text.slice(0, 500);
    throw err;
  }
  return json;
}

/** Start a connection. Returns the hosted page to open and the id to keep. */
async function createConnection() {
  const created = await tl('/v3/data-connections', {
    method: 'POST',
    body: {
      scopes: ['accounts', 'transactions'],
      provider_selection: { type: 'user_selected', filter: { countries: ['GB'] } },
      // Required unless you hold an AISP licence. Sandbox values are fine.
      user: { name: 'Coast Spike', email: 'spike@example.com' },
      user_consent: { type: 'authorization_flow_captured' },
      hosted_page: { type: 'authorization_flow', return_uri: TL_RETURN_URI, country_code: 'GB' },
      data_access_type: 'recurring',
    },
  });
  return {
    connectionId: created.id,
    status: created.status,
    hostedPage: created.hosted_page?.uri ?? null,
  };
}

/**
 * Transactions are a two-step async call: POST a request, then poll the GET
 * until it is completed. Pages chain through `next_cursor`.
 */
async function fetchTransactions({ connectionId, accountId, from, to, maxPages = 5 }) {
  const items = [];
  let cursor;
  let pages = 0;

  while (pages < maxPages) {
    const created = await tl(
      `/v3/connected-accounts/${encodeURIComponent(accountId)}/transactions/requests`,
      {
        method: 'POST',
        connectionId,
        body: {
          from,
          to,
          page_size: 500,
          enrichment: { transaction_category: true, merchant_name: true },
          ...(cursor ? { cursor } : {}),
        },
      },
    );

    const requestId = created.id;
    let result = null;
    // No documented poll interval. Back off gently, give up after ~30s.
    for (let attempt = 0; attempt < 15; attempt++) {
      await new Promise((r) => setTimeout(r, attempt === 0 ? 500 : 2000));
      const got = await tl(
        `/v3/connected-accounts/${encodeURIComponent(accountId)}/transactions/requests/${requestId}`,
        { connectionId },
      );
      if (got.status === 'completed') { result = got.result; break; }
      if (got.status === 'failed') {
        throw new Error(`transactions request failed: ${got.failure_reason ?? 'unknown'}`);
      }
    }
    if (!result) throw new Error(`transactions request ${requestId} still pending after ~30s`);

    items.push(...(result.items ?? []));
    cursor = result.pagination?.next_cursor ?? null;
    pages++;
    if (!cursor) break;
  }

  return { items, truncated: Boolean(cursor) };
}

const routes = {
  'GET /health': async () => ({ ok: true, api: TL_API_HOST, returnUri: TL_RETURN_URI }),
  'POST /connect': async () => createConnection(),
  'GET /accounts': async (url) => {
    const connectionId = url.searchParams.get('connection_id');
    if (!connectionId) throw Object.assign(new Error('connection_id required'), { status: 400 });
    return tl('/v3/connected-accounts', { connectionId });
  },
  'GET /transactions': async (url) => {
    const connectionId = url.searchParams.get('connection_id');
    const accountId = url.searchParams.get('account_id');
    const to = url.searchParams.get('to') ?? new Date().toISOString().slice(0, 10);
    const from =
      url.searchParams.get('from') ??
      new Date(Date.now() - 90 * 864e5).toISOString().slice(0, 10);
    if (!connectionId || !accountId) {
      throw Object.assign(new Error('connection_id and account_id required'), { status: 400 });
    }
    return fetchTransactions({ connectionId, accountId, from, to });
  },
};

createServer(async (req, res) => {
  const url = new URL(req.url, `http://localhost:${PORT}`);
  const handler = routes[`${req.method} ${url.pathname}`];
  res.setHeader('content-type', 'application/json');

  if (!handler) {
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'no such route', known: Object.keys(routes) }));
    return;
  }

  try {
    const out = await handler(url);
    res.writeHead(200);
    res.end(JSON.stringify(out, null, 2));
  } catch (err) {
    console.error(`${req.method} ${url.pathname} failed:`, err.message, err.detail ?? '');
    res.writeHead(err.status ?? 502);
    res.end(JSON.stringify({ error: err.message, detail: err.detail ?? null }, null, 2));
  }
}).listen(Number(PORT), () => {
  console.log(`spike server on http://localhost:${PORT}`);
  console.log(`  api   ${TL_API_HOST}`);
  console.log(`  auth  ${TL_AUTH_HOST} (fallback ${TL_AUTH_HOST_FALLBACK})`);
  console.log(`  start the flow:  curl -X POST http://localhost:${PORT}/connect`);
});
