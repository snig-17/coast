# Coast — Accounts & Live Bank Feed Design

**Date:** 2026-12-02
**Status:** Awaiting approval (builder check folded in; user's answers of 2026-12-02 folded in)
**Repo:** `snig-17/coast`
**Supersedes:** the "no user accounts, cloud sync, or backend" non-goal in
[2026-08-09-coast-design.md](2026-08-09-coast-design.md) §3. Everything else in that
spec — brand, engine, screens, the five surfaces, the Weekly Statement — still stands.

## 1. Summary

Coast becomes an **account-based mobile-first product**. The Expo app is the product; a
web dashboard may follow, but it is not this build. A user signs in, links a bank once,
and Coast answers the same single question it always has — *how much can I safely spend
today* — from real transactions instead of CSV exports and manual entry.

The finance engine does not change. `@coast/engine` and the `CoastState` shape stay
exactly as they are: pure functions over integer pence. What changes is where that state
comes from and where it persists.

## 2. Intent, and why now

The August spec ruled out a live bank feed for a specific and correct reason: open
banking needs a registered client, paid keys and a server, "none possible in a free
on-device app". Two things have changed.

1. A **working bank connection now exists** — proved in the `wealth-overview` Lovable
   project, where BankSync returns real accounts and transactions for this user.
2. A **spike in this repo** (`packages/core/src/bankSync.ts`, 18 tests) proved the
   mapping and dedupe side, and found that a live feed double-counts against
   CSV-imported history unless merchant matching is fuzzy. See §11.

So the blocker was never the code. It was that someone has to hold a client secret. That
is a single serverless function, not a reason to stay offline forever.

The cost is real and is being accepted deliberately: **Coast stops being on-device
only.** README line 7 ("no accounts, no server, your data stays on your phone") becomes
false and must be rewritten, not quietly dropped. See §12.

## 3. Goals / Non-goals / Anti-goals

**Goals**
- Sign in on the phone with Apple, Google or email; one account, multiple devices.
- Link UK banks once (Amex, Chase, Revolut, Starling) and have transactions arrive
  without the user doing anything. Confident rows commit on their own; only rows the
  dedupe flags as possible duplicates, or that `mapFeed` skips, reach a review screen.
- Home still renders today's spend room **instantly on launch**, offline included.
- Every existing screen keeps working against the same `CoastState`.
- Store-ready: in-app account deletion, privacy policy, Sign in with Apple.
- The user can see, and is told, when the feed last succeeded.

**Non-goals (this build)**
- The web dashboard. Deliberately later; the schema should not block it.
- Investments and net worth (`holdings`, `balance_snapshots`). The Lovable app has them;
  Coast's question is spending. Tables are reserved in §7 but no screens are built.
- Trading 212 / eToro.
- Real-time collaboration or sharing. Single user, multiple devices.
- A cron-driven background sync. Sync happens on app open and on pull-to-refresh.
- Migrating the existing `wealth-overview` data. Decided: fresh project, start clean.

**Anti-goals** — things that would make this a failure even if it shipped
- A spend-room figure that is **confidently wrong** because the feed went stale. A number
  the user can't trust is worse than no number; this is the whole product.
- A launch that blocks on the network. If Home waits on a round trip, we have replaced
  the one thing Coast was good at.
- Transactions silently double-counted between the feed and a CSV import.
- A sign-in wall in front of a user who just wants to try the app.

## 4. Constraints

- **A client secret cannot live on the device.** Token exchange and provider sync are
  server-side, always.
- **The user creates and owns the Supabase project, on the free tier for now** (user,
  2026-12-02). The service-role key and the provider secret stay with them; neither passes
  through me or the repo. Consequence to plan around: the project **pauses after a week
  idle during development too**, so a gap in the work means waking it before the next
  session, and the Pro upgrade lands before this becomes anyone's real budget tool.
- **Region and data residency must be chosen at project creation** and cannot be changed
  afterwards. UK financial data; pick the London region.
- **90-day reconsent is mandatory** under the UK open-banking regime. The feed *will*
  stop roughly quarterly, by design, and the app must behave well when it does.
- **If Google sign-in is offered, App Store review requires Sign in with Apple.**
- **Redirect URIs must be registered with the provider and match exactly**, scheme and
  path included. UK Open Banking guidance prefers App Links / universal links over custom
  URI schemes, so `coast://` is the wrong shape.
- **No Apple Developer account, no Play account and no domain exist yet** (user, 2026-12-02).
  Universal links therefore cannot be built or tested in this build: an AASA file needs a
  Team ID and bundle id, Android App Links need the release signing SHA-256, and both need
  a stable https host. §10 uses an interim callback until they exist, and **store
  submission and Sign in with Apple are out of scope for this build** — not deferred
  quietly, just not possible yet.
- Expo managed workflow. `@supabase/supabase-js` works without a config plugin; session
  storage must be wired to AsyncStorage or SecureStore with `detectSessionInUrl: false`.

## 5. Approaches considered

### 5.1 How the app relates to a backend

| Approach | What it is | Why not |
| --- | --- | --- |
| Read-only mirror | Local store stays the truth; sign-in pulls transactions through the existing import-review screen; no writes | Rejected by the user in favour of a real account system. Freshness depends on another app being opened. |
| **Full account system** | Backend is the source of truth; the app signs in and syncs | **Chosen.** The user's call: "account based system", mobile as the main product. |
| Shared engine, two apps, no link | Keep the ported engine as the only shared thing | Rejected. Leaves the phone with no live data, which is the point of the exercise. |

### 5.2 Which provider

| Provider | Why not |
| --- | --- |
| **Supabase** | **Chosen.** Postgres + RLS fits a relational engine; Apple/Google auth included and Expo-compatible with no config plugin; Edge Functions hold the provider secret; PowerSync exists as a first-party offline path if the cache in §9 proves insufficient. |
| Convex | Best DX of the three and genuinely better reactivity, but its own docs state it "doesn't currently provide a full offline sync mechanism" — mutations queue, queries re-subscribe, no local persistence. For an app whose promise is an instantly trusted number that is the wrong trade. Would also need Clerk or Convex Auth as a second vendor. |
| Firebase | Deepest native track record, but the RN SDK needs a config plugin and a dev build (no Expo Go), and Firestore is a document store, so the schema work is a rewrite rather than a reuse. |
| Clerk + anything | Auth only; still needs a database. Revisit only if Supabase Auth proves limiting. |

An earlier version of this recommendation rested on the existing bank connection
anchoring us to Supabase. The user has since made the web app disposable, so that reason
is gone. The recommendation survives on offline support and bundled auth instead.

### 5.3 What happens to the existing database

Chosen: **fresh project, start clean.** A new Supabase project owned by this repo, with a
schema designed around the mobile app rather than inherited from the web app. No data
migration. The bank is re-linked once. Rejected: taking over the Lovable project (keeps
the working connection but inherits Lovable's ownership of migrations) and fresh +
migrate (pays the re-registration cost anyway, for history the user has not asked to
keep).

## 6. Architecture

```
apps/mobile (Expo)            packages/core, packages/engine
  |                              unchanged, pure, pence integers
  |  @supabase/supabase-js
  v
Supabase project "coast" (London region)
  Auth            Apple / Google / email
  Postgres + RLS  own-rows-only, schema in §7
  Edge Functions  bank-link-start, bank-link-callback, bank-sync, delete-account
                  (Deno; hold the provider client secret)
landing/                      static host for the universal-link
                              association files only
```

The TanStack web app is not part of this. `src/lib/sync.server.ts` is a reference for
porting, not a dependency.

## 7. Data model

Designed so that one query per table hydrates the existing `CoastState` with no reshaping
in the client. Money is `bigint` pence throughout. Every user table carries
`user_id uuid default auth.uid()` with an own-rows RLS policy.

| Table | Maps to `CoastState` | Notes |
| --- | --- | --- |
| `profile` | `profileName`, `memberSince`, `onboardingComplete`, `income`, `plan` | One row per user. `plan` as seven `*_pence` columns, not jsonb, so the engine's `BudgetPlan` maps field for field. `discretionary` is derived, not stored. |
| `transactions` | `transactions[]` | `amount_pence` positive = spent, matching `Transaction.amount`. `source` is `manual` / `import` / `feed` — `EntrySource` gains `'feed'`, the one type change in `@coast/core`. `external_id` unique per account for feed idempotence. `is_transfer` and `hidden` are **filtered during hydration**, so the engine still receives a plain list and §1's promise holds. `locked` (hand-split rows) is reserved and unused this build. |
| `payments` | `payments[]` | name, amount, cadence, billing day, category. |
| `funds` | `funds[]` | name, `goal_pence`, `saved_pence`. |
| `leaks` | `leaks[]` | merchant, `annual_pence`, closed. |
| `statements` | `statements[]` | issue number, week start, issued date, status. |
| `custom_categories` | merged into `categories[]` | User categories only. The seeded palette stays a client constant (§8). |
| `ignored_feed_rows` | — | Feed rows the user excluded in review, by account + external id, so sync stops re-offering them. |
| `accounts` | — | Linked bank accounts; needed to scope `transactions.external_id`. |
| `connections` | — | **Server-only.** No `authenticated` grant, no RLS policy for users. Holds tokens, `consent_expires_at`, `last_synced_at`, `last_error`. |
| `holdings`, `balance_snapshots` | — | Reserved for the wealth surface. Created, unused, no screens this build. |

Four of these — `payments`, `funds`, `leaks`, `statements` — have no equivalent in the
web app's schema. That gap is why "point the app at the existing database" was never
actually viable, and why a fresh schema is cheap rather than expensive.

## 8. Categories

Seeded categories stay a client-side constant in `@coast/core`. Only user-created
categories go in `custom_categories`, each with a pool so the engine can treat it as a
base category. **My call, not the user's:** storing the seed in Postgres would mean a
migration every time a colour or icon changes, for data that is identical for every user.

## 9. Offline, and the launch promise

This is the part most likely to go wrong, so it is specified rather than left open.

- The AsyncStorage copy the app already has becomes a **read cache**, not the truth.
- Launch renders from cache with **no in-app spinner, ever**. AsyncStorage has no
  synchronous read, so the native splash is held until `loadState` resolves — which
  `apps/mobile/app/_layout.tsx` already does today. Home never shows a loading state for
  the spend room. Swapping AsyncStorage for a synchronous store (MMKV, expo-sqlite) is
  **out of scope**: it adds a native module and a migration of the existing
  `coast/state/v1` blob for nothing the splash hold does not already give.
- A reconcile runs after first paint. If it changes anything, the figures update in place.
- Writes are **optimistic**: into the local store first, then queued to Supabase. A
  failed write retries; a write that cannot land surfaces in Profile, not as a modal.
- **This means refactoring the store, and it is the largest single piece of work here.**
  `CoastStore` holds one `data: CoastState` and every action replaces it wholesale, with
  `_layout.tsx` re-serialising the whole blob on each change. Per-row writes need
  per-entity actions — `addTransaction`, `editTransaction`, `deleteTransaction`, and the
  same for payments, funds, leaks, statements and profile — each emitting one mutation.
  Diffing successive blobs was considered and rejected: it re-infers intent the caller
  already had. Note there are no edit or delete actions at all today, so part of this is
  new surface rather than a refactor.
- `updated_at` is **server-written**. Device clocks skew, and last-write-wins against a
  skewed clock silently discards the newer edit. The client orders its own queue with a
  local monotonic sequence that never leaves the device.
- Conflict resolution is last-write-wins per row. Single user, multiple devices, low
  stakes — and stated here so a builder does not invent something cleverer.
- **The reconcile must not blind-overwrite a row carrying `editedAt`.** Two paths lead to
  local edits the queue does not know about: edits made while signed out (the queue is
  inert with no account, and §13's push-up only fires into an *empty* account), and the
  window before a first sign-in. Without this rule a user who signs out, edits for a week
  and signs back in loses the week. `editedAt` is the marker; Plan 2 owns the behaviour.
- **PowerSync is deliberately not in this build.** It is the known upgrade path if the
  cache proves insufficient; adding it now would mean a source-available licence and a
  second sync engine to reason about before we know we need it.

## 10. Bank linking and the staleness problem

**Provider: BankSync.** It is the only connection proved working for this user, and it
removes the plan's largest unknown — whether a sole developer gets live credentials at all,
which TrueLayer never answered. The spike's TrueLayer calls are discarded; its *mapping*
survives (§11), because the shape of a bank transaction is the same either way. My call,
recorded in §17.1 with what would change it.

1. The app calls `bank-link-start`, which builds the provider auth URL with a registered
   **universal link** redirect and a one-time state row.
2. The bank returns to an **interim hosted callback**: a single static page that shows the
   result and hands off to the app, because no domain or Apple/Play account exists yet
   (§4). Universal links are the intended end state and the schema and flow do not change
   when they arrive — only the registered redirect URI does. `landing/` is where the
   `.well-known` association files will go once there is a domain to serve them from.
3. `bank-link-callback` exchanges the code using the client secret and writes
   `connections`.
4. `bank-sync` pulls accounts and transactions and maps them with the existing
   `mapFeed`, returning rows rather than committing them (see §11).

**There are four connections, not one.** The user named Amex, Chase, Revolut and Starling,
so `connections` is a list: Profile gets a connections screen, consent state is
per-institution, `bank-sync` must tolerate one provider failing while the others succeed,
and the Home line summarises the worst freshness across all four rather than a single
timestamp. That is materially more UI than one link button.

The device needs `last_synced_at` and `consent_expires_at` but must never see tokens, so
those are read through a **token-free view** (`connection_status`) with its own RLS
policy. The base `connections` table keeps no `authenticated` grant.

**Staleness is a first-class feature, not an error path.** `connections.consent_expires_at`
and `last_synced_at` drive a line on Home whenever the last successful sync is over 48
hours old, and a clear prompt once consent is within a week of expiring. The anti-goal in
§3 is the reason: a spend room computed from a three-week-old feed is the failure mode
that loses the user's trust permanently, and it is invisible unless the app says so.

## 11. What the spike contributes

`packages/core/src/bankSync.ts` and `apps/mobile/src/store/importFeed.ts` are currently
uncommitted throwaway work. **This design proposes keeping them**, which is the explicit
new request that the spike's throwaway status requires:

- `mapFeed` — skip rules for non-GBP, pending, zero and inflow rows, each counted by
  reason. Revolut holds EUR and USD, so this is load-bearing, not defensive.
- `dedupeAgainst` / `looksLikeSameMerchant` — the finding that matters. The CSV dedupe at
  `apps/mobile/src/store/importCsv.ts:22` keys on an **exact** lowercased merchant, so
  the feed's enriched `Tesco` and an Amex CSV's `TESCO STORES 3297 LONDON` hash
  differently and every already-imported purchase would be counted twice.
- `buildFeedSession` — routes flagged feed rows through the **existing** import-review
  screen, so there is one review UI rather than two.
- **The two dedupes become one, and that is in scope.** The spike's README already
  recommends it: `dedupKey` in `importCsv.ts` and `dedupeAgainst` in `bankSync.ts` answer
  the same question at different strictness, and leaving both in place is exactly how the
  double-count comes back.

Dedupe runs **client-side, not in the Edge Function.** The likeness match needs the user's
existing transactions to compare against, and shipping that history to a server to avoid
shipping it to the device it already lives on is backwards. So `bank-sync` returns mapped
rows, the client dedupes, commits what is confident and reviews the rest. A row the user
excludes is recorded in `ignored_feed_rows` so the next sync does not offer it again.

The server half (`spike/bank-sync/server.mjs`) is thrown away; the Edge Functions in §10
replace it.

## 12. Privacy, and what must be said out loud

- README line 7 is rewritten, not deleted. The honest version: an account, data held in
  the London region, and what Coast does not do with it.
- A privacy policy is required for both stores before submission.
- In-app account deletion is an App Store requirement: `delete-account` removes every
  user-owned row then the auth user. Any table added later must be added to its list.
- `connections` never gets an `authenticated` grant. Bank tokens are service-role only,
  and no device ever reads them.
- Sign-in is **not** a wall in front of the app. Onboarding runs first, locally, and the
  account is offered at the point it buys something — linking a bank, or a second device.
- **Anonymous mode is full-featured and indefinite.** A user who never signs in gets the
  app exactly as it exists today, writing only to local storage; the mutation queue does
  not exist until there is an account to send it to. Every write path therefore has two
  modes, and the per-entity actions in §9 must work in both. That is the price of keeping
  sign-in optional, and it is accepted: a finance app that demands an account before it
  will show you a number has lost the argument before it starts.

## 13. Existing local users

There is one real local user, on a device whose AsyncStorage holds a populated
`CoastState`. On first sign-in, if the account is empty and the local state is the user's own, that
state is pushed up once and the user is told so. There is no merge logic and no second
chance; a merge UI for one user is not worth building.

**"The user's own" means `onboardingComplete === true`, not "the cache is non-empty".**
`loadState` returns `SEED_STATE` when nothing is stored, the store initialises from it, and
`deserialize` falls back to it on corrupt JSON — so someone who has never onboarded already
holds a populated `CoastState`: four demo payments, three leaks and a statement. (Its
`transactions` array is empty, so the demo data is the plan and the bills, not the
spending.) Testing for a non-empty cache would seed that into Postgres for every new
account.

Because §12 lets a user run indefinitely without an account, this push-up is the **normal
path for every new account**, not a one-off for one legacy device.

## 14. Risks

- **Supabase free-tier pause** kills the app silently after a week idle. Mitigation: Pro
  plan before this is anyone's real budget tool.
- **Provider access is proved for BankSync and only BankSync.** Choosing it retires the
  risk that sank the spike, but concentrates the build on one vendor; if BankSync drops a
  bank the user wants, there is no second feed. A regulated path (becoming an AISP) is the
  only way to remove the dependency, and it is a company and an FCA application, not a
  sprint — see §17.1.
- **No store submission is possible this build** (§4), so "store-ready" in §3 means the code
  is ready, not that it can be submitted.
- **Universal links are fiddly.** Association files must be served from a stable host with
  the right content type, and a mistake shows up as a blank page after bank approval
  rather than an error.
- **Reconsent every 90 days** is a recurring user-facing interruption, four times a year,
  forever. No mitigation exists; only honest design (§10).
- **Edge Functions are Deno**, so `sync.server.ts` is a port rather than a copy, and the
  Node-isms in it will not survive.
- **Two codebases drift.** If the web app is genuinely disposable it should be archived
  once this lands, or it becomes a second source of truth for the engine.

## 15. Left to the builder

- Exact table and column names, indexes, and the migration tool (`supabase migration` vs
  Drizzle). The shape in §7 is the contract; the spelling is not.
- Whether the reconcile in §9 is a full table pull or a `updated_at` delta. Start simple.
- Edge Function layout: four functions as listed, or one with routes.
- How the "feed last succeeded" line is worded and placed on Home, within the existing
  type scale.
- Test strategy for the Edge Functions. The engine's tests do not change and must stay
  green throughout.

## 16. Calls made after the builder check

A fresh engineer read this document cold and reported ten places a wrong guess would
matter. Three are the user's and are in §17. The rest were settled here, and are called
out so they can be checked rather than discovered:

- Feed rows **commit automatically** when confident; only flagged rows reach review (§3,
  §11). Goal 2 and §11 previously implied different products.
- Dedupe runs **client-side**, the two dedupes are **unified**, and excluded rows get an
  `ignored_feed_rows` record (§11, §7).
- **Anonymous mode is indefinite and full-featured**, so every write path has two modes
  (§12) and §13's push-up is the normal path for every account.
- §13's test is **`onboardingComplete`**, not a non-empty cache, which would have pushed
  demo seed data into Postgres for every new user (§13).
- `EntrySource` gains **`'feed'`** — the one type change in `@coast/core`. `is_transfer`
  and `hidden` are filtered at **hydration**, so the engine is untouched (§7).
- The store is refactored into **per-entity actions emitting mutations**; blob diffing
  rejected. `updated_at` is **server-written** (§9).
- "Synchronously" in §9 was wrong: AsyncStorage has no synchronous read. The splash hold
  already in `_layout.tsx` is the mechanism; MMKV and expo-sqlite are out of scope (§9).
- **Four connections, not one**, with per-institution consent and partial-failure handling,
  read through a token-free `connection_status` view (§10).

## 17. Open questions for the user

These gate the plan and cannot be answered from the repo.

**17.1 Provider — BankSync. Confirmed by the user on 2026-12-03 after trying
Salt Edge and being unable to get it working. The reasoning below stands; see
§R.2 of the 2026-12-03 budgeting spec for the full history of the reversals.**

The user asked what Snoop uses. Snoop is not a model available here: it holds its **own**
FCA registration as a Registered Account Information Service Provider (USnoop Limited,
FRN 911638, approved 2019) and connects to banks directly as a regulated third party. It
is a funded company founded by former Virgin Money executives. That is precisely the
"registered company" the August spec ruled out, and it argues for the aggregator route
rather than against it.

So: **BankSync**, because it is the one provider that has already said yes to this user.
What would change it: if Coast is meant to be a business rather than a personal product,
becoming an RAISP removes the vendor dependency entirely and is worth costing — but it is
a legal entity plus an FCA application, and it blocks nothing in §§6-13, all of which is
provider-agnostic.

**17.2 Accounts and domain — answered: none exist.** Folded into §4 and §10. Universal
links, Sign in with Apple and store submission are out of this build.

**17.3 Supabase — answered: user creates it, free tier.** Folded into §4.

**Still open, and only the user can close it:** nothing blocking. The items above were the
three the builder check raised; all three now have answers or a stated default.
