# Budgeting App Spec — feature list in build order

**Date:** 2026-12-03
**Status:** Spec of record. Supplied by the user; reproduced here verbatim in
substance, with the pasted tables restored to markdown. The reconciliation at
the end (§R) is the only addition and is marked as mine.
**Supersedes, where they conflict:** [2026-12-02-coast-accounts-design.md](2026-12-02-coast-accounts-design.md)
— see §R.2.

A build-ready specification drawn from a teardown of Emma and Snoop, with
**Spendline: Save & Budget by Denis Mozhayko** as the main design reference. It
is written for a solo builder working with open-banking APIs in the United
Kingdom. It prioritises one outcome above all others: a new user should see
something useful within minutes of connecting an account, and should be able to
trust the numbers enough to act on them.

**Product thesis.** Emma answers "where did the money go, and am I inside my
budget?" Snoop answers "where am I overpaying?" Spendline answers "after bills
and savings, what can I spend today?" Lead with that forward-looking daily
number, build Emma and Snoop's proven basics underneath it, then own the goal
question neither answers well — "am I on track?" — especially for people with
irregular income who are trying to build wealth, not just track spending.

## Design reference: Spendline — Save & Budget

A United Kingdom indie app by sole developer Denis Mozhayko, based in London.
Not the similarly named manual tracker by Limon Labs, which is not a reference
here.

Spendline starts from one question — "After bills and savings, what can I spend
today?" — and the whole interface serves that answer. It is currently
manual-entry and on-device only, with no servers; subscriptions are handled
through RevenueCat. That constraint is also its limit: adopt the patterns below,
but power them with open-banking data so the user does not have to type every
amount. Its traction shows the idea lands: #97 in the UK App Store's
top-grossing Finance chart on 17 November, with reviewers crediting early saving
wins such as a first £300 into an emergency fund.

### Spend Room — one number, not a dashboard

The home screen leads with a single daily safe-to-spend figure: "Today's Spend
Room £11.77", "£306.05 left until payday" with 26 days remaining, and whether
the user is "on pace". Adopt as the home-screen hero (Feature 3): one number the
user can act on without interpreting a chart. It only works if the payday plan,
bills and categorisation underneath it are trusted, so it comes after those
foundations, not as a guess on day one.

### Payday plan, split four ways

On payday Spendline divides income into Bills & Fixed, Savings, Debt and
Discretionary. Its worked example splits £3,250 as bills £1,835, savings £325,
debt £115, discretionary £975, with discretionary broken down into Essentials,
Lifestyle and Joy. Adopt the four-way split and the named "Joy" bucket —
budgeting that admits fun exists is more honest and more sustainable. Here the
split is suggested from detected income, bills, debt payments and savings
transfers, then confirmed by the user, rather than typed from scratch.

### A card for every budget

Each category gets its own card showing what is left against its budget —
Groceries £183 left of £300, Takeaways £52 of £90, Transport £96 of £150 —
grouped under headings such as Necessities and Lifestyle. Adopt the card layout
and grouping for Feature 3. Clean, scannable, needs no chart.

### Forecast, receipts and what-if saving

- **12-month forecast.** "See what the next 12 months could look like at your
  current saving pace" — an example projects £11,048 over a year. Core of the
  Phase 2 goals and wealth view: a forecast from actual pace, labelled a
  projection, not a promise.
- **Shareable receipts.** On a goal hit, a receipt — "Emergency fund, £5,000,
  Goal hit" — plus a weekly receipt showing spending versus last week, the
  biggest purchase and the week-on-week change. Saving that can be shown becomes
  easier to repeat.
- **Ways to Save slider.** Pick a category, try a monthly cut, see the yearly
  effect — cutting takeaways by 30% keeps £36 a month, £432 a year. Always
  calculated from the user's own category total.

### Leaks, impulse parking, streaks and the debt-free timeline

