/**
 * Bridge an open banking feed into the existing import review flow.
 *
 * The CSV importer already has everything a feed needs: a row list you can
 * include/exclude, per-row category override, duplicate flagging and a
 * summary. So a feed page becomes an `ImportSession` and reuses all of it,
 * rather than growing a second review screen.
 *
 * Duplicate detection is the one shared rule in `@coast/core/dedupe`, which
 * both this and the CSV path call. A feed calls the same shop "Tesco" where
 * Amex calls it "TESCO STORES 3297 LONDON", so comparing merchant strings
 * exactly would double-count every purchase already imported.
 */
import {
  FeedTransactionInput,
  Skipped,
  Transaction,
  dedupeAgainst,
  feedTransactionId,
  mapFeed,
} from '@coast/core';
import { ImportRow, ImportSession } from './importCsv';

export interface FeedSession extends ImportSession {
  /** Rows the feed sent that Coast cannot record, and why. */
  skipped: Skipped[];
  /** Rows already held, kept visible so the count is explainable. */
  duplicateCount: number;
}

export function buildFeedSession(
  items: FeedTransactionInput[],
  existing: Transaction[],
): FeedSession {
  const { rows, skipped } = mapFeed(items);
  const { fresh, duplicates } = dedupeAgainst(rows, existing);

  const duplicateIds = new Set(duplicates.map((d) => d.row.feedId));
  const decorated: ImportRow[] = rows.map((r) => {
    const duplicate = duplicateIds.has(r.feedId);
    return {
      date: r.date,
      amount: r.amount,
      merchant: r.merchant,
      categoryId: r.categoryId,
      key: r.feedId,          // the provider's id, so commit ids are stable
      duplicate,
      include: !duplicate,
      pending: r.pending,     // the review screen labels these
    };
  });

  return {
    format: 'unknown',        // not a CSV; the screen labels it itself
    rows: decorated,
    skipped,
    duplicateCount: rows.length - fresh.length,
  };
}

/** Stable id for a committed feed row, so a later sync recognises it. */
export function feedRowId(row: ImportRow): string {
  return feedTransactionId(row.key);
}
