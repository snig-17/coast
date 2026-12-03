import { SEED_STATE, Statement, Transaction } from '@coast/core';
import { annualLeakTotal } from '@coast/engine';
import { coastStore } from '../store/store';
import { collapse } from '../store/mutations';

// Every test starts as a fresh install: seed state, no account. Blocks that
// assert on the mutation queue opt into a session themselves.
beforeEach(() => {
  coastStore.getState().hydrate(JSON.parse(JSON.stringify(SEED_STATE)));
  coastStore.getState().signedOut();
});

const txn: Transaction = { id: 't_new', amount: 500, categoryId: 'eating_out', date: '2026-08-09', source: 'manual' };

describe('coastStore', () => {
  it('hydrates from a CoastState', () => {
    expect(coastStore.getState().data.income.monthly).toBe(206500);
  });
  it('prepends new transactions immutably', () => {
    const before = coastStore.getState().data.transactions.length;
    coastStore.getState().addTransaction(txn);
    const after = coastStore.getState().data.transactions;
    expect(after.length).toBe(before + 1);
    expect(after[0].id).toBe('t_new');
  });
  it('addTransactions prepends a block preserving order', () => {
    const before = coastStore.getState().data.transactions.length;
    const a: Transaction = { id: 'imp_a', amount: 100, categoryId: 'food', date: '2026-08-01', source: 'import' };
    const b: Transaction = { id: 'imp_b', amount: 200, categoryId: 'food', date: '2026-08-02', source: 'import' };
    coastStore.getState().addTransactions([a, b]);
    const after = coastStore.getState().data.transactions;
    expect(after.length).toBe(before + 2);
    expect(after.slice(0, 2).map((t) => t.id)).toEqual(['imp_a', 'imp_b']);
  });
  it('addTransactions with an empty array is a no-op', () => {
    const before = coastStore.getState().data.transactions.length;
    coastStore.getState().addTransactions([]);
    expect(coastStore.getState().data.transactions.length).toBe(before);
  });
  it('addPayment prepends a payment', () => {
    const before = coastStore.getState().data.payments.length;
    const p = { id: 'pay_new', name: 'Gym', amount: 3000, cadence: 'monthly' as const, billingDay: 3, categoryId: 'rent' };
    coastStore.getState().addPayment(p);
    const after = coastStore.getState().data.payments;
    expect(after.length).toBe(before + 1);
    expect(after[0].id).toBe('pay_new');
  });
  it('setProfileName updates the profile name', () => {
    coastStore.getState().setProfileName('Sam');
    expect(coastStore.getState().data.profileName).toBe('Sam');
  });
  it('stamps a statement', () => {
    coastStore.getState().stampStatement('stmt_w31');
    expect(coastStore.getState().data.statements.find((s: Statement) => s.id === 'stmt_w31')!.status).toBe('stamped');
  });
  it('closes a leak and lowers the open annual total', () => {
    coastStore.getState().closeLeakById('leak_fees');
    expect(annualLeakTotal(coastStore.getState().data.leaks)).toBe(286000 - 70000);
  });
  it('completeOnboarding sets income, plan, and the flag', () => {
    coastStore.getState().completeOnboarding(
      { monthly: 300000, paydayDom: 28 },
      { bills: 100000, savings: 50000, debt: 0, discretionary: 150000, essentials: 60000, lifestyle: 60000, joy: 30000 },
    );
    const d = coastStore.getState().data;
    expect(d.onboardingComplete).toBe(true);
    expect(d.income.paydayDom).toBe(28);
    expect(d.plan.discretionary).toBe(150000);
  });
});

const pay = { id: 'pmt_new', name: 'Gym', amount: 3000, cadence: 'monthly' as const, billingDay: 3, categoryId: 'rent' };

