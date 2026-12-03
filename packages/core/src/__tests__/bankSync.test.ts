import {
  mapFeed,
  dedupeAgainst,
  toTransaction,
  feedTransactionId,
  FeedTransactionInput,
} from '../bankSync';
import { Transaction } from '../types';

const feed = (over: Partial<FeedTransactionInput> = {}): FeedTransactionInput => ({
  id: 'tx-1',
  timestamp: '2026-11-20T14:03:11Z',
  description: 'TESCO STORES 3297 LONDON',
  currency: 'GBP',
  amount_in_minor: -1250,
  status: 'settled',
  transaction_type: 'purchase',
  ...over,
});

const held = (over: Partial<Transaction> = {}): Transaction => ({
  id: 'local-1',
  amount: 1250,
  categoryId: 'groceries',
  date: '2026-11-20',
  merchant: 'TESCO STORES 3297 LONDON',
  source: 'import',
  ...over,
});

describe('mapFeed', () => {
  it('maps a settled GBP debit into Coast shape', () => {
    const { rows, skipped } = mapFeed([feed()]);
    expect(skipped).toEqual([]);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toEqual({
      date: '2026-11-20',
      amount: 1250,          // positive = spent, matching parseCsv
      merchant: 'TESCO STORES 3297 LONDON',
      categoryId: 'groceries',
      feedId: 'tx-1',
      pending: false,
    });
  });

  it('drops money coming in', () => {
    const { rows, skipped } = mapFeed([feed({ amount_in_minor: 206500, description: 'SALARY' })]);
    expect(rows).toEqual([]);
    expect(skipped[0].reason).toBe('inflow');
  });

  it('keeps pending rows and marks them, rather than dropping them', () => {
    const { rows, skipped } = mapFeed([feed({ status: 'pending' })]);
    expect(rows).toHaveLength(1);
    expect(rows[0].pending).toBe(true);
    expect(skipped).toHaveLength(0);
  });

  it('marks a settled row as not pending', () => {
    const { rows } = mapFeed([feed()]);
    expect(rows[0].pending).toBe(false);
  });

  it('a pending row that settles under the same provider id is one spend, not two', () => {
    const { rows: asPending } = mapFeed([feed({ status: 'pending' })]);
    const committed = [toTransaction(asPending[0])];
    const { rows: asSettled } = mapFeed([feed({ status: 'settled' })]);
    const { fresh, duplicates } = dedupeAgainst(asSettled, committed);
    expect(fresh).toHaveLength(0);
    expect(duplicates[0].by).toBe('feed_id');
  });

  it('drops non-GBP rows rather than mis-stating them as pence', () => {
    const { rows, skipped } = mapFeed([
      feed({ currency: 'EUR', amount_in_minor: -2000, description: 'SUPERMERCADO' }),
    ]);
    expect(rows).toEqual([]);
    expect(skipped[0].reason).toBe('foreign_currency');
  });

  it('drops zero-value rows', () => {
    const { skipped } = mapFeed([feed({ amount_in_minor: 0 })]);
    expect(skipped[0].reason).toBe('zero');
  });

  it('reports an unusable timestamp instead of inventing a date', () => {
    const { rows, skipped } = mapFeed([feed({ timestamp: 'yesterday' })]);
    expect(rows).toEqual([]);
    expect(skipped[0].reason).toBe('bad_date');
  });

  it('prefers the enriched merchant name over the raw bank string', () => {
    const { rows } = mapFeed([
      feed({ description: 'NFLX 4829 AMSTERDAM', enrichment: { merchant_name: 'Netflix' } }),
    ]);
    expect(rows[0].merchant).toBe('Netflix');
    expect(rows[0].categoryId).toBe('subscriptions');
  });

  it('falls back to the raw description when enrichment is absent', () => {
    const { rows } = mapFeed([feed({ description: 'DELIVEROO', enrichment: undefined })]);
    expect(rows[0].merchant).toBe('DELIVEROO');
    expect(rows[0].categoryId).toBe('eating_out');
  });

  it('keeps every verdict, so a whole page can be accounted for', () => {
    const { rows, skipped } = mapFeed([
      feed({ id: 'a' }),
      feed({ id: 'b', status: 'pending' }),
      feed({ id: 'c', currency: 'USD' }),
      feed({ id: 'd', amount_in_minor: 500 }),
    ]);
    // 'b' is pending, which is kept and flagged rather than skipped.
    expect(rows.map((r) => r.feedId)).toEqual(['a', 'b']);
    expect(rows.map((r) => r.pending)).toEqual([false, true]);
    expect(skipped.map((s) => s.feedId)).toEqual(['c', 'd']);
  });
});

