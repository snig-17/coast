# Coast Accounts — Foundation Implementation Plan (Plan 1 of 3)

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Give Coast a per-row write path with an offline mutation queue, and one dedupe instead of two, so the backend in Plan 2 has something to sync against.

**Architecture:** Nothing in this plan talks to a network. The Zustand store gains per-entity actions that each emit one `Mutation` into an in-store queue persisted beside the state blob; the queue is inert until an account exists, which is how the spec keeps sign-in optional. The two duplicate-detection functions collapse into one in `@coast/core`. The finance engine is not touched.

**Tech Stack:** TypeScript, Zustand vanilla store, AsyncStorage, jest + ts-jest (node environment).

**Spec:** [docs/superpowers/specs/2026-12-02-coast-accounts-design.md](../specs/2026-12-02-coast-accounts-design.md)

## Scope: why this is Plan 1 of 3

The spec's subsystems are sequential, not independent, and the Supabase project **does not exist yet** — the user owns creating it (§4), so there is no URL, no key and no chosen region to write tasks against. This plan therefore covers only the part that is provider-agnostic, backend-agnostic and testable today, and which §9 names as the largest single piece of work in the build.

- **Plan 1 (this one):** write path, mutation queue, unified dedupe, `'feed'` source, the `hasOwnData` predicate §13 depends on.
- **Plan 2 (blocked on the Supabase project existing):** schema and RLS from §7, auth, hydration, reconcile, queue drain, account deletion.
- **Plan 3 (blocked on Plan 2 and on BankSync credentials):** Edge Functions, the link flow and interim callback from §10, `ignored_feed_rows`, the staleness line on Home.

Plan 1 ships value on its own: edit and delete, which the app cannot do today at all.

## Global Constraints

- Money is integer pence everywhere (`Pence`). No floats, no currency strings in logic.
- `@coast/engine` and the engine's tests are not modified. `CoastState`'s shape does not change in this plan beyond the `EntrySource` union.
- Home never renders a loading state for the spend room. Nothing in this plan may add an `await` to a render path.
- `updated_at` is server-written; the client orders its own queue with a monotonic `seq` that never leaves the device.
- Anonymous mode is full-featured and indefinite. Every action works with no account; the queue only accumulates once `accountId` is set.
- Tests run under `jest` with `testEnvironment: 'node'`, roots `packages` and `apps/mobile/src`, and `@coast/core` / `@coast/engine` mapped to source. Tests go in `__tests__` directories under those roots — never under `apps/mobile/app`, which jest does not scan.
- Run the whole suite with `npm test` from the repo root and `npm run typecheck` before each commit.

## Review Focus

Five things the spec implies that no task's own happy-path tests would catch. Each line's test is added to the task named.

1. **A hand-edited feed transaction being silently reverted by the next sync.** A user recategorises a `source: 'feed'` row; Plan 3's upsert on `external_id` overwrites it. Expected: the edit survives. Pinned in Task 4 by an `editedAt` marker the sync must respect.
2. **A queued update for a row deleted locally before the queue drains.** Expected: the delete wins and the update never resurrects the row. Pinned in Task 3's `collapse` tests.
3. **A corrupt or absent queue in storage.** `deserialize` already falls back for state; the queue needs the same or the app cannot start. Expected: an empty queue, not a throw. Pinned in Task 5.
4. **Demo seed data pushed up as a new account's real history.** `SEED_STATE.onboardingComplete` is `false` and `loadState` returns the seed when storage is empty, and the seed carries four demo payments, three leaks and a statement (though no transactions), so "cache is not empty" is true for every fresh install. Expected: nothing is pushed. Pinned in Task 7.
5. **A queue that grows without bound across weeks offline.** Expected: collapsing keeps it proportional to rows touched, not to edits made. Pinned in Task 3.

---

### Task 1: `EntrySource` gains `'feed'`

