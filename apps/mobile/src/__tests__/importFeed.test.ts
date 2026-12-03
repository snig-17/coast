import { buildFeedSession, feedRowId } from '../store/importFeed';
import { commitRows, summarize, dedupKey } from '../store/importCsv';
import { FeedTransactionInput, Transaction } from '@coast/core';

const feed = (over: Partial<FeedTransactionInput> = {}): FeedTransactionInput => ({
  id: 'tx-1',
  timestamp: '2026-11-20T14:03:11Z',
  description: 'TESCO STORES 3297 LONDON',
  currency: 'GBP',
  amount_in_minor: -1250,
  status: 'settled',
  ...over,
});

describe('buildFeedSession', () => {
  it('turns a feed page into an includable review session', () => {
    const s = buildFeedSession([feed()], []);
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0].include).toBe(true);
    expect(s.rows[0].duplicate).toBe(false);
    expect(s.rows[0].key).toBe('tx-1');
    expect(summarize(s.rows).includedAmount).toBe(1250);
  });

  it('reports what the feed sent that Coast cannot record', () => {
    const s = buildFeedSession(
      [feed({ id: 'a', currency: 'EUR' }), feed({ id: 'b', status: 'pending' })],
      [],
    );
    expect(s.rows).toHaveLength(0);
    expect(s.skipped.map((x) => x.reason)).toEqual(['foreign_currency', 'pending']);
  });

  it('flags spending already imported from a CSV, which dedupKey alone would miss', () => {
    const existing: Transaction[] = [
      {
        id: 'csv-1',
        amount: 1250,
        categoryId: 'groceries',
        date: '2026-11-20',
        merchant: 'TESCO STORES 3297 LONDON',
        source: 'import',
      },
    ];
    // The feed's enriched name differs from the CSV's raw string.
    const row = feed({ enrichment: { merchant_name: 'Tesco' } });

    // The pre-existing exact-match key does not see these as the same spend.
    expect(dedupKey({ date: '2026-11-20', amount: 1250, merchant: 'Tesco' })).not.toBe(
      dedupKey(existing[0]),
    );

    // The feed session does.
    const s = buildFeedSession([row], existing);
    expect(s.rows[0].duplicate).toBe(true);
    expect(s.rows[0].include).toBe(false);
    expect(s.duplicateCount).toBe(1);
    expect(commitRows(s.rows, feedRowId)).toEqual([]);
  });

  it('commits fresh rows under the provider id, so a re-sync is idempotent', () => {
    const first = buildFeedSession([feed()], []);
    const committed = commitRows(first.rows, feedRowId);
    expect(committed[0].id).toBe('tl:tx-1');

    const second = buildFeedSession([feed()], committed);
    expect(second.rows[0].duplicate).toBe(true);
    expect(commitRows(second.rows, feedRowId)).toEqual([]);
  });
});
