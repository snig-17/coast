import { SEED_STATE, Transaction } from '@coast/core';
import { ANONYMOUS, shouldQueue, hasOwnData } from '../store/session';
import { coastStore } from '../store/store';

const txn: Transaction = {
  id: 't_new',
  amount: 500,
  categoryId: 'eating_out',
  date: '2026-08-09',
  source: 'manual',
};

beforeEach(() => coastStore.getState().hydrate(JSON.parse(JSON.stringify(SEED_STATE))));

describe('shouldQueue', () => {
  it('is false with no account, because there is nowhere to send writes', () => {
    expect(shouldQueue(ANONYMOUS)).toBe(false);
  });

  it('is true once an account exists', () => {
    expect(shouldQueue({ accountId: 'acct_1' })).toBe(true);
  });
});

describe('anonymous mode', () => {
  it('starts anonymous, so the app is usable before anyone signs in', () => {
    expect(coastStore.getState().session).toEqual(ANONYMOUS);
  });

  it('does not accumulate mutations while anonymous', () => {
    coastStore.getState().addTransaction(txn);
    expect(coastStore.getState().queue).toEqual([]);
  });

  it('still applies the edit locally while anonymous', () => {
    coastStore.getState().addTransaction(txn);
    expect(coastStore.getState().data.transactions).toHaveLength(1);
    coastStore.getState().editTransaction({ ...txn, categoryId: 'groceries' });
    expect(coastStore.getState().data.transactions[0].categoryId).toBe('groceries');
  });

  it('accumulates mutations once signed in', () => {
    coastStore.getState().signedIn('acct_1');
    coastStore.getState().addTransaction(txn);
    expect(coastStore.getState().queue).toHaveLength(1);
  });

  it('signedOut clears the queue, because it belonged to that account', () => {
    coastStore.getState().signedIn('acct_1');
    coastStore.getState().addTransaction(txn);
    coastStore.getState().signedOut();
    expect(coastStore.getState().queue).toEqual([]);
    expect(coastStore.getState().session).toEqual(ANONYMOUS);
  });

  it('leaves the local data alone when signing out', () => {
    coastStore.getState().signedIn('acct_1');
    coastStore.getState().addTransaction(txn);
    coastStore.getState().signedOut();
    expect(coastStore.getState().data.transactions).toHaveLength(1);
  });
});

describe('hasOwnData', () => {
  it('is false for the seed state a fresh install holds', () => {
    expect(hasOwnData(SEED_STATE)).toBe(false);
  });

  it('is false although the seed carries demo payments, leaks and a statement', () => {
    // This is why "the cache is not empty" is the wrong test: loadState returns
    // SEED_STATE when storage is empty, and the seed is not empty. Checking any
    // of these counts would push demo data up as a new account's real history.
    expect(SEED_STATE.payments.length).toBeGreaterThan(0);
    expect(SEED_STATE.leaks.length).toBeGreaterThan(0);
    expect(SEED_STATE.statements.length).toBeGreaterThan(0);
    expect(hasOwnData(SEED_STATE)).toBe(false);
  });

  it('is true once the user has completed onboarding', () => {
    expect(hasOwnData({ ...SEED_STATE, onboardingComplete: true })).toBe(true);
  });

  it('is false for a state with transactions but no completed onboarding', () => {
    expect(hasOwnData({ ...SEED_STATE, transactions: [txn] })).toBe(false);
  });
});

describe('a queue restored from disk', () => {
  const seed = () => JSON.parse(JSON.stringify(SEED_STATE));
  const pending = [{ seq: 1, entity: 'transaction' as const, op: 'upsert' as const, id: 't1' }];

  it('drops writes belonging to another account when a different one signs in', () => {
    coastStore.getState().hydrate(seed(), { accountId: 'acct_a', mutations: pending });
    expect(coastStore.getState().queue).toHaveLength(1);
    coastStore.getState().signedIn('acct_b');
    expect(coastStore.getState().queue).toEqual([]);
  });

  it('keeps writes when the account they belong to signs back in', () => {
    coastStore.getState().hydrate(seed(), { accountId: 'acct_a', mutations: pending });
    coastStore.getState().signedIn('acct_a');
    expect(coastStore.getState().queue).toEqual(pending);
  });

  it('tracks the owner so it can be persisted with the writes', () => {
    coastStore.getState().signedIn('acct_a');
    coastStore.getState().addTransaction(txn);
    expect(coastStore.getState().queueOwner).toBe('acct_a');
  });

  it('leaves no owner behind after signing out', () => {
    coastStore.getState().signedIn('acct_a');
    coastStore.getState().addTransaction(txn);
    coastStore.getState().signedOut();
    expect(coastStore.getState().queueOwner).toBeNull();
  });
});

describe('reset', () => {
  it('signs the user out, so the wipe is not undone by the next reconcile', () => {
    coastStore.getState().signedIn('acct_a');
    coastStore.getState().addTransaction(txn);
    coastStore.getState().reset();
    // Settings tells the user this "can't be undone". With a session still
    // attached, the next sync would pull their history straight back.
    expect(coastStore.getState().session).toEqual(ANONYMOUS);
    expect(coastStore.getState().queue).toEqual([]);
    expect(coastStore.getState().queueOwner).toBeNull();
  });
});