- **Your leaks.** Annualised cost of wasteful habits — £3,272 a year in its
  example. A yearly figure hits harder than a monthly one. Every total drillable
  to its items.
- **Impulse parking.** A tempting purchase can be put on hold and revisited.
  Lightweight in-app list in Phase 2; needs no bank data.
- **Streaks and debt-free timeline.** A streak of staying under budget, and a
  debt-free date from debt amount, interest rate and minimum payment — clearly
  labelled an estimate that assumes payments stay the same.

### What Spendline asks on onboarding — and how open banking changes it

Spendline asks for monthly income, fixed bills, savings, debt (amount, interest
rate, minimum payment), spending frequency across takeaways, subscriptions,
going out, shopping, transport, coffee and lunch and impulse purchases, plus a
savings target and a "dream monthly income". Keep the breadth — debt and a
savings target belong in setup — but not the manual burden. Income, bills,
subscriptions and spending frequency are detected from open-banking history and
presented for confirmation; only debt interest details, the savings target and
the dream income are asked, because the feed cannot supply them reliably.

### The competitive warning

Spendline's published roadmap has Open Banking landing between November 2026 and
January 2027 — UK bank accounts with read-only access — followed by bill
savings, in-app chat, automatic savings and eventually investing tools. The
manual app this spec learns from is becoming an open-banking app in the same
space. Treat that window as the deadline pressure it is: ship the trusted core
and Spend Room before a well-liked incumbent adds the very automation this app
is built around.

## What to borrow — and what to leave behind

| Source | Borrow | Do not copy |
| --- | --- | --- |
| **Emma** | Per-category budgets with live alerts; payday-aligned budget periods; subscription tracker; automatic categorisation | Tier maze (free capped at two accounts; Plus, Pro and Ultimate splitting basic features); locking custom categories, net worth and insights behind paid tiers |
| **Snoop** | Three-minute setup; plain-English daily nudges ("Snoops"); bill and renewal tracking with price-rise alerts; genuinely usable free tier | Light budgeting with no envelope or zero-based option; saving suggestions limited to partner deals; a paid tier that mainly adds custom categories and alerts |
| **Spendline** (main design reference) | Spend Room daily safe-to-spend number; four-way payday plan with a Joy bucket; a card for every budget; 12-month forecast; shareable goal and weekly receipts; Ways to Save slider; Your leaks annual total; impulse parking; streaks and debt-free timeline | Manual entry for every transaction and on-device-only data — adopt the feel, not the data entry; replace typing with detected open-banking data confirmed by the user |

**Design rule that follows:** do not paywall the thing that makes the app
useful. Account linking, core budgets and subscription detection belong in the
free experience. Monetisation, when it comes, charges for depth — not access.

## Build order at a glance

Build in this order. Each phase depends on the one before it, and no phase
starts until the previous one passes its acceptance test below.

| Order | Feature | Why this position |
| --- | --- | --- |
| 0 | Open-banking connection and transaction sync | Nothing else works without clean, consented data. |
| 1 | Three-minute onboarding to first insight | If there is no value in session one, there is no session two. |
| 2 | Subscription and recurring-payment detection | The day-one hero: instant, visible value from history alone. |
| 3 | Per-category budgets, payday-aligned, with Spend Room | The core control users return for; needs trusted categories first. |
| 4 | Daily nudges in plain English | Turns a dashboard into one clear action; needs budgets and bills data. |
| 5 | Bill, renewal and price-rise tracking | Saves money without budgeting effort; builds on recurring detection. |
| 6 — Phase 2 | Goals, forecast and wealth view (including ISA progress) | The differentiator; only credible once core budgeting is trusted. |

## Data you get from open banking — the shared foundation

Every feature is built from the same small set of data, obtained through a
regulated Account Information Service Provider (AISP) under the user's explicit
consent. The app never asks for or stores the user's bank password. The user
authenticates directly with their bank and grants read-only access, revocable at
any time.

