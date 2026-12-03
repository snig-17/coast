# Feature 0 — Connection and Sync You Can Trust (Salt Edge sandbox)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Connect a bank through Salt Edge's hosted widget, pull accounts and transactions into Coast's existing on-device store, and show connection health in plain language.

**Architecture:** Three layers, each testable on its own. A normalised provider model and a thin `Provider` interface in `@coast/core` (pure, no network). A local Node server that holds the App-id and Secret, because they cannot live in an Expo bundle. A Salt Edge adapter that maps the provider's shapes onto `FeedTransactionInput`, which `mapFeed` already consumes — so the existing mapping, skip rules and dedupe are reused rather than rebuilt.

**Tech Stack:** TypeScript, zero-dependency Node 18+ HTTP server, jest + ts-jest (node), Expo/React Native for the screen.

**Spec:** [docs/superpowers/specs/2026-12-03-budgeting-app-spec.md](../specs/2026-12-03-budgeting-app-spec.md), Feature 0 and "Open-banking plumbing and provider plan".

## Scope

Feature 0 only, against the **sandbox**. It deliberately does not include Supabase: Feature 0 as specified says "store a local copy keyed by provider IDs", and Coast already has that store. Accounts, auth and the server-side sync in [2026-12-02-coast-accounts-design.md](../specs/2026-12-02-coast-accounts-design.md) remain blocked on a Supabase project and are not in this plan.

Features 1, 2, 4 and 5 are out of scope. Subscription detection in particular is Feature 2 and must not be started here.

## What this plan cannot do without you

**Task 4 needs Salt Edge sandbox credentials**, and they must not pass through the chat. The server reads `SALTEDGE_APP_ID` and `SALTEDGE_SECRET` from `server/.env`, which is gitignored; Task 3 creates `server/.env.example` and you fill the real file. Tasks 1, 2, 3, 5 and 6 need nothing from you — but Task 5 cannot start until Task 4 has run, because it is written against the fixtures Task 4 records.

## Amendment, 2026-12-03: the provider is BankSync, not Salt Edge

The user could not get Salt Edge working and chose BankSync. Tasks 1, 2 and 3 are
done and were provider-agnostic by design, so none of them changes — the
`Provider` interface from Task 1 is exactly what makes this an adapter swap. The
sections below **supersede Tasks 4 and 5** as written. The Salt Edge versions are
left in place below, unexecuted, because provider access has already proved
fragile twice and Salt Edge is the documented fallback.

The BankSync contract is recorded in §R.5 of the spec, taken from a working
integration in `snig-17/wealth-overview` rather than from documentation.

### Task 4′ (replaces Task 4): probe BankSync and record real shapes

Much smaller than the Salt Edge version, for two reasons. API-key mode needs no
hosted consent flow, so there is no widget to complete and no polling for an
async job. And **the sign convention is already known** — `amount` is from the
account's view, so negative is money out — which was the whole reason the Salt
Edge probe had to exist. This probe confirms it against live data rather than
discovering it.

**Files:** create `server/probe.mjs`; create (committed)
`packages/core/src/__tests__/fixtures/banksync-banks.json`,
`banksync-accounts.json`, `banksync-transactions.json`.

- [ ] Step 1: write the probe — it calls the local server's `/connections`,
  `/accounts` and `/transactions` for the first bank and account, writes each
  response to a fixture file, and prints a summary: how many banks, accounts and
  transactions, the `historyFromDate` actually reached, how many rows carry
  `pending: true`, and the sign of the largest-magnitude amount.
- [ ] Step 2: run `node server/probe.mjs` with a real key in `server/.env`.
- [ ] Step 3: read the summary. **Stop and report if the sign is positive for
  spending**, because §R.5 and the working integration both say otherwise and a
  disagreement there means one of them is wrong about this account.
- [ ] Step 4: if any fixture contains a real merchant name, account number or
  balance you would not publish, say so before committing — `snig-17/coast` is a
  public repo. Redact rather than skip the fixture; the shapes are what matter,
  not the values.
