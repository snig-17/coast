# Spike: open banking feed into Coast

**Status: throwaway.** Nothing here is hardened, and keeping any of it is a
separate decision. Written 2026-11-27.

## The question

Can Coast pull real card and current-account transactions from a bank feed
and land them in the on-device store as sane spending, without
double-counting what the Amex/Revolut CSV importer already put there?

Target institutions: Amex, Chase UK, Revolut, Starling.

## What the research settled before any code

**Enable Banking is the wrong provider**, despite having the only genuinely
free tier. Their coverage is "all 30 countries in the European Economic
Area" and the UK is not among them — `/docs/markets/` lists the same 30.
Post-Brexit the UK runs under the CMA/FCA regime, not PSD2, so a Finnish
AISP's footprint does not reach Starling or Chase UK.

**TrueLayer is the right region but has four walls:**

| Wall | Consequence |
|---|---|
| Data V3 auth is `client_credentials` + client secret, 60-minute tokens, no documented PKCE | A server is mandatory. A secret in an IPA is not a secret. |
| Redirect URIs "must be in a valid URI format, starting with `https://`" | No `coast://` deep link, no localhost. |
| "Unless you are regulated as an AISP, you cannot build a custom flow" | You use their hosted page. Fine, but the UI is theirs. |
| Live production access for an *individual* is undocumented | Sandbox client ids are prefixed `sandbox-` and cannot be promoted. **This is the unresolved blocker.** |

And the one that matters most for this app: **90-day reconsent is
mandatory, per institution.** Four banks means four re-authorisations a
quarter, and TrueLayer's docs do not confirm a refresh token keeps Data V3
alive untouched even inside that window. A feed that silently goes stale
and shows a confidently wrong spend room is worse than no feed.

## What this spike contains

```
spike/bank-sync/server.mjs            token holder + proxy (no deps, Node 18+)
spike/bank-sync/.env.example          credentials template (.env is gitignored)
packages/core/src/bankSync.ts         feed -> Coast mapping + likeness dedupe
apps/mobile/src/store/importFeed.ts   bridge into the existing import review
apps/mobile/app/bank-sync.tsx         flagged dev screen
```

Tests: `packages/core/src/__tests__/bankSync.test.ts` (18),
`apps/mobile/src/__tests__/importFeed.test.ts` (4).

## Run it

1. Make a free TrueLayer Console account at <https://console.truelayer.com>
   (Google or GitHub SSO). You land in sandbox by default.
2. Under app settings, add an allowed redirect URI. It must be `https://`.
   Any page you control works; you only need to read the query string.
3. `cp .env.example .env` and fill in the client id, secret and return URI.
4. `node --env-file=.env server.mjs`
5. `EXPO_PUBLIC_BANK_SYNC=1 npm run app` from the repo root. A "Bank sync
   (experiment)" row appears at the bottom of Profile.
6. Step through the screen. The sandbox mock bank login is `john` / `doe`.

On a physical device over Expo Go, `localhost` is the phone, not your Mac —
set `EXPO_PUBLIC_SPIKE_SERVER=http://<your-mac-lan-ip>:4000`.

## What the code proves, and what it does not

**Proved, with tests, no credentials needed:**

- Feed transactions map onto Coast's `Transaction` cleanly. `amount_in_minor`
  is signed with debits negative, so outflows become positive pence exactly
  like `parseCsv` produces.
- The rows Coast must refuse are refused and counted: money in, still
  pending, not in pounds, zero, unreadable date. The non-GBP case is not
  hypothetical — Revolut holds EUR and USD balances, and treating a €20
  charge as 2000 pence would quietly corrupt the month.
- Re-running a sync adds nothing, because committed rows carry the
  provider's own id as `tl:<id>`.
- **Spending already imported from a CSV is recognised.** This is the real
  find. The existing `dedupKey` in `importCsv.ts` compares merchant strings
  exactly, so Amex's `TESCO STORES 3297 LONDON` and the feed's enriched
  `Tesco` hash differently and would both be counted. `dedupeAgainst`
  matches on date + amount + merchant likeness instead, and consumes each
  existing transaction at most once so two genuine £3.20 coffees on one day
  both survive.

**Not proved, and not provable without an account:**

- That TrueLayer will grant an individual live credentials at all.
- That Amex, Chase UK, Revolut and Starling all support Data V3. Their
  provider table sits behind a Console login.
- Which query params land on the return URI. The docs never say. The screen
  therefore asks you to paste the connection id from step 1 rather than
  pretending to parse a callback.
- That the connection is authorised. Data V3 has no connection-status
  endpoint — only webhooks, which a localhost spike cannot receive. An empty
  account list is the signal.

**Settled by running the server with deliberately invalid credentials:**
both `auth.truelayer-sandbox.com` and `auth.truelayer.com` are live and
return `{"error":"invalid_client"}`. The docs conflict over which to use for
sandbox; the server tries the sandbox host first and falls back, caching
whichever worked.

## If this were to ship

1. The server moves somewhere real (a Cloudflare Worker) and holds the
   secret per user, not globally.
2. `dedupKey` and `dedupeAgainst` become **one** function. Shipping two
   notions of "same spend" is how a double-count gets in later.
3. Reconsent needs a visible answer: Home must say when the feed last
   succeeded, because a stale feed understates spending and the whole app
   is one number people trust.
4. `bankSync.ts` and `importFeed.ts` lose their SPIKE headers, or get
   deleted. They are inert until something imports them behind the flag.