| Data object | Key fields | Used by |
| --- | --- | --- |
| Accounts | Account ID, type (current / savings / card), currency, provider name | Onboarding, balances, net position |
| Balances | Current and available balance, timestamp | Onboarding insight, budgets, goals view |
| Transactions | Date, amount and direction, description / merchant, status (booked / pending), transaction ID | Categorisation, subscriptions, budgets, nudges |
| Recurring payments | Standing orders and direct debits where the provider exposes them; otherwise inferred | Subscriptions, bill tracking, nudges |
| Consent record | Provider connection ID, consent expiry, reconnection status | Sync health, re-authentication prompts |

- **History depth.** Request the maximum history the provider and bank return at
  first connection. Subscription detection and a meaningful first insight both
  depend on it. Design for at least 90 days; handle shorter histories gracefully.
- **Refresh.** Sync on app open and on a scheduled background refresh where the
  provider allows it. Always show a "last updated" timestamp so stale data is
  never presented as live.
- **Pending.** Show pending transactions separately or flag them as pending. Do
  not let a pending transaction flip a budget alert twice when it settles.
- **Deduplication.** Key every transaction on the provider's transaction ID and
  never double-count on re-sync or reconnection.

## Feature 0: Connection and sync you can trust

> Users forgive a missing feature; they do not forgive wrong numbers.

**What it does**
- Connect through the provider's hosted consent flow, then confirm with account
  name, last four digits where available, and current balance.
- Sync accounts, balances and transactions, and store a local copy keyed by
  provider IDs so the app stays fast and works between refreshes.
- Surface connection health in plain language: connected, needs reconnection, or
  sync failed — with a one-tap fix.

**Open-banking data it needs:** accounts and balances for the confirmation
screen; transactions with stable IDs for the initial backfill; consent expiry to
drive reconnection prompts before access lapses.

**Rules and edge cases**
- Consent is time-limited under UK open banking and users must periodically
  re-authenticate. Prompt early, explain why in one sentence, and never present
  an expired connection as a zero balance.
- If a bank returns partial history, record how far back the data goes and limit
  insights to that window rather than implying a full period.

**Done when:** a test user can connect, see the correct balance, and see
transactions matching their banking app; reconnecting creates no duplicate
accounts or transactions.

## Feature 1: Three-minute onboarding to first insight

> Time to first insight is the product. Snoop's three-minute setup is the
> benchmark to beat.

**What it does**
- Three steps only before value: connect account, confirm payday (or choose
  calendar month), see first insight. Account details not needed for the insight
  come after it.
- The first insight is computed from history immediately: total subscriptions
  found, spending in the top category this period, or an upcoming regular
  payment.
- After the first insight, invite what the feed cannot supply — debt interest
  rate and minimum payment, a savings target and optionally a dream monthly
  income. Income, bills and spending frequency are detected, not typed.
- Offer a sample or skip path for users not ready to connect a bank, clearly
  labelled a preview — never mixed with real data.

**Open-banking data it needs:** accounts and balances; at least 90 days of
transactions where available; inferred recurring payments.

**Rules and edge cases**
- Time the flow with a stopwatch, not by feel. Any step needing information the
  user may not have to hand is skippable with a sensible default.
- Do not ask the user to set budgets during onboarding. Budgets are Feature 3.

**Done when:** a new user reaches a personalised insight in under three minutes
from starting the connection flow, with no required step before the insight
other than bank consent and payday confirmation.

## Feature 2: Subscription and recurring-payment detection — the day-one hero

> A user sees value in the first five minutes, before any budget has had time to
> work.

**What it does**
- Scan history for recurring charges: same or similar merchant, similar amount,
  regular interval (weekly, monthly, quarterly, annual).
- One list: name, amount, frequency, last paid, next expected, estimated annual
  cost. Sort by annual cost so forgotten subscriptions surface first.