- [ ] Step 5: commit the probe and the fixtures.

### Task 5′ (replaces Task 5): the BankSync adapter

**Files:** create `packages/core/src/providers/banksync.ts`; modify
`packages/core/src/index.ts`; test
`packages/core/src/__tests__/banksync.test.ts`.

**Produces:**
- `export function pickList(j: unknown): unknown[]` — BankSync's list envelopes
  are inconsistent; a list may arrive bare or under `data`, `items`, `results`,
  `banks`, `accounts`, `transactions` or `balances`.
- `export function bankSyncKind(accountType: unknown): AccountNature`
- `export function bankSyncAccountName(a: Record<string, unknown>, institution: string): string`
- `export function bankSyncBalancePence(a, balances, kind): Pence`
- `export function toProviderAccount(raw, bankId, institution): ProviderAccount`
- `export function toProviderConnection(raw): ProviderConnection` — a BankSync
  "bank" is Coast's connection. No consent fields: see §R.2.
- `export function toFeedInput(raw): FeedTransactionInput | undefined`

Tests, beyond the happy path and against the Task 4′ fixtures:
- `pickList` finds the array under each of the seven keys, and returns `[]` for
  `null`, `{}` and a string.
- A spend (negative `amount`) becomes a **negative** `amount_in_minor`, which is
  what `mapFeed` requires; money in stays positive and `mapFeed` then skips it.
- `19.99` becomes `1999` with no IEEE drift.
- A credit-card balance is stored negative, per the working integration.
- An account whose name is only digits, spaces, asterisks or dashes is replaced
  with the institution plus the last four of `accountNumber` — this is real
  behaviour from banks, not defensiveness.
- `pending: true` maps to `status: 'pending'`, **not** dropped. The working
  integration filters pending rows out; this spec requires them flagged, so that
  behaviour is deliberately not copied.
- A row with no usable date is skipped rather than dated today.

### What else changes

- **Task 6** is unaffected: it works on `FeedTransactionInput` and `Transaction`.
- **Task 7** loses the consent-expiry parts of the health display, because
  BankSync's API-key mode exposes no consent object. `connectionHealth` degrades
  to connected versus failed, and the Home staleness line becomes the only
  warning a user gets before permission lapses. That is a real loss and §R.2
  records it.

## Global Constraints

- **The App-id and Secret never reach the app bundle.** Every Salt Edge call goes through the local server. `EXPO_PUBLIC_*` env vars are inlined at bundle time, so a secret in one is a published secret.
- **Request signing is not required in Test status** but is required Live; the server's request builder takes the signing hook now and leaves it unimplemented, so adding it later is one function, not a refactor.
- Base URL is `https://www.saltedge.com/api/v6`. There is no separate sandbox host; fake providers use country code `XF` and are visible to Test and Pending clients by default.
- Money is integer pence. Salt Edge returns `amount` as a **float** — convert with `Math.round(amount * 100)` and never store the float.
- `@coast/engine` is not modified, and no engine input changes meaning.
- `CoastState` **does** gain `connections?: ProviderConnection[]` and
  `lastSyncedAt?: string`. Plan 1's constraint that its shape must not change was
  right for Plan 1; Feature 0 requires connection health and a last-updated time to
  survive a restart, and the store is the only thing that persists. `schemaVersion`
  stays 1 because both fields are optional and `migrate` needs no case for them.
- **Pending transaction ids are not stable.** Salt Edge documents that they can change or disappear on every Connect, Refresh or Reconnect, and says to remove pending transactions on each fetch. Task 5 must therefore delete stored pending feed rows before applying a fetch, not upsert them.
- Tests run with `npm test` from the repo root (jest, node env, roots `packages` and `apps/mobile/src`). `apps/mobile/app` is not scanned. Run `npm test` and `npm run typecheck` before each commit.

## Review Focus

Five things the spec implies that no task's happy-path tests would catch.