**Files:**
- Modify: `packages/core/src/types.ts` (the `EntrySource` union)
- Modify: `packages/core/src/bankSync.ts` (`toTransaction`)
- Test: `packages/core/src/__tests__/bankSync.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces: `EntrySource = 'manual' | 'import' | 'feed'`. Later tasks and Plan 3 distinguish feed rows by it.

- [ ] **Step 1: Write the failing test**

```ts
it('marks mapped feed rows as source feed, not import', () => {
  const { rows } = mapFeed([feed()]);   // feed() is the factory already in this file
  expect(toTransaction(rows[0]).source).toBe('feed');
});
```

- [ ] **Step 2: Run it and watch it fail**

Run: `npx jest packages/core/src/__tests__/bankSync.test.ts -t "source feed"`
Expected: FAIL, received `"import"`.

- [ ] **Step 3: Add `'feed'` to `EntrySource` and return it from `toTransaction`**

- [ ] **Step 4: Run the full suite**

Run: `npm test && npm run typecheck`
Expected: PASS. A narrowing on `source` elsewhere that no longer compiles is a real finding — fix it rather than widening a cast.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/types.ts packages/core/src/bankSync.ts packages/core/src/__tests__/bankSync.test.ts
git commit -m "feat(core): distinguish feed transactions from CSV imports"
```

---

### Task 2: One dedupe, not two

The headline finding of the spike (§11): `dedupKey` in `importCsv.ts` compares merchants with an exact lowercased string, so the feed's enriched `Tesco` and an Amex CSV's `TESCO STORES 3297 LONDON` hash differently and every already-imported purchase is counted twice.

**Files:**
- Create: `packages/core/src/dedupe.ts`
- Modify: `packages/core/src/bankSync.ts` (`dedupeAgainst` delegates; delete the private `looksLikeSameMerchant`)
- Modify: `packages/core/src/index.ts` (export `./dedupe`)
- Modify: `apps/mobile/src/store/importCsv.ts` (`buildImportSession` uses it; delete `dedupKey`)
- Test: `packages/core/src/__tests__/dedupe.test.ts`, `apps/mobile/src/__tests__/importCsv.test.ts`
- Also move: `bankSync.test.ts` imports `normaliseMerchant` from `'../bankSync'` and has a
  `describe('normaliseMerchant')` block — move that block to `dedupe.test.ts` and drop the
  import. `importCsv.test.ts` imports `dedupKey` and tests it — delete those tests with the
  function; the new duplicate test below replaces them.

**Interfaces:**
- Consumes: `Transaction`, `Pence` from `@coast/core`.
- Produces:
  - `export interface SpendLike { date: string; amount: Pence; merchant?: string; note?: string }`
  - `export function normaliseMerchant(raw: string): string` — moved here from `bankSync.ts`, same behaviour.
  - `export function isLikelySame(a: SpendLike, b: SpendLike): boolean`
  - `export function findDuplicate(row: SpendLike, existing: Transaction[], claimed: Set<string>): Transaction | undefined` — adds the match's `id` to `claimed`, so one existing row is never claimed twice.

- [ ] **Step 1: Write the failing tests**

```ts
const tesco = { date: '2026-11-04', amount: 1250, merchant: 'TESCO STORES 3297 LONDON' };

it('matches an enriched merchant name against a raw CSV descriptor', () => {
  expect(isLikelySame({ date: '2026-11-04', amount: 1250, merchant: 'Tesco' }, tesco)).toBe(true);
});
it('does not match different merchants of similar length', () => {
  expect(isLikelySame({ date: '2026-11-04', amount: 500, merchant: 'Pret' },
                      { date: '2026-11-04', amount: 500, merchant: 'Greggs' })).toBe(false);
});
it('requires the same date and amount', () => {
  expect(isLikelySame({ date: '2026-11-05', amount: 1250, merchant: 'Tesco' }, tesco)).toBe(false);
});
it('claims each existing row at most once, so two genuine same-day purchases both survive', () => {
  const existing = [txn('a', 1250, 'Tesco'), txn('b', 1250, 'Tesco')];
  const claimed = new Set<string>();
  expect(findDuplicate(tesco, existing, claimed)!.id).toBe('a');
  expect(findDuplicate(tesco, existing, claimed)!.id).toBe('b');
  expect(findDuplicate(tesco, existing, claimed)).toBeUndefined();
});
```

