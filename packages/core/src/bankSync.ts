/**
 * Open banking feed mapping.
 *
 * Pure logic only: turn a provider's transactions into the same shape
 * `parseCsv` already produces, then work out which of them Coast has seen
 * before. Nothing here calls the network — a server holds the client secret
 * and does that — so this file stays unit-testable.
 *
 * The field names follow the shape the spike proved against (an id, an ISO
 * timestamp, a signed minor-unit amount, a settled/pending status and
 * optional enrichment). BankSync is the chosen provider; a mapping layer
 * belongs at the call site if its field names differ.
 *
 * Why this is the interesting part: a feed and a CSV export of the same
 * month describe the same spending with different ids, different merchant
 * strings and different precision. Ingesting both naively doubles your
 * month and silently halves the spend room on Home.
 */
import { Pence } from './money';
import { categorize } from './categorize';
import { ParsedTransaction } from './csv';
import { Transaction } from './types';
import { findDuplicate } from './dedupe';

/** The subset of a provider's transaction row we rely on. */
export interface FeedTransactionInput {
  id: string;
  timestamp: string;          // RFC 3339
  description: string;        // the bank's own text
  currency: string;           // ISO 4217
  amount_in_minor: number;    // negative for debits
  status: string;             // 'pending' | 'settled'
  transaction_type?: string;
  enrichment?: {
    merchant_name?: string;
    transaction_category?: { category_code?: string; category_name?: string };
  };
}

export type SkipReason =
  | 'inflow'            // money in: Coast only tracks spending
  | 'foreign_currency'  // Coast's Pence is GBP-only; Revolut holds EUR/USD too
  | 'zero'              // nothing to record
  | 'bad_date';         // unparseable timestamp

export interface FeedTransaction extends ParsedTransaction {
  feedId: string;       // the provider's own id, used for exact dedupe
  /**
   * Reported pending rather than settled. Kept rather than dropped: a feature
   * cannot flag what it never received, and the spec requires pending spending
   * to be visible.
   *
   * Dedupe on the provider id catches a pending row that settles under the SAME
   * id — and that is all it catches. BankSync and Salt Edge both document
   * pending ids as unstable across a fetch, so the same spend can return with a
   * new id and be counted twice. What actually closes that is the
   * delete-before-apply rule in Task 6 of the Feature 0 plan: drop stored
   * pending feed rows before applying a sync. Do not assume this is handled.
   */
  pending: boolean;
}

export interface Skipped {
  feedId: string;
  reason: SkipReason;
  description: string;
}

export interface MappedFeed {
  rows: FeedTransaction[];
  skipped: Skipped[];
}

/** The id a feed row gets once it lands in Coast's store. */
export function feedTransactionId(feedId: string): string {
  return `feed:${feedId}`;
}

function isoDate(timestamp: string): string | null {
  const m = timestamp.match(/^(\d{4})-(\d{2})-(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : null;
}

/**
 * Map a page of feed transactions, dropping everything Coast can't or
 * shouldn't record and saying why. The `skipped` list is not noise: it is
 * how you find out the feed is handing you foreign-currency Revolut rows
 * or that half the month is still pending.
 */
export function mapFeed(items: FeedTransactionInput[]): MappedFeed {
  const rows: FeedTransaction[] = [];
  const skipped: Skipped[] = [];
  const skip = (t: FeedTransactionInput, reason: SkipReason) =>
    skipped.push({ feedId: t.id, reason, description: t.description });

  for (const t of items) {
    if (t.currency !== 'GBP') { skip(t, 'foreign_currency'); continue; }
    if (t.amount_in_minor === 0) { skip(t, 'zero'); continue; }
    if (t.amount_in_minor > 0) { skip(t, 'inflow'); continue; }

    const date = isoDate(t.timestamp);
    if (!date) { skip(t, 'bad_date'); continue; }

    // Prefer the provider's cleaned merchant name over the bank's raw string:
    // "Tesco" categorises, "TESCO STORES 3297 LONDON SW1" is the same
    // merchant but noisier to read on Activity.
    const merchant = (t.enrichment?.merchant_name || t.description || '').trim();
    const amount: Pence = Math.abs(t.amount_in_minor);

    rows.push({
      date,
      amount,
      merchant,
      categoryId: categorize(merchant),
      feedId: t.id,
      pending: t.status !== 'settled',
    });
  }

  return { rows, skipped };
}

export type MatchedBy = 'feed_id' | 'likeness';

export interface Duplicate {
  row: FeedTransaction;
  existingId: string;
  by: MatchedBy;
}

export interface DedupeResult {
  fresh: FeedTransaction[];
  duplicates: Duplicate[];
}

/**
 * Split a mapped feed into rows Coast has never seen and rows it already
 * holds — whether from an earlier sync (same provider id) or from a CSV
 * import of the same period (same day, same amount, recognisably the same
 * merchant).
 *
 * Each existing transaction can absorb at most one feed row, so two real
 * £3.20 Pret coffees on the same day survive as two.
 */
export function dedupeAgainst(
  rows: FeedTransaction[],
  existing: Transaction[],
): DedupeResult {
  const byFeedId = new Map<string, Transaction>();
  for (const t of existing) byFeedId.set(t.id, t);

  const claimed = new Set<string>();
  const fresh: FeedTransaction[] = [];
  const duplicates: Duplicate[] = [];

  for (const row of rows) {
    const exact = byFeedId.get(feedTransactionId(row.feedId));
    if (exact && !claimed.has(exact.id)) {
      claimed.add(exact.id);
      duplicates.push({ row, existingId: exact.id, by: 'feed_id' });
      continue;
    }

    const likeness = findDuplicate(row, existing, claimed);
    if (likeness) {
      duplicates.push({ row, existingId: likeness.id, by: 'likeness' });
      continue;
    }

    fresh.push(row);
  }

  return { fresh, duplicates };
}

/** Turn a deduped feed row into a Coast transaction ready for the store. */
export function toTransaction(row: FeedTransaction): Transaction {
  const t: Transaction = {
    id: feedTransactionId(row.feedId),
    amount: row.amount,
    categoryId: row.categoryId,
    date: row.date,
    merchant: row.merchant,
    source: 'feed',
  };
  // Only set when true: a settled row should not carry a false flag through
  // persistence for every transaction the user ever makes.
  if (row.pending) t.pending = true;
  return t;
}
