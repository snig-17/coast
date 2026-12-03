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