- Let the user mark each item keep, cancel externally, or not a subscription.
  The app does not cancel subscriptions on the user's behalf in the MVP.
- Flag likely free-trial conversions where a new recurring charge follows a zero
  or very small first payment from the same merchant.

**Open-banking data it needs:** transactions over the longest available history —
annual subscriptions are invisible in a 30-day window; merchant / description
strings and amounts; standing orders and direct debits where exposed, to
cross-check.

**Rules and edge cases**
- Variable-amount regulars (energy bills) must not be forced into the
  subscription list; route them to bill tracking (Feature 5).
- Annual cost is an estimate from observed frequency. Label it as such; never
  present it as a guaranteed saving.

**Done when:** known subscriptions in a test account are detected with no
duplicates; each item shows last paid and estimated annual cost and can be
dismissed without reappearing.

## Feature 3: Per-category budgets, payday-aligned, with Spend Room

> Emma's strongest feature presented the Spendline way — one daily number on top,
> a card for every budget underneath — with categorisation good enough to trust.

**What it does**
- Spend Room as the home-screen hero: today's safe-to-spend amount, amount left
  until payday, days remaining, on-pace status. Spend Room is discretionary
  money left after bills, savings and debt in the payday plan, divided across
  the days left and adjusted for spending so far. **If the data is not yet
  trusted, show the budgets without a Spend Room figure rather than a misleading
  number.**
- On payday, present the four-way payday plan — Bills & Fixed, Savings, Debt,
  Discretionary (Essentials, Lifestyle, Joy) — suggested from detected income
  and commitments and confirmed by the user. Spend Room derives from the
  Discretionary part.
- A limit per spending category shown as a card — spent, remaining, pace (on
  track, close, over) — grouped under headings such as Necessities and
  Lifestyle.
- Budget periods payday-to-payday by default, calendar month as an option.
  Payday is detected from regular salary-like credits and confirmed, not
  assumed.
- Alert approaching a limit — 80% and 100% — in the app. Notifications off by
  default beyond the in-app alert until the user opts in.
- Suggest a starting limit from the user's own average spending in that category
  over the last three complete periods, editable before saving.

**Open-banking data it needs:** categorised transactions with dates and amounts;
incoming credits to detect payday and pay frequency; balances and expected
recurring bills, to derive the payday plan and sanity-check Spend Room against
money actually available.

**Rules and edge cases**
- Transfers between the user's own accounts are never counted as spending or
  income.
- Refunds net against the original category where they can be matched; unmatched
  refunds are shown, not hidden.
- Mid-period limit changes apply from the change date and the history view states
  that the limit changed.

**Done when:** a user can set a budget in under a minute using the suggested
limit; spent totals reconcile exactly to the categorised transactions in the
period; changing payday re-periods budgets without losing history; Spend Room
reconciles to the payday plan — discretionary remaining divided by days left —
falling when discretionary spending happens and rising again on payday.

## Feature 4: Daily nudges in plain English

> Do not show people a dashboard and hope. Tell them one thing worth doing.

**What it does**
- At most one primary nudge per day, in plain English, specific to the user's
  data: a budget approaching its limit, a bill about to rise, a subscription
  renewing, or a period ending under budget.
- Each nudge states the fact, why it matters, and one action. Dismissing a nudge
  stops that nudge repeating.
- Rank by money at stake and time sensitivity. Renewals and price rises outrank
  general encouragement.

**Open-banking data it needs:** budget pace from Feature 3; recurring payments
and expected next dates from Features 2 and 5; recent categorised transactions.

**Rules and edge cases**
- Never invent a saving figure. Every number in a nudge traces to a transaction,
  budget or recurring payment in the user's data.
- No partner-deal nudges in the MVP. If switching suggestions arrive later they
  must state their coverage honestly.

**Done when:** each nudge can be traced to the underlying data in one tap, and
dismissed nudges do not reappear in the same period.