1. **A sign-convention error inverting every transaction.** Salt Edge does not document whether money out is negative; the v5 sample suggests it is, and v6 samples show only positive amounts. Guess wrong and income becomes spending. Task 4 settles it from real sandbox data before Task 5 is written, and Task 5 pins the observed direction with a fixture-backed test.
2. **A pending transaction surviving as a ghost after it settles under a new id.** Salt Edge warns pending ids are unstable. Expected: no duplicate and no orphan. Pinned in Task 5.
3. **A float-to-pence rounding error.** `19.99 * 100` is `1998.9999999999998` in IEEE 754. Expected: 1999. Pinned in Task 5.
4. **An expired or revoked consent presented as a healthy connection showing a zero balance.** The spec forbids this explicitly. Expected: "needs reconnection", never a balance of zero. Pinned in Task 2.
5. **A reconnect creating duplicate accounts or transactions.** Feature 0's own acceptance test. Expected: re-running a sync changes nothing. Pinned in Task 5, and it is why accounts are keyed on the provider's id.

---

### Task 1: The normalised provider model and the `Provider` interface

The spec requires every provider call behind a thin internal interface so a provider change does not rewrite feature code.

**Files:**
- Create: `packages/core/src/providers/types.ts`
- Modify: `packages/core/src/index.ts` (export it)
- Test: `packages/core/src/__tests__/providerTypes.test.ts`

**Interfaces:**
- Consumes: `Pence`, `FeedTransactionInput`.
- Produces:
  - `export type AccountNature = 'current' | 'savings' | 'card' | 'credit' | 'investment' | 'other'`
  - `export interface ProviderAccount { id: string; connectionId: string; name: string; nature: AccountNature; balance: Pence; currency: string; maskedNumber?: string }`
  - `export type ConnectionStatus = 'active' | 'inactive' | 'disabled'`
  - `export interface ProviderConnection { id: string; providerName: string; status: ConnectionStatus; lastSuccessAt?: string; lastError?: string; consentExpiresAt?: string; consentStatus?: 'active' | 'expired' | 'revoked'; historyFromDate?: string }` — `historyFromDate` is Feature 0's requirement that a partial history be recorded rather than implied: a bank that returned 32 days must not let a screen claim a full period.
  - `export interface ConnectSession { url: string; expiresAt: string }`
  - `export interface Provider { connect(returnTo: string): Promise<ConnectSession>; listConnections(): Promise<ProviderConnection[]>; listAccounts(connectionId: string): Promise<ProviderAccount[]>; listTransactions(connectionId: string, accountId: string): Promise<FeedTransactionInput[]>; refresh(connectionId: string): Promise<void> }`
  - `export function narrowNature(raw: string): AccountNature` — Salt Edge has fourteen natures; Coast cares about six.

- [ ] **Step 1: Write the failing test**

```ts
it('narrows every Salt Edge nature to one Coast cares about', () => {
  expect(narrowNature('checking')).toBe('current');
  expect(narrowNature('savings')).toBe('savings');
  expect(narrowNature('credit_card')).toBe('card');
  expect(narrowNature('card')).toBe('card');
  expect(narrowNature('debit_card')).toBe('card');
  expect(narrowNature('credit')).toBe('credit');
  expect(narrowNature('loan')).toBe('credit');
  expect(narrowNature('mortgage')).toBe('credit');
  expect(narrowNature('investment')).toBe('investment');
});
it('falls back to other rather than guessing, for a nature it has not seen', () => {
  expect(narrowNature('ewallet')).toBe('other');
  expect(narrowNature('crypto')).toBe('other');
  expect(narrowNature('something_new')).toBe('other');
});
```

- [ ] **Step 2: Run and watch fail**

Run: `npx jest providerTypes`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `types.ts`**

`narrowNature` is a lookup with a default. The `Provider` interface has no implementation in this task — it is the contract Task 4's adapter satisfies.

