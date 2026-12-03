import { SEED_STATE, Transaction } from '@coast/core';
import { ANONYMOUS, shouldQueue } from '../store/session';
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