## Feature 5: Bill, renewal and price-rise tracking

> The feature that saves people money without them budgeting at all.

**What it does**
- Track regular bills separately from subscriptions: utilities, council tax,
  insurance, broadband, mobile and similar.
- Show next expected date and amount; alert before a renewal date or when an
  observed payment rises materially above the previous amount for the same payee.
- Keep a simple history per bill so a rise is shown as "was £X, now £Y" rather
  than as a bare alert.

**Open-banking data it needs:** transactions for payees classified as bills over
at least six months where available, so rises are measured against a real
baseline; standing orders and direct debits where exposed, for expected dates.

**Rules and edge cases**
- A single higher payment is an observation, not proof of a permanent rise. Word
  alerts accordingly ("this payment was higher than last time").
- Seasonal bills vary legitimately; compare like-for-like periods where the data
  allows it.

**Done when:** a test account with a known price rise produces one clear alert
showing old and new amounts, and bills and subscriptions never appear in both
lists.

## Categorisation and income handling — where trust is won or lost

Emma's automatic categorisation is reported at roughly 85–90% accuracy, meaning
about one transaction in ten needs correcting. That gap is an opportunity, but
only if corrections are effortless and the system learns from them.

- **Categories.** Start with a small fixed set — groceries, transport, eating
  out, bills, subscriptions, shopping, health, entertainment, income, transfers,
  other — and let users create custom categories in the free tier.
- **Learning.** When the user recategorises, offer "always categorise [merchant]
  like this" and apply the rule to future transactions. Show rules in settings so
  they can be undone.
- **Own-account transfers.** Detect transfers between the user's own connected
  accounts by matching amount, timing and account ownership. Exclude from
  spending, income and budget totals, and show them in a separate transfers view
  so nothing appears to vanish.
- **Splits.** Allow a transaction to be split across two categories in the MVP
  only if it does not delay launch; otherwise record it as a known limitation,
  not a silent error.
- **Irregular income.** Do not assume monthly salary. Detect pay frequency from
  incoming credits, support multiple and irregular sources including freelance
  payments, and base suggested budgets on average income over recent periods with
  the range shown.
- **Auditability.** Every category total must be drillable to the transactions
  that compose it. A total the user cannot audit will not be trusted.

## Open-banking data each feature needs — summary

| Feature | Accounts / balances | Transactions | Recurring / direct debits |
| --- | --- | --- | --- |
| Connection | Required | Required (backfill) | Optional |
| Onboarding insight | Required | Required (90+ days) | Inferred |
| Subscriptions | — | Required (longest available) | Cross-check |
| Budgets & Spend Room | Required | Required (categorised) | Helpful (bills in payday plan) |
| Nudges | — | Required (recent) | Required (expected dates) |
| Bills & renewals | — | Required (6+ months) | Helpful |
| Goals & wealth | Required | Required (savings transfers) | — |

## Phase 2: Goals, forecast and wealth view — the differentiator

Neither Emma nor Snoop is built for someone trying to build wealth. Spendline
shows why the forward view matters, but cannot automate it from bank data. This
phase is deliberately second: a goals view on top of untrusted categories will
not be believed; on top of a budgeting core and Spend Room that reconcile, it
becomes the reason to stay.

- **Goals.** A named goal with target amount and date — for example an ISA
  allowance target — showing progress, amount remaining and whether the current
  pace reaches the target in time.
- **12-month forecast.** What the next 12 months look like at the current saving
  pace. Label it a projection from recent pace, show the monthly pace it assumes,
  update it when pace changes, never present it as a guarantee.
- **Receipts.** A shareable receipt on a goal hit, and a weekly receipt showing
  spending versus last week, the biggest purchase and the week-on-week change.
  Receipts show only what the user chooses to share.
- **Ways to Save.** Pick a category, try a monthly cut, see the yearly effect,
  calculated from their own spending.