- [ ] **Step 4: Run and watch pass**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/providers/types.ts packages/core/src/index.ts packages/core/src/__tests__/providerTypes.test.ts
git commit -m "feat(core): a provider-agnostic account and connection model"
```

---

### Task 2: Connection health in plain language

Feature 0 requires "connected, needs reconnection, or sync failed — with a one-tap fix", and forbids presenting an expired connection as a zero balance.

**Files:**
- Create: `packages/core/src/providers/health.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/src/__tests__/health.test.ts`

**Interfaces:**
- Consumes: `ProviderConnection` from Task 1.
- Produces:
  - `export type HealthState = 'connected' | 'syncing_failed' | 'needs_reconnect' | 'consent_expiring' | 'disabled'`
  - `export interface Health { state: HealthState; reason: string; staleHours?: number }` — `reason` is the one plain sentence shown to the user.
  - `export function connectionHealth(c: ProviderConnection, now: Date): Health`
  - `export const CONSENT_WARNING_DAYS = 7`
  - `export const STALE_HOURS = 48`

- [ ] **Step 1: Write the failing tests**

```ts
const base: ProviderConnection = { id: '1', providerName: 'Fake Bank', status: 'active' };
const NOW = new Date('2026-12-03T12:00:00Z');

it('is connected when active with a recent success and a live consent', () => {
  const h = connectionHealth({ ...base, lastSuccessAt: '2026-12-03T06:00:00Z', consentStatus: 'active', consentExpiresAt: '2027-03-01T00:00:00Z' }, NOW);
  expect(h.state).toBe('connected');
});
it('needs a reconnect when the connection is inactive, because Salt Edge cannot refresh one', () => {
  expect(connectionHealth({ ...base, status: 'inactive' }, NOW).state).toBe('needs_reconnect');
});
it('needs a reconnect when the consent expired, and never reports it as connected', () => {
  const h = connectionHealth({ ...base, consentStatus: 'expired', consentExpiresAt: '2026-11-01T00:00:00Z' }, NOW);
  expect(h.state).toBe('needs_reconnect');
});
it('needs a reconnect when the consent was revoked', () => {
  expect(connectionHealth({ ...base, consentStatus: 'revoked' }, NOW).state).toBe('needs_reconnect');
});
it('warns before the consent expires, while the connection still works', () => {
  const h = connectionHealth({ ...base, consentStatus: 'active', consentExpiresAt: '2026-12-08T00:00:00Z', lastSuccessAt: '2026-12-03T06:00:00Z' }, NOW);
  expect(h.state).toBe('consent_expiring');
});
it('reports a failed sync while the connection is still active', () => {
  const h = connectionHealth({ ...base, lastError: 'ConnectionFailed', lastSuccessAt: '2026-12-01T06:00:00Z' }, NOW);
  expect(h.state).toBe('syncing_failed');
});
it('counts how stale the data is, so a screen can say when it last worked', () => {
  const h = connectionHealth({ ...base, consentStatus: 'active', lastSuccessAt: '2026-12-01T12:00:00Z' }, NOW);
  expect(h.staleHours).toBe(48);
});
it('reports a never-synced connection as failed, not as fresh', () => {
  expect(connectionHealth(base, NOW).state).toBe('syncing_failed');
});
it('gives a reason in plain language with no error class in it', () => {
  const h = connectionHealth({ ...base, status: 'inactive' }, NOW);
  expect(h.reason).toMatch(/^[A-Z]/);
  expect(h.reason).not.toMatch(/Error|error_class|null|undefined/);
});
```

- [ ] **Step 2: Run and watch fail**

Run: `npx jest health`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `connectionHealth`**

Precedence, highest first: `disabled`; consent expired or revoked, or status `inactive`, both of which mean reconnect; a `lastError` or no `lastSuccessAt` means the sync failed; consent within `CONSENT_WARNING_DAYS` means expiring; otherwise connected. The order matters — an inactive connection with a stale timestamp is a reconnect, not a stale sync.

- [ ] **Step 4: Run and watch pass**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/providers/health.ts packages/core/src/index.ts packages/core/src/__tests__/health.test.ts
git commit -m "feat(core): say what a connection's state means in one sentence"
```

