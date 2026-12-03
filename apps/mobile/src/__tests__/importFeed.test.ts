import { buildFeedSession, feedRowId } from '../store/importFeed';
import { commitRows, summarize } from '../store/importCsv';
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
      [feed({ id: 'a', currency: 'EUR' }), feed({ id: 'b', amount_in_minor: 0 })],
      [],
    );
    expect(s.rows).toHaveLength(0);
    expect(s.skipped.map((x) => x.reason)).toEqual(['foreign_currency', 'zero']);
  });

  it('flags spending already imported from a CSV under its raw card descriptor', () => {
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

    // One shared rule now, so the feed session sees these as the same spend
    // even though the enriched name and the raw descriptor differ.
    const s = buildFeedSession([row], existing);
    expect(s.rows[0].duplicate).toBe(true);
    expect(s.rows[0].include).toBe(false);
    expect(s.duplicateCount).toBe(1);
    expect(commitRows(s.rows, feedRowId, 'feed')).toEqual([]);
  });

  it('commits rows as source feed, so a later sync can tell which rows it owns', () => {
    const s = buildFeedSession([feed()], []);
    expect(commitRows(s.rows, feedRowId, 'feed')[0].source).toBe('feed');
  });

  it('commits as whatever source the caller names, with no silent default', () => {
    const s = buildFeedSession([feed()], []);
    expect(commitRows(s.rows, feedRowId, 'import')[0].source).toBe('import');
  });

  it('commits fresh rows under the provider id, so a re-sync is idempotent', () => {
    const first = buildFeedSession([feed()], []);
    const committed = commitRows(first.rows, feedRowId, 'feed');
    expect(committed[0].id).toBe('feed:tx-1');

    const second = buildFeedSession([feed()], committed);
    expect(second.rows[0].duplicate).toBe(true);
    expect(commitRows(second.rows, feedRowId, 'feed')).toEqual([]);
  });
});

describe('pending rows', () => {
  it('reach the review session flagged, so the screen can label them', () => {
    const s = buildFeedSession([feed({ status: 'pending' })], []);
    expect(s.rows).toHaveLength(1);
    expect(s.rows[0].pending).toBe(true);
  });

  it('commit carrying the flag, so a later feature can tell them apart', () => {
    const s = buildFeedSession([feed({ status: 'pending' })], []);
    expect(commitRows(s.rows, feedRowId, 'feed')[0].pending).toBe(true);
  });

  it('leave the flag off a settled row entirely, rather than storing false', () => {
    const s = buildFeedSession([feed()], []);
    expect('pending' in commitRows(s.rows, feedRowId, 'feed')[0]).toBe(false);
  });
});
