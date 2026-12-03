import { createStore } from 'zustand/vanilla';
import { useStore } from 'zustand';
import {
  CoastState,
  SEED_STATE,
  Transaction,
  Income,
  BudgetPlan,
  Payment,
  Fund,
} from '@coast/core';
import { closeLeak } from '@coast/engine';
import { Mutation, enqueue } from './mutations';
import { Session, ANONYMOUS, shouldQueue } from './session';
import { StoredQueue } from './persistence';

/**
 * The read shape stays `data: CoastState`, so every screen and the whole
 * engine are untouched. What is new is that each mutating action also records
 * one write in `queue` — the backend needs to know which rows changed, and a
 * whole-blob diff would re-infer intent the caller already had.
 *
 * `data` and `queue` always move together in a single `set`, so a subscriber
 * never persists one without the other.
 */
export interface CoastStore {
  data: CoastState;
  queue: Mutation[];
  /**
   * Which account the queued writes belong to. Persisted with them, because a
   * queue outlives a launch and must not drain into the next account to sign
   * in on this device.
   */
  queueOwner: string | null;
  session: Session;

  signedIn(accountId: string): void;
  signedOut(): void;

  /** Replace state, and restore pending writes when resuming after a restart. */
  hydrate(next: CoastState, stored?: StoredQueue): void;
  reset(): void;

  addTransaction(t: Transaction): void;
  addTransactions(ts: Transaction[]): void;
  editTransaction(t: Transaction): void;
  deleteTransaction(id: string): void;

  addPayment(p: Payment): void;
  editPayment(p: Payment): void;
  deletePayment(id: string): void;

  addFund(f: Fund): void;
  editFund(f: Fund): void;
  deleteFund(id: string): void;

  setProfileName(name: string): void;
  setPlan(plan: BudgetPlan): void;
  completeOnboarding(income: Income, plan: BudgetPlan): void;

  stampStatement(id: string): void;
  closeLeakById(id: string): void;
}

const freshSeed = (): CoastState => JSON.parse(JSON.stringify(SEED_STATE));

/** One profile row per account, so its writes all carry the same id. */
const PROFILE_ID = 'me';

type Write = Omit<Mutation, 'seq'>;
const upsert = (entity: Mutation['entity'], id: string, payload?: unknown): Write => ({
  entity,
  op: 'upsert',
  id,
  payload,
});
const remove = (entity: Mutation['entity'], id: string): Write => ({ entity, op: 'delete', id });