- **Your leaks.** Annualised cost of subscriptions, rises and wasteful habits in
  one view, every figure drillable to its items. Yearly framing because it
  changes behaviour where monthly does not.
- **Impulse parking.** A hold list for tempting purchases, clearable at any time.
  No bank data needed.
- **Streaks and debt-free timeline.** A streak of periods ending under budget,
  and an estimated debt-free date from debt amount, interest rate and minimum
  payment where supplied, labelled an estimate that assumes payments stay the
  same.
- **Progress.** Recognise transfers to the user's own savings and investment
  accounts as progress, not spending.
- **Net position.** A combined view of connected account balances, clearly
  labelled that unconnected accounts and assets such as pensions are not
  included.
- **Irregular income.** Show income as an average with its range over recent
  periods, and let goal contributions be flexible amounts.

**Out of scope for Phase 2:** investment advice, tax calculations, pension
aggregation. The app shows progress toward a target the user sets; it does not
recommend products or amounts.

## Open-banking plumbing and provider plan

Emma and Snoop read data through open banking; Spendline currently does not. None
of the three requires the app to store the user's bank password when open banking
is used. The practical route is to consume data through a regulated provider
rather than seeking authorisation directly at this stage.

- **Providers.** Signups were made on 28 November 2026 for TrueLayer, Salt Edge,
  GoCardless and BankSync. TrueLayer support advised that new users cannot
  currently create Console accounts independently — Console access limited to
  existing users since 27 November 2026 until further notice.
- **Start here.** Build the MVP against the **Salt Edge sandbox**, the available
  route while TrueLayer remains closed to new users. Complete sandbox
  registration and test the full consent, backfill and refresh cycle there before
  designing screens around assumed data.
- **Abstraction.** Put every provider call behind a thin internal interface —
  connect, list accounts, list transactions, refresh — so changing or adding a
  provider later does not rewrite feature code. Providers differ in history
  depth, recurring-payment data and field naming; normalise into the app's own
  data model on import.
- **Security.** Store only what the features need: provider connection IDs,
  normalised transactions, categories, budgets, goals. Encrypt stored financial
  data, never log full transaction descriptions, and make account deletion delete
  the stored financial data as well.
- **Resilience.** Plan for consent expiry and bank-side outages from the start: a
  calm "reconnect" state and a "last updated" timestamp are features, not error
  pages.

## Free tier and monetisation guardrails

- **Free must include:** connecting the accounts a typical user actually has
  (current account, savings and a card at minimum), per-category budgets,
  subscription detection and bill alerts. A two-account cap makes the free app
  feel like a demo.
- **Charge later, if at all, for depth:** longer history and reporting, advanced
  goal planning, multiple budget profiles. Do not charge for custom categories or
  basic alerts.
- **State pricing plainly on one screen.** No feature should be discoverable only
  by hitting a paywall.

## Risks, edge cases and open decisions

| Risk / decision | Mitigation / question to settle |
| --- | --- |
| Categorisation errors erode trust | One-tap correction, merchant rules, drill-down to transactions on every total |
| Short transaction history from some banks | Limit insights to the available window and say so; re-run detection as history grows |
| Consent expiry mid-period | Early reconnection prompts; budgets keep history already synced |
| Provider differences or a provider closing access | Provider abstraction layer; Salt Edge first, others as fallbacks |
| Scope creep toward advice or switching | MVP excludes advice, cancellation and partner deals |
| Spendline adds Open Banking (Nov 2026–Jan 2027) | Ship the trusted core and Spend Room first; differentiate on automatic detection, irregular-income handling and ISA / goal progress |
| Spend Room shown before its inputs are trusted | Hide the figure until payday, bills and categories reconcile; show budgets alone rather than a misleading daily number |
| Open decision: native app or web first? | Settle before Feature 1; onboarding timing tests must use the real platform |
| Open decision: which banks to test first? | Test with the accounts you hold, then one high-street bank and one app-based bank before launch |