describe('dedupeAgainst', () => {
  it('re-running a sync adds nothing', () => {
    const { rows } = mapFeed([feed()]);
    const existing = [toTransaction(rows[0])];
    const { fresh, duplicates } = dedupeAgainst(rows, existing);
    expect(fresh).toEqual([]);
    expect(duplicates[0].by).toBe('feed_id');
    expect(duplicates[0].existingId).toBe(feedTransactionId('tx-1'));
  });

  it('recognises spending already imported from a CSV', () => {
    // The CSV row has its own id and the bank's raw merchant string; the
    // feed row has the provider's cleaned one. Same purchase.
    const { rows } = mapFeed([feed({ enrichment: { merchant_name: 'Tesco' } })]);
    const { fresh, duplicates } = dedupeAgainst(rows, [held({ id: 'csv-99' })]);
    expect(fresh).toEqual([]);
    expect(duplicates[0].by).toBe('likeness');
    expect(duplicates[0].existingId).toBe('csv-99');
  });

  it('does not collapse two real purchases of the same amount on the same day', () => {
    const { rows } = mapFeed([
      feed({ id: 'x1', enrichment: { merchant_name: 'Tesco' } }),
      feed({ id: 'x2', enrichment: { merchant_name: 'Tesco' } }),
    ]);
    // Coast holds both already, from a CSV.
    const { fresh, duplicates } = dedupeAgainst(rows, [
      held({ id: 'csv-1' }),
      held({ id: 'csv-2' }),
    ]);
    expect(fresh).toEqual([]);
    expect(duplicates.map((d) => d.existingId).sort()).toEqual(['csv-1', 'csv-2']);
  });

  it('keeps the second of two identical purchases when only one was imported', () => {
    const { rows } = mapFeed([
      feed({ id: 'x1', enrichment: { merchant_name: 'Tesco' } }),
      feed({ id: 'x2', enrichment: { merchant_name: 'Tesco' } }),
    ]);
    const { fresh, duplicates } = dedupeAgainst(rows, [held({ id: 'csv-1' })]);
    expect(duplicates).toHaveLength(1);
    expect(fresh.map((r) => r.feedId)).toEqual(['x2']);
  });

  it('treats different merchants at the same price on the same day as distinct', () => {
    const { rows } = mapFeed([feed({ enrichment: { merchant_name: 'Greggs' } })]);
    const { fresh, duplicates } = dedupeAgainst(rows, [
      held({ id: 'csv-1', merchant: 'PRET A MANGER 441' }),
    ]);
    expect(duplicates).toEqual([]);
    expect(fresh).toHaveLength(1);
  });

  it('treats the same merchant on a different day as distinct', () => {
    const { rows } = mapFeed([feed({ timestamp: '2026-11-21T09:00:00Z' })]);
    const { fresh } = dedupeAgainst(rows, [held()]);
    expect(fresh).toHaveLength(1);
  });

  it('matches a CSV row that only carries a note', () => {
    const { rows } = mapFeed([feed({ enrichment: { merchant_name: 'Tesco' } })]);
    const existing = [held({ id: 'm-1', merchant: undefined, note: 'Tesco', source: 'manual' })];
    const { duplicates } = dedupeAgainst(rows, existing);
    expect(duplicates[0].by).toBe('likeness');
  });
});

describe('toTransaction', () => {
  it('marks mapped feed rows as source feed, not import', () => {
    const { rows } = mapFeed([feed()]);
    expect(toTransaction(rows[0]).source).toBe('feed');
  });

  it('produces a store-ready transaction tagged as a feed row', () => {
    const { rows } = mapFeed([feed({ enrichment: { merchant_name: 'Tesco' } })]);
    expect(toTransaction(rows[0])).toEqual({
      id: 'feed:tx-1',
      amount: 1250,
      categoryId: 'groceries',
      date: '2026-11-20',
      merchant: 'Tesco',
      source: 'feed',
    });
  });
});