And in `importCsv.test.ts`, the case the old `dedupKey` missed:

```ts
it('flags a CSV row as duplicate when the store holds the same spend under an enriched name', () => {
  const existing = [{ id: 'f1', amount: 1250, categoryId: 'food', date: '2026-11-04',
                      merchant: 'Tesco', source: 'feed' as const }];
  const session = buildImportSession(csvWith('TESCO STORES 3297 LONDON', 1250, '2026-11-04'), existing);
  expect(session.rows[0].duplicate).toBe(true);
  expect(session.rows[0].include).toBe(false);
});
```

- [ ] **Step 2: Run them and watch them fail**

Run: `npx jest dedupe importCsv`
Expected: FAIL — `dedupe.ts` does not exist; the `importCsv` case reports `duplicate: false`.

- [ ] **Step 3: Implement `dedupe.ts` and rewire both call sites**

Move `normaliseMerchant` and the likeness rule (`shorter.length >= 4 && longer.startsWith(shorter)` after normalising) out of `bankSync.ts` unchanged. `isLikelySame` requires equal `date` and equal `amount` before comparing merchants, and falls back to `note` when `merchant` is absent. `buildImportSession` replaces its `existingKeys` set with a `claimed` set and a `findDuplicate` call per row.

- [ ] **Step 4: Run the full suite**

Run: `npm test && npm run typecheck`
Expected: PASS, including the 18 existing `bankSync` tests unchanged — `dedupeAgainst`'s behaviour must not shift.

- [ ] **Step 5: Commit**

```bash
git add packages/core/src/dedupe.ts packages/core/src/bankSync.ts packages/core/src/index.ts apps/mobile/src/store/importCsv.ts packages/core/src/__tests__/dedupe.test.ts apps/mobile/src/__tests__/importCsv.test.ts
git commit -m "fix(core): one duplicate rule for CSV and feed, so imports stop double-counting"
```

---

### Task 3: Mutations and the queue

**Files:**
- Create: `apps/mobile/src/store/mutations.ts`
- Test: `apps/mobile/src/__tests__/mutations.test.ts`

**Interfaces:**
- Consumes: nothing.
- Produces:
  - `export type Entity = 'transaction' | 'payment' | 'fund' | 'leak' | 'statement' | 'profile'`
  - `export interface Mutation { seq: number; entity: Entity; op: 'upsert' | 'delete'; id: string; payload?: unknown }`
  - `export function enqueue(queue: Mutation[], next: Omit<Mutation, 'seq'>): Mutation[]` — appends with `seq` one above the highest present, or 1 for an empty queue.
  - `export function collapse(queue: Mutation[]): Mutation[]` — one entry per `entity:id`, keeping the highest `seq`, in ascending `seq` order.

- [ ] **Step 1: Write the failing tests**

```ts
it('assigns monotonic seq from one', () => {
  const q = enqueue(enqueue([], upsert('transaction', 't1')), upsert('payment', 'p1'));
  expect(q.map((m) => m.seq)).toEqual([1, 2]);
});
it('collapses repeated edits of one row to the last', () => {
  let q: Mutation[] = [];
  for (const amount of [100, 200, 300]) q = enqueue(q, upsert('transaction', 't1', { amount }));
  const c = collapse(q);
  expect(c).toHaveLength(1);
  expect(c[0].payload).toEqual({ amount: 300 });
});
it('lets a later delete win over an earlier upsert', () => {
  const q = enqueue(enqueue([], upsert('transaction', 't1')), del('transaction', 't1'));
  expect(collapse(q)).toEqual([expect.objectContaining({ op: 'delete', id: 't1' })]);
});
it('lets a later upsert win over an earlier delete', () => {
  const q = enqueue(enqueue([], del('transaction', 't1')), upsert('transaction', 't1'));
  expect(collapse(q)[0].op).toBe('upsert');
});
it('keeps different rows apart', () => {
  const q = enqueue(enqueue([], upsert('transaction', 't1')), upsert('transaction', 't2'));
  expect(collapse(q)).toHaveLength(2);
});
```