---

### Task 3: The local provider server

Salt Edge authenticates with an `App-id` and `Secret` on every request. Neither can be in an Expo bundle, so a server holds them. This replaces `spike/bank-sync/server.mjs`, which targeted TrueLayer.

**Files:**
- Create: `server/saltedge.mjs`, `server/.env.example`, `server/README.md`
- Modify: `.gitignore` (add `server/.env`)
- Delete: `spike/bank-sync/` (superseded; its README's findings are already in the spec)

**No unit tests, deliberately.** This is a thin proxy: every line either sets a
header, forwards a path, or follows `meta.next_page`. Its verification is the two
empirical checks in steps 3 and 4, which prove the chain to Salt Edge end to end —
a mock of Salt Edge would only assert that the mock was called. The one piece with
real logic, mapping their shapes onto Coast's, is Task 5 and is fully tested there.

**Interfaces:**
- Produces an HTTP API on `http://localhost:4000`, which the app consumes:
  - `GET /health` → `{ ok: true, configured: boolean }`
  - `POST /customer` → `{ customerId }` (idempotent: reuses a stored identifier)
  - `POST /connect` with `{ returnTo }` → `{ url, expiresAt }`
  - `GET /connections` → `ProviderConnection[]`
  - `GET /accounts?connectionId=` → `ProviderAccount[]`
  - `GET /transactions?connectionId=&accountId=&pending=` → raw Salt Edge transaction array
  - `POST /refresh` with `{ connectionId }` → `{ ok }`

- [ ] **Step 1: Write `server/.env.example` and `server/README.md` first**

`.env.example` names `SALTEDGE_APP_ID`, `SALTEDGE_SECRET`, `SALTEDGE_CUSTOMER_IDENTIFIER` and `COAST_RETURN_TO`, with no values. The README says in three lines how to fill it and that the real `.env` is gitignored and must never be committed.

- [ ] **Step 2: Implement the server**

One `saltedge(path, { method, body })` helper that sets `App-id`, `Secret`, `Accept: application/json` and `Content-type: application/json`, and takes an unimplemented `sign()` hook so Live signing is a later one-function change. Routes map one-to-one onto the list above. Connect body per the docs: `data.customer_id`, `data.consent.scopes: ['accounts','transactions']`, `data.consent.period_days`, `data.attempt.fetch_scopes: ['accounts','balance','transactions']`, `data.attempt.return_to`, `data.provider.include_sandboxes: true`, `data.return_connection_id: true`. Follow `meta.next_page` for pagination, capped at 20 pages.

Refuse to start with a one-line message if `SALTEDGE_APP_ID` or `SALTEDGE_SECRET` is missing, rather than failing per-request later.

- [ ] **Step 3: Verify it starts and reports its own configuration**

Run: `node server/saltedge.mjs` with no `.env`
Expected: it exits with a message naming the two missing variables, not a stack trace.

Run: `SALTEDGE_APP_ID=x SALTEDGE_SECRET=y node server/saltedge.mjs` then `curl -s localhost:4000/health`
Expected: `{"ok":true,"configured":true}`.

- [ ] **Step 4: Verify it reaches Salt Edge and surfaces their error**

Run: with the deliberately invalid credentials above, `curl -s -X POST localhost:4000/customer`
Expected: a 4xx carrying Salt Edge's own error class (for example `AppIdNotProvided` or a credentials error) — proving the whole chain app → server → Salt Edge, exactly as the TrueLayer spike proved its own.

- [ ] **Step 5: Commit**

```bash
git add server .gitignore && git rm -r spike/bank-sync
git commit -m "feat(server): hold the Salt Edge credentials outside the bundle"
```

---

### Task 4: Probe the sandbox and record what it actually returns

**This task is an integration probe, not TDD, and it is the only task that needs your credentials.** Its output is fixture files that Task 5 is written against. It exists because the spec says to test the full consent, backfill and refresh cycle in the sandbox *before* designing screens around assumed data — and because the sign convention on `amount` is undocumented.

**Files:**
- Create: `server/probe.mjs`
- Create (output, committed): `packages/core/src/__tests__/fixtures/saltedge-accounts.json`, `saltedge-transactions.json`, `saltedge-connection.json`, `saltedge-consent.json`

- [ ] **Step 1: Write the probe**

It creates a customer, starts a connect session, prints the `connect_url`, and waits. You open the URL, choose `fakebank_oauth_with_pending_xf` — the fake provider that returns pending transactions, which Review Focus 2 needs — and complete it with the credentials the widget's own Instructions field shows. The probe then polls `GET /connections` until `last_attempt.finished` is true, fetches connections, consents, accounts, transactions and pending transactions, and writes each raw response to a fixture file.

- [ ] **Step 2: Run it against the sandbox**

Run: `node server/probe.mjs`
Expected: four fixture files written, and a printed summary.

- [ ] **Step 3: Read the summary and record the sign convention**

The probe prints, for the largest-magnitude transaction, its `amount`, `status`, `mode` and `description`. Decide from real data whether money out is negative, and write the answer into `packages/core/src/providers/saltedge.ts`'s header comment as an observation with the date — not as an assumption. If the sandbox shows debits as positive, say so; Task 5's conversion follows what was observed, not what v5 suggested.

Expected: an unambiguous answer. If every amount is positive and no direction is distinguishable, stop and report it — the plan cannot proceed on a guess, and `mode` or `extra.posted_by_aspsp` may carry the direction instead.

- [ ] **Step 4: Commit the fixtures and the finding**

```bash
git add server/probe.mjs packages/core/src/__tests__/fixtures
git commit -m "test(core): record what the Salt Edge sandbox actually returns"
```

---

### Task 5: The Salt Edge adapter

**Files:**
- Create: `packages/core/src/providers/saltedge.ts`
- Modify: `packages/core/src/index.ts`
- Test: `packages/core/src/__tests__/saltedge.test.ts`

**Interfaces:**
- Consumes: the fixtures from Task 4; `ProviderAccount`, `ProviderConnection`, `narrowNature` from Task 1; `FeedTransactionInput` from `bankSync.ts`.
- Produces:
  - `export function toProviderAccount(raw: unknown): ProviderAccount`
  - `export function toProviderConnection(rawConnection: unknown, rawConsent?: unknown): ProviderConnection`
  - `export function toFeedInput(raw: unknown): FeedTransactionInput | undefined` — `undefined` for a row Coast must not ingest (`duplicated: true`, or `mode: 'transfer'`, which the spec says is never spending).
  - `export function penceFromFloat(amount: number): Pence`

- [ ] **Step 1: Write the failing tests, against the recorded fixtures**

```ts
import accounts from './fixtures/saltedge-accounts.json';
import transactions from './fixtures/saltedge-transactions.json';

it('rounds a float amount to pence without IEEE drift', () => {
  expect(penceFromFloat(19.99)).toBe(1999);
  expect(penceFromFloat(0.07)).toBe(7);
  expect(penceFromFloat(1234.56)).toBe(123456);
});
it('maps a real sandbox account, masked number and all', () => {
  const a = toProviderAccount(accounts.data[0]);
  expect(a.balance).toBe(penceFromFloat(accounts.data[0].balance));
  expect(a.currency).toBe(accounts.data[0].currency_code);
  expect(a.nature).toMatch(/current|savings|card|credit|investment|other/);
});
it('maps every real sandbox transaction into something mapFeed accepts', () => {
  const mapped = transactions.data.map(toFeedInput).filter(Boolean) as FeedTransactionInput[];
  const { rows, skipped } = mapFeed(mapped);
  expect(rows.length + skipped.length).toBe(mapped.length);
});
it('gives a debit a negative amount_in_minor, as mapFeed requires', () => {
  // The direction was observed in the sandbox in Task 4, not assumed.
  const debit = transactions.data.find((t: any) => t.mode === 'normal')!;
  expect(toFeedInput(debit)!.amount_in_minor).toBeLessThan(0);
});
it('refuses a row Salt Edge has already marked a duplicate', () => {
  expect(toFeedInput({ ...transactions.data[0], duplicated: true })).toBeUndefined();
});
it('refuses a transfer, which the spec says is never spending', () => {
  expect(toFeedInput({ ...transactions.data[0], mode: 'transfer' })).toBeUndefined();
});
it('carries pending through as a status mapFeed understands', () => {
  expect(toFeedInput({ ...transactions.data[0], status: 'pending' })!.status).toBe('pending');
  expect(toFeedInput({ ...transactions.data[0], status: 'posted' })!.status).toBe('settled');
});
it('reads consent expiry and status onto the connection', () => {
  const c = toProviderConnection(connection.data, consent.data[0]);
  expect(c.consentExpiresAt).toBe(consent.data[0].expires_at);
  expect(c.consentStatus).toBe(consent.data[0].status);
});
it('records how far back the history actually goes, from last_attempt', () => {
  const c = toProviderConnection(connection.data, consent.data[0]);
  expect(c.historyFromDate).toBe(connection.data.last_attempt.fetch_from_date);
});
it('leaves historyFromDate absent rather than inventing one when the attempt has no date', () => {
  const raw = { ...connection.data, last_attempt: { ...connection.data.last_attempt, fetch_from_date: null } };
  expect(toProviderConnection(raw, consent.data[0]).historyFromDate).toBeUndefined();
});
```

- [ ] **Step 2: Run and watch fail**

Run: `npx jest saltedge`
Expected: FAIL, module not found. (`resolveJsonModule` must be on in `tsconfig.base.json`; if it is not, turning it on is part of this step.)

- [ ] **Step 3: Implement the adapter**

`penceFromFloat` is `Math.round(amount * 100)`. `toFeedInput` maps `id`, `made_on` → `timestamp`, `description`, `currency_code` → `currency`, `status: 'posted'` → `'settled'`, and the amount with the direction Task 4 observed.

- [ ] **Step 4: Run the whole suite**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/providers/saltedge.ts packages/core/src/index.ts packages/core/src/__tests__/saltedge.test.ts
git commit -m "feat(core): map Salt Edge onto the shape mapFeed already consumes"
```

---

### Task 6: Sync into the store, without duplicates or pending ghosts

**Files:**
- Create: `apps/mobile/src/store/sync.ts`
- Test: `apps/mobile/src/__tests__/sync.test.ts`

**Interfaces:**
- Consumes: `toFeedInput`, `mapFeed`, `dedupeAgainst`, `toTransaction`, `feedTransactionId`.
- Produces:
  - `export interface SyncResult { added: Transaction[]; removedPendingIds: string[]; duplicates: number; skipped: Skipped[] }`
  - `export function applySync(raw: unknown[], existing: Transaction[]): SyncResult`

- [ ] **Step 1: Write the failing tests**

```ts
it('re-running a sync with the same page adds nothing', () => {
  const first = applySync(page, []);
  const second = applySync(page, first.added);
  expect(second.added).toEqual([]);
});
it('drops stored pending rows before applying, because their ids are not stable', () => {
  const held = [{ ...txn, id: 'feed:p1', source: 'feed' as const, pending: true }];
  expect(applySync(page, held).removedPendingIds).toEqual(['feed:p1']);
});
it('never drops a settled row, or a pending row the user typed themselves', () => {
  const held = [
    { ...txn, id: 'feed:s1', source: 'feed' as const },
    { ...txn, id: 't_manual', source: 'manual' as const, pending: true },
  ];
  expect(applySync(page, held).removedPendingIds).toEqual([]);
});
it('a pending row that settles under a new id leaves no ghost and no duplicate', () => {
  const asPending = applySync([pendingRaw('p1')], []);
  const after = applySync([settledRaw('s9')], asPending.added);
  expect(after.removedPendingIds).toEqual(['feed:p1']);
  expect(after.added).toHaveLength(1);
});
```

- [ ] **Step 2: Run and watch fail**

Run: `npx jest sync.test`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `applySync`**

Order matters: collect `removedPendingIds` from existing rows where `source === 'feed' && pending`, exclude those from the set the dedupe compares against, then `mapFeed` → `dedupeAgainst` → `toTransaction`. A caller applies the removals and the additions in one store update.

- [ ] **Step 4: Run and watch pass**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/store/sync.ts apps/mobile/src/__tests__/sync.test.ts
git commit -m "feat(mobile): apply a sync without duplicates or pending ghosts"
```

---

### Task 7: The connection screen

Replaces `apps/mobile/app/bank-sync.tsx`, which was the TrueLayer spike's screen.

**Files:**
- Modify: `apps/mobile/app/bank-sync.tsx`
- Modify: `apps/mobile/src/store/store.ts` (a `connections` slice and `applySyncResult`)
- Test: `apps/mobile/src/__tests__/store.test.ts`

**Interfaces:**
- Consumes: `connectionHealth`, `applySync`, `SyncResult`.
- Produces on the store: `connections: ProviderConnection[]`, `lastSyncedAt?: string`, `applySyncResult(r: SyncResult): void`.

- [ ] **Step 1: Write the failing store tests**

```ts
it('applies removals and additions in one update, so no frame shows half a sync', () => {
  coastStore.getState().hydrate(seedWith([pendingFeedRow]));
  coastStore.getState().applySyncResult({ added: [settled], removedPendingIds: ['feed:p1'], duplicates: 0, skipped: [] });
  const ids = coastStore.getState().data.transactions.map((t) => t.id);
  expect(ids).toContain(settled.id);
  expect(ids).not.toContain('feed:p1');
});
it('records when the sync succeeded, so the screen can show it after a restart', () => {
  coastStore.getState().applySyncResult({ added: [], removedPendingIds: [], duplicates: 0, skipped: [] });
  expect(coastStore.getState().data.lastSyncedAt).toBeDefined();
});
it('an existing CoastState with neither field still loads, so no migration is needed', () => {
  const old = JSON.parse(JSON.stringify(SEED_STATE));
  delete old.connections;
  delete old.lastSyncedAt;
  expect(() => coastStore.getState().hydrate(old)).not.toThrow();
  expect(coastStore.getState().data.connections ?? []).toEqual([]);
});
```

- [ ] **Step 2: Run and watch fail**

Run: `npx jest store.test`
Expected: FAIL on the two new tests.

- [ ] **Step 3: Implement, then build the screen**

The screen shows: a connect button; after connecting, each account by name with its masked number and balance, which is Feature 0's confirmation requirement; the health sentence from Task 2 with a one-tap reconnect when the state calls for it; and a "last updated" line. It stays behind `EXPO_PUBLIC_BANK_SYNC` until Feature 1 replaces onboarding.

- [ ] **Step 4: Run the suite, then look at it**

Run: `npm test && npm run typecheck`, then launch the app on the simulator and walk the flow.
Expected: PASS, and a screenshot of the connected state showing a real sandbox balance. A green suite is not evidence the screen renders.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/app/bank-sync.tsx apps/mobile/src/store/store.ts apps/mobile/src/__tests__/store.test.ts
git commit -m "feat(mobile): connect a bank, confirm the account, show the sync's health"
```

---

## Done when

Feature 0's own acceptance tests pass: a test user connects, sees the correct sandbox balance, and sees transactions matching the fake bank; reconnecting creates no duplicate accounts or transactions. Plus: connection health and last-updated are visible and readable without support, and the sign convention is recorded as an observation rather than an assumption.

Not covered, by design: Features 1–5, Supabase, and the real-bank path — the sandbox is the whole scope here.