describe('per-row writes', () => {
  // The queue only accumulates against an account (see session.test.ts).
  beforeEach(() => coastStore.getState().signedIn('acct_test'));

  it('editTransaction replaces the row in place and enqueues one upsert', () => {
    coastStore.getState().addTransaction(txn);
    coastStore.getState().editTransaction({ ...txn, categoryId: 'groceries' });
    const s = coastStore.getState();
    expect(s.data.transactions.filter((t) => t.id === txn.id)).toHaveLength(1);
    expect(s.data.transactions.find((t) => t.id === txn.id)!.categoryId).toBe('groceries');
    expect(collapse(s.queue)).toEqual([
      expect.objectContaining({ entity: 'transaction', id: txn.id, op: 'upsert' }),
    ]);
  });

  it('editTransaction stamps editedAt so a later sync cannot silently revert it', () => {
    coastStore.getState().addTransaction(txn);
    coastStore.getState().editTransaction({ ...txn, categoryId: 'groceries' });
    expect(coastStore.getState().data.transactions.find((t) => t.id === txn.id)!.editedAt).toBeDefined();
  });

  it('editTransaction on an unknown id changes nothing and enqueues nothing', () => {
    coastStore.getState().editTransaction({ ...txn, id: 'nope' });
    expect(coastStore.getState().data.transactions).toHaveLength(0);
    expect(coastStore.getState().queue).toHaveLength(0);
  });

  it('deleteTransaction removes the row and enqueues a delete', () => {
    coastStore.getState().addTransaction(txn);
    coastStore.getState().deleteTransaction(txn.id);
    const s = coastStore.getState();
    expect(s.data.transactions).toHaveLength(0);
    expect(s.queue[s.queue.length - 1]).toMatchObject({ op: 'delete', id: txn.id, entity: 'transaction' });
  });

  it('deleting an unknown id changes nothing and enqueues nothing', () => {
    coastStore.getState().deleteTransaction('nope');
    expect(coastStore.getState().queue).toHaveLength(0);
  });

  it('addTransactions enqueues one mutation per row', () => {
    const a = { ...txn, id: 'imp_a' };
    const b = { ...txn, id: 'imp_b' };
    coastStore.getState().addTransactions([a, b]);
    expect(coastStore.getState().queue).toHaveLength(2);
  });

  it('seq stays monotonic across mixed entities', () => {
    coastStore.getState().addTransaction(txn);
    coastStore.getState().addPayment(pay);
    coastStore.getState().deleteTransaction(txn.id);
    expect(coastStore.getState().queue.map((m) => m.seq)).toEqual([1, 2, 3]);
  });

  it('editPayment and deletePayment reach the queue as payment writes', () => {
    coastStore.getState().addPayment(pay);
    coastStore.getState().editPayment({ ...pay, amount: 3500 });
    coastStore.getState().deletePayment(pay.id);
    expect(coastStore.getState().data.payments.find((p) => p.id === pay.id)).toBeUndefined();
    expect(collapse(coastStore.getState().queue)).toEqual([
      expect.objectContaining({ entity: 'payment', id: pay.id, op: 'delete' }),
    ]);
  });

  it('funds can be added, edited and deleted', () => {
    const f = { id: 'fund_car', name: 'Car', goal: 500000, saved: 0 };
    coastStore.getState().addFund(f);
    coastStore.getState().editFund({ ...f, saved: 25000 });
    expect(coastStore.getState().data.funds[0].saved).toBe(25000);
    coastStore.getState().deleteFund(f.id);
    expect(coastStore.getState().data.funds).toHaveLength(0);
  });

  it('setPlan replaces the plan and enqueues a profile write', () => {
    const plan = { bills: 1, savings: 2, debt: 3, discretionary: 6, essentials: 1, lifestyle: 2, joy: 3 };
    coastStore.getState().setPlan(plan);
    expect(coastStore.getState().data.plan).toEqual(plan);
    const q = coastStore.getState().queue;
    expect(q[q.length - 1]).toMatchObject({ entity: 'profile', op: 'upsert' });
  });

  it('stampStatement and closeLeakById enqueue their own entities', () => {
    coastStore.getState().stampStatement('stmt_w31');
    coastStore.getState().closeLeakById('leak_fees');
    expect(coastStore.getState().queue.map((m) => m.entity)).toEqual(['statement', 'leak']);
  });

  it('hydrate restores pending writes when given them, for a restart', () => {
    const pending = [{ seq: 7, entity: 'transaction' as const, op: 'upsert' as const, id: 't1' }];
    coastStore
      .getState()
      .hydrate(JSON.parse(JSON.stringify(SEED_STATE)), { accountId: 'acct_test', mutations: pending });
    coastStore.getState().signedIn('acct_test');
    expect(coastStore.getState().queue).toEqual(pending);
    coastStore.getState().addTransaction(txn);
    const q = coastStore.getState().queue;
    expect(q[q.length - 1].seq).toBe(8);
  });

  it('hydrate clears the queue, because hydration is not a user edit', () => {
    coastStore.getState().addTransaction(txn);
    coastStore.getState().hydrate(JSON.parse(JSON.stringify(SEED_STATE)));
    expect(coastStore.getState().queue).toEqual([]);
  });

  it('reset clears the queue, because the user discarded the data it describes', () => {
    coastStore.getState().addTransaction(txn);
    coastStore.getState().reset();
    expect(coastStore.getState().queue).toEqual([]);
  });
});