## MVP acceptance checklist

1. A new user connects an account and reaches a personalised first insight in
   under three minutes.
2. Subscriptions are detected from history, listed with estimated annual cost,
   and can be dismissed permanently.
3. Transactions are categorised, own-account transfers are excluded from spending
   and income, and every total drills down to its transactions.
4. The user can set payday-aligned, per-category budgets with suggested limits
   from their own spending, presented as a card for every budget, with in-app
   alerts at 80% and 100%.
5. Spend Room is visible on the home screen — today's safe-to-spend amount,
   amount left until payday, days remaining, on-pace status — and reconciles to
   the four-way payday plan.
6. One plain-English nudge per day at most, every number traceable to the user's
   data.
7. Bills are tracked separately from subscriptions, with old-versus-new amounts
   shown when a payment rises.
8. Connection health, consent expiry and last-updated time are visible and
   understandable without support.
9. The free experience works with a current account, a savings account and a card
   connected.

Next after the checklist passes: goals, the 12-month forecast, receipts, Ways to
Save, Your leaks, impulse parking and ISA progress (Phase 2), then — only if
users ask for it — switching suggestions with honestly stated market coverage.

---

# §R Reconciliation with the existing codebase

*This section is mine, not the user's. It records what the spec changes about
work already done, so nobody has to rediscover it.*

## R.1 Coast is built in the reverse of this order

| Spec feature | State in this repo |
| --- | --- |
| 0 — Connection and sync | **Missing.** A spike proved mapping and dedupe (`packages/core/src/bankSync.ts`), and the accounts design doc plans the backend, but no provider is connected. |
| 1 — Onboarding to first insight | **Missing as specified.** `app/onboarding.tsx` exists but asks the user to type income and plan, which is the manual burden this spec rejects. |
| 2 — Subscription detection | **Missing.** `subscriptions` in the repo is a *category*, not detection. |
| 3 — Budgets + Spend Room | **Largely built.** `packages/engine/src/spendRoom.ts`, the four-way plan with Joy in `BudgetPlan`, payday-aligned periods in `payCycle.ts`. Missing: per-category limits with cards, 80%/100% alerts, suggested limits from history. |
| 4 — Nudges | **Missing.** |
| 5 — Bills, renewals, price rises | **Missing.** |
| 6 — Phase 2 | **Partly built.** `leaks.ts` and `weeklyStatement.ts` already implement Your leaks and the weekly receipt. |

**The consequence, and it is not small.** This spec's own risk table says Spend
Room must be hidden until payday, bills and categories reconcile. Coast shows
Spend Room today, computed from manual entry and CSV imports. By this spec that
figure is not yet earned. Either Features 0–2 land under it, or the hero is
hidden — the spec does not permit the third option of leaving it as it is.

## R.2 Where this spec overrides the accounts design doc

- **Provider: BankSync.** Settled 2026-12-03, after two reversals, and this is
  the live decision.
  1. The accounts design doc §17.1 chose BankSync, because it was the only
     connection proved working for this user.
  2. This spec prescribed the Salt Edge sandbox, because TrueLayer had closed
     Console access to new users. That reason was about TrueLayer, not BankSync,
     which I noted at the time.
  3. The user then tried Salt Edge and could not get it working, and chose
     BankSync. So the spec's prescription is overridden by what actually runs.

  Salt Edge remains the documented fallback, and Task 1 of the Feature 0 plan —
  the `Provider` interface — is what makes swapping back a new adapter rather
  than a rewrite. That abstraction earned its keep on its first day.

  **What BankSync costs us, and it is not nothing.** Its API-key mode exposes no
  consent object, so Coast cannot read a consent expiry. The 90-day reconsent
  that the accounts design doc called the product's central honesty problem is
  therefore invisible to the app: we can see that a fetch failed, but not that
  permission is about to lapse. `connectionHealth` degrades to connected versus
  failed until the OAuth path lands, and the Home staleness line becomes the
  only warning a user gets.