- [ ] **Step 2: Run and watch fail**

Run: `npx jest mutations`
Expected: FAIL, module not found.

- [ ] **Step 3: Implement `mutations.ts`**

`collapse` keyed on `` `${entity}:${id}` ``. The ordering rules fall out of "highest seq wins" — no special case for delete is needed, and adding one would be wrong.

- [ ] **Step 4: Run and watch pass**

Run: `npx jest mutations && npm run typecheck`
Expected: PASS, 5 tests.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/store/mutations.ts apps/mobile/src/__tests__/mutations.test.ts
git commit -m "feat(mobile): a collapsing mutation queue for offline writes"
```

---

### Task 4: Per-entity store actions

**Files:**
- Modify: `apps/mobile/src/store/store.ts`
- Test: `apps/mobile/src/__tests__/store.test.ts`

**Interfaces:**
- Consumes: `Mutation`, `enqueue` from Task 3; `Transaction`, `Payment`, `Fund` from `@coast/core`.
- Produces, added to `CoastStore`:
  - `queue: Mutation[]`
  - `editTransaction(t: Transaction): void`, `deleteTransaction(id: string): void`
  - `editPayment(p: Payment): void`, `deletePayment(id: string): void`
  - `addFund(f: Fund): void`, `editFund(f: Fund): void`, `deleteFund(id: string): void`
  - `setPlan(plan: BudgetPlan): void`
  - Existing actions keep their names and signatures and additionally enqueue: `addTransaction`, `addTransactions`, `addPayment`, `setProfileName`, `completeOnboarding`, `stampStatement`, `closeLeakById`.
  - `editTransaction` stamps `editedAt` (ISO string) on the stored row — Review Focus 1. `Transaction` gains `editedAt?: string` in `packages/core/src/types.ts`; Plan 3's upsert must not overwrite a row that has it.

- [ ] **Step 1: Write the failing tests**

```ts
it('editTransaction replaces the row in place and enqueues one upsert', () => {
  coastStore.getState().editTransaction({ ...txn, id: 't_seed_1', categoryId: 'groceries' });
  const d = coastStore.getState();
  expect(d.data.transactions.find((t) => t.id === 't_seed_1')!.categoryId).toBe('groceries');
  expect(collapse(d.queue)).toEqual([expect.objectContaining({ entity: 'transaction', id: 't_seed_1', op: 'upsert' })]);
});
it('editTransaction stamps editedAt so a later sync cannot silently revert it', () => {
  coastStore.getState().editTransaction({ ...txn, id: 't_seed_1', categoryId: 'groceries' });
  expect(coastStore.getState().data.transactions.find((t) => t.id === 't_seed_1')!.editedAt).toBeDefined();
});
it('deleteTransaction removes the row and enqueues a delete', () => {
  const before = coastStore.getState().data.transactions.length;
  coastStore.getState().deleteTransaction('t_seed_1');
  expect(coastStore.getState().data.transactions).toHaveLength(before - 1);
  expect(coastStore.getState().queue.at(-1)).toMatchObject({ op: 'delete', id: 't_seed_1' });
});
it('deleting an unknown id changes nothing and enqueues nothing', () => {
  const before = coastStore.getState().data.transactions.length;
  coastStore.getState().deleteTransaction('nope');
  expect(coastStore.getState().data.transactions).toHaveLength(before);
  expect(coastStore.getState().queue).toHaveLength(0);
});
it('addTransactions enqueues one mutation per row', () => {
  coastStore.getState().addTransactions([txnA, txnB]);
  expect(coastStore.getState().queue).toHaveLength(2);
});
it('seq stays monotonic across mixed entities', () => {
  coastStore.getState().addTransaction(txn);
  coastStore.getState().addPayment(pay);
  coastStore.getState().deleteTransaction(txn.id);
  expect(coastStore.getState().queue.map((m) => m.seq)).toEqual([1, 2, 3]);
});