export const coastStore = createStore<CoastStore>()((set, get) => {
  /**
   * Apply new data and record its writes in one update.
   *
   * With no account the writes are dropped: the local change is the whole
   * story until there is somewhere to send it.
   */
  const commit = (data: CoastState, writes: Write[]): void => {
    const { session } = get();
    if (!shouldQueue(session)) {
      set({ data });
      return;
    }
    let queue = get().queue;
    for (const w of writes) queue = enqueue(queue, w);
    set({ data, queue, queueOwner: session.accountId });
  };

  // memberSince is deliberately absent: no action changes it, so the first
  // push-up to a new account carries it and nothing after that needs to.
  const profileWrite = (data: CoastState): Write =>
    upsert('profile', PROFILE_ID, {
      profileName: data.profileName,
      income: data.income,
      plan: data.plan,
      onboardingComplete: data.onboardingComplete,
    });

  return {
    data: freshSeed(),
    queue: [],
    queueOwner: null,
    session: ANONYMOUS,

    // A queue restored from disk belongs to whoever made it. Anyone else
    // signing in on this device starts clean, rather than inheriting and
    // draining another account's writes.
    signedIn: (accountId) => {
      const { queueOwner } = get();
      const inherited = queueOwner !== null && queueOwner !== accountId;
      set({
        session: { accountId },
        queue: inherited ? [] : get().queue,
        queueOwner: accountId,
      });
    },
    // The queue is that account's outbound work, so it goes with the account.
    // Local data stays: it is the user's, not the session's.
    signedOut: () => set({ session: ANONYMOUS, queue: [], queueOwner: null }),

    // Hydration is not a user edit, and a reset discards the data the queue
    // describes — neither leaves writes behind.
    hydrate: (next, stored) =>
      set({
        data: next,
        queue: stored?.mutations ?? [],
        queueOwner: stored?.accountId ?? null,
      }),

    // Settings tells the user a reset "can't be undone", so it ends the session
    // too. Left signed in, the next reconcile would pull their history back and
    // make that sentence a lie.
    reset: () =>
      set({ data: freshSeed(), queue: [], queueOwner: null, session: ANONYMOUS }),

    addTransaction: (t) => {
      const data = { ...get().data, transactions: [t, ...get().data.transactions] };
      commit(data, [upsert('transaction', t.id, t)]);
    },

    addTransactions: (ts) => {
      if (ts.length === 0) return;
      const data = { ...get().data, transactions: [...ts, ...get().data.transactions] };
      commit(data, ts.map((t) => upsert('transaction', t.id, t)));
    },

    editTransaction: (t) => {
      const { data } = get();
      if (!data.transactions.some((x) => x.id === t.id)) return;
      const edited: Transaction = { ...t, editedAt: new Date().toISOString() };
      const next = {
        ...data,
        transactions: data.transactions.map((x) => (x.id === t.id ? edited : x)),
      };
      commit(next, [upsert('transaction', t.id, edited)]);
    },

    deleteTransaction: (id) => {
      const { data } = get();
      if (!data.transactions.some((x) => x.id === id)) return;
      commit({ ...data, transactions: data.transactions.filter((x) => x.id !== id) }, [
        remove('transaction', id),
      ]);
    },

    addPayment: (p) => {
      const data = { ...get().data, payments: [p, ...get().data.payments] };
      commit(data, [upsert('payment', p.id, p)]);
    },

    editPayment: (p) => {
      const { data } = get();
      if (!data.payments.some((x) => x.id === p.id)) return;
      commit({ ...data, payments: data.payments.map((x) => (x.id === p.id ? p : x)) }, [
        upsert('payment', p.id, p),
      ]);
    },

    deletePayment: (id) => {
      const { data } = get();
      if (!data.payments.some((x) => x.id === id)) return;
      commit({ ...data, payments: data.payments.filter((x) => x.id !== id) }, [
        remove('payment', id),
      ]);
    },

    addFund: (f) => {
      const data = { ...get().data, funds: [f, ...get().data.funds] };
      commit(data, [upsert('fund', f.id, f)]);
    },

    editFund: (f) => {
      const { data } = get();
      if (!data.funds.some((x) => x.id === f.id)) return;
      commit({ ...data, funds: data.funds.map((x) => (x.id === f.id ? f : x)) }, [
        upsert('fund', f.id, f),
      ]);
    },

    deleteFund: (id) => {
      const { data } = get();
      if (!data.funds.some((x) => x.id === id)) return;
      commit({ ...data, funds: data.funds.filter((x) => x.id !== id) }, [remove('fund', id)]);
    },

    setProfileName: (name) => {
      const data = { ...get().data, profileName: name };
      commit(data, [profileWrite(data)]);
    },

    setPlan: (plan) => {
      const data = { ...get().data, plan };
      commit(data, [profileWrite(data)]);
    },

    completeOnboarding: (income, plan) => {
      const data = { ...get().data, income, plan, onboardingComplete: true };
      commit(data, [profileWrite(data)]);
    },

    stampStatement: (id) => {
      const { data } = get();
      const target = data.statements.find((s) => s.id === id);
      if (!target || target.status === 'stamped') return;
      const stamped = { ...target, status: 'stamped' as const };
      commit({ ...data, statements: data.statements.map((s) => (s.id === id ? stamped : s)) }, [
        upsert('statement', id, stamped),
      ]);
    },

    closeLeakById: (id) => {
      const { data } = get();
      if (!data.leaks.some((l) => l.id === id)) return;
      const leaks = closeLeak(data.leaks, id);
      commit({ ...data, leaks }, [upsert('leak', id, leaks.find((l) => l.id === id))]);
    },
  };
});

export function useCoastStore<T>(selector: (s: CoastStore) => T): T {
  return useStore(coastStore, selector);
}