- **Pending transactions.** `mapFeed` currently *drops* pending rows and counts
  them as a skip reason. The spec requires them shown or flagged, and requires
  that a pending transaction not flip a budget alert twice when it settles. The
  spec wins; see R.3.
- **Categories.** The spec fixes eleven categories including `transfers`; the
  repo has sixteen and no transfers concept. Reconcile at Feature 3.
- **Drill-down.** "Every total drills down to its transactions" is an MVP
  acceptance criterion. Activity's group rows render a bar and a percentage and
  navigate nowhere.
- **Free tier.** New constraint, absent from the accounts design doc: account
  linking, core budgets and subscription detection must be free.

## R.3 Settled here

`mapFeed` now marks pending rows rather than discarding them, because a feature
cannot flag what it never received. See `FeedTransaction.pending` and the
`ParsedTransaction` consumers in `importFeed.ts`.

## R.4 Blocked on the user

- Salt Edge sandbox registration, which Feature 0 is built against.
- The Supabase project (region, plan, keys) that the accounts design doc needs.
- Debt interest rate and minimum payment, savings target and dream monthly
  income — the spec's own list of what the feed cannot supply.

## §R.5 The BankSync contract, from working code

Taken from `snig-17/wealth-overview`'s `src/lib/sync.server.ts` and
`src/lib/banksync-parse.ts`, which is a working integration for this user, not a
reading of documentation. Recorded here because that repo is disposable and this
is the only durable copy.

- **Base:** `https://api.banksync.io/v1`. Token endpoint `https://auth.banksync.io/token`.
  Hosted install `https://app.banksync.io/connect/{slug}`.
- **Auth, two modes.** `X-API-Key: <key>` for a pasted key, or
  `Authorization: Bearer <token>` for the OAuth app install. The OAuth path is
  PKCE (`code_challenge_method: S256`), scope `banks:read`, and its token
  refreshes with `grant_type=refresh_token` against the token endpoint.
- **Endpoints.** `GET /banks`; `GET /banks/{bankId}/accounts`;
  `GET /banks/{bankId}/accounts/{accountId}/balances` (only needed when the
  account row has no `balance`); `GET /banks/{bankId}/accounts/{accountId}/transactions?from=YYYY-MM-DD&cursor=`.
- **Pagination.** `meta.cursor` plus `meta.hasMore === true`.
- **Envelopes are inconsistent.** A list may arrive bare, or under `data`,
  `items`, `results`, `banks`, `accounts`, `transactions` or `balances`. The
  working code reads all of them defensively and so must ours.
- **Transaction fields:** `id`, `date`, `amount`, `description` or `merchant`,
  `pending` (boolean), `category`.
- **Sign convention: `amount` is from the account's view, so negative is money
  out.** This is the question Salt Edge's documentation would not answer and the
  reason its plan needed an empirical probe. BankSync answers it in code that
  already runs.
- **Account fields:** `id`, `accountType` or `type`, `balance` or
  `availableBalance`, `currency`, `accountName` or `name`, `accountNumber`.
- **Natures** map by regex: `/credit/i` → credit, `/saving|isa/i` → savings,
  `/invest|brokerage|pension/i` → investment, else current.
- **Account naming:** some banks send only a number as the name, so a name that
  is entirely digits, spaces, asterisks or dashes is replaced with the
  institution plus the last four digits of `accountNumber`.
- **No consent object.** There is nothing to read for consent expiry in API-key
  mode. See §R.2.
- **Nothing to refresh.** The working integration fetches live on every sync;
  there is no refresh endpoint and no cooldown to respect.
- The working code *drops* pending transactions. Coast flags them instead, per
  this spec's "Pending" rule — so that behaviour is deliberately not copied.