Read `coastStore.getState()` fresh in each assertion: the state object is replaced on every
`set`, so a reference captured before a mutation shows the old `queue`.
```

The existing nine `store.test.ts` tests stay and must keep passing unchanged — the read shape `data` does not move.

- [ ] **Step 2: Run and watch fail**

Run: `npx jest store.test`
Expected: FAIL on the new tests only.

- [ ] **Step 3: Implement the actions**

Each mutating action produces the new `data` and the new `queue` in a single `set`, so a subscriber never observes one without the other — `_layout.tsx` persists on every emission. `hydrate` and `reset` set `queue: []`: hydration is not a user edit, and `reset` is the user discarding their data.

- [ ] **Step 4: Run and watch pass**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/store/store.ts packages/core/src/types.ts apps/mobile/src/__tests__/store.test.ts
git commit -m "feat(mobile): per-row edit and delete, each emitting one mutation"
```

---

### Task 5: Persist the queue beside the state

**Files:**
- Modify: `apps/mobile/src/store/persistence.ts`
- Modify: `apps/mobile/app/_layout.tsx`
- Test: `apps/mobile/src/__tests__/persistence.test.ts`

**Interfaces:**
- Consumes: `KeyValueStore`, `Mutation`.
- Produces: `QUEUE_KEY = 'coast/queue/v1'`, `loadQueue(kv): Promise<Mutation[]>`, `saveQueue(kv, q): Promise<void>`.

- [ ] **Step 1: Write the failing tests**

```ts
it('round-trips a queue', async () => {
  await saveQueue(kv, [{ seq: 1, entity: 'transaction', op: 'upsert', id: 't1' }]);
  expect(await loadQueue(kv)).toHaveLength(1);
});
it('returns an empty queue when nothing is stored', async () => {
  expect(await loadQueue(emptyKv)).toEqual([]);
});
it('returns an empty queue rather than throwing on corrupt JSON', async () => {
  await kv.setItem(QUEUE_KEY, '{not json');
  expect(await loadQueue(kv)).toEqual([]);
});
it('returns an empty queue when the stored value is not an array of mutations', async () => {
  await kv.setItem(QUEUE_KEY, '{"seq":1}');
  expect(await loadQueue(kv)).toEqual([]);
});
```

- [ ] **Step 2: Run and watch fail**

Run: `npx jest persistence`
Expected: FAIL, `loadQueue` not exported.

- [ ] **Step 3: Implement, and wire `_layout.tsx`**

`loadQueue` validates that the parsed value is an array whose entries carry a numeric `seq` and a known `entity`, mirroring `isCoastState`'s shape check. In `_layout.tsx`, load the queue in the same `useEffect` as `loadState` before `setHydrated(true)`, and extend the existing `coastStore.subscribe` to call `saveQueue` with `collapse(state.queue)`. Do not add a second subscription, and do not change the splash-hold behaviour — Home must still never render a spinner.

- [ ] **Step 4: Run and watch pass**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/store/persistence.ts apps/mobile/app/_layout.tsx apps/mobile/src/__tests__/persistence.test.ts
git commit -m "feat(mobile): survive a restart with pending writes"
```

---

### Task 6: Anonymous mode keeps the queue inert

**Files:**
- Create: `apps/mobile/src/store/session.ts`
- Modify: `apps/mobile/src/store/store.ts`
- Test: `apps/mobile/src/__tests__/session.test.ts`

**Interfaces:**
- Consumes: `CoastState`.
- Produces:
  - `export interface Session { accountId: string | null }`
  - `export const ANONYMOUS: Session = { accountId: null }`
  - `export function shouldQueue(s: Session): boolean`
  - On the store: `session: Session`, `signedIn(accountId: string): void`, `signedOut(): void`.

- [ ] **Step 1: Write the failing tests**

```ts
it('does not accumulate mutations while anonymous', () => {
  coastStore.getState().addTransaction(txn);
  expect(coastStore.getState().queue).toEqual([]);
});
it('accumulates mutations once signed in', () => {
  coastStore.getState().signedIn('acct_1');
  coastStore.getState().addTransaction(txn);
  expect(coastStore.getState().queue).toHaveLength(1);
});
it('still applies the edit locally while anonymous', () => {
  const before = coastStore.getState().data.transactions.length;
  coastStore.getState().addTransaction(txn);
  expect(coastStore.getState().data.transactions).toHaveLength(before + 1);
});
it('signedOut clears the queue, because it belonged to that account', () => {
  const s = coastStore.getState();
  s.signedIn('acct_1'); s.addTransaction(txn); s.signedOut();
  expect(coastStore.getState().queue).toEqual([]);
});
```

- [ ] **Step 2: Run and watch fail**

Run: `npx jest session`
Expected: FAIL — the third test passes already; the others fail.

- [ ] **Step 3: Implement**

Every mutating action checks `shouldQueue(get().session)` and skips the `enqueue` when false. The local `data` update is unconditional — that is the whole point of §12.

- [ ] **Step 4: Run and watch pass**

Run: `npm test && npm run typecheck`
Expected: PASS. Task 4's queue tests need `signedIn` in their `beforeEach`; updating them is part of this task.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/store/session.ts apps/mobile/src/store/store.ts apps/mobile/src/__tests__/session.test.ts apps/mobile/src/__tests__/store.test.ts
git commit -m "feat(mobile): keep sign-in optional by making the queue account-scoped"
```

---

### Task 7: `hasOwnData`, so demo data is never pushed up

§13 pushes local state to a new empty account. The naive test — a non-empty cache — is true on every fresh install, because `loadState` returns `SEED_STATE` when storage is empty and the seed is full of demo transactions, leaks and statements.

**Files:**
- Modify: `apps/mobile/src/store/session.ts`
- Test: `apps/mobile/src/__tests__/session.test.ts`

**Interfaces:**
- Consumes: `CoastState`, `SEED_STATE`.
- Produces: `export function hasOwnData(state: CoastState): boolean`. Plan 2's first-sign-in push-up calls this and nothing else.

- [ ] **Step 1: Write the failing tests**

```ts
it('is false for the seed state a fresh install holds', () => {
  expect(hasOwnData(SEED_STATE)).toBe(false);
});
it('is false for seed data that has transactions but no completed onboarding', () => {
  expect(SEED_STATE.transactions.length).toBeGreaterThan(0);
  expect(hasOwnData({ ...SEED_STATE, transactions: [...SEED_STATE.transactions] })).toBe(false);
});
it('is true once the user has completed onboarding', () => {
  expect(hasOwnData({ ...SEED_STATE, onboardingComplete: true })).toBe(true);
});
```

- [ ] **Step 2: Run and watch fail**

Run: `npx jest session -t hasOwnData`
Expected: FAIL, not exported.

- [ ] **Step 3: Implement `hasOwnData`**

It returns `state.onboardingComplete`. The second test is the one that matters: it documents why a transaction count is not the test, so nobody later "improves" it into a bug.

- [ ] **Step 4: Run the full suite**

Run: `npm test && npm run typecheck`
Expected: PASS.

- [ ] **Step 5: Commit**

```bash
git add apps/mobile/src/store/session.ts apps/mobile/src/__tests__/session.test.ts
git commit -m "feat(mobile): tell the user's own data apart from demo seed data"
```

---

## Done when

`npm test` and `npm run typecheck` are green; the app runs with edit and delete working offline; a restart preserves pending writes; and signing out discards them. No network code exists yet — that is Plan 2.
