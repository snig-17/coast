/**
 * SPIKE — open banking feed mapping. Throwaway until proven.
 *
 * Pure logic only: turn TrueLayer Data V3 transactions into the same shape
 * `parseCsv` already produces, then work out which of them Coast has seen
 * before. Nothing here calls the network — the spike's server does that
 * (see `spike/bank-sync/`), so this file stays unit-testable and has no
 * effect on the app until something imports it behind the feature flag.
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

/** The subset of TrueLayer's Data V3 transaction we rely on. */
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
  | 'pending'           // amount and id can both still change
  | 'foreign_currency'  // Coast's Pence is GBP-only; Revolut holds EUR/USD too
  | 'zero'              // nothing to record
  | 'bad_date';         // unparseable timestamp

export interface FeedTransaction extends ParsedTransaction {
  feedId: string;       // the provider's own id, used for exact dedupe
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
  return `tl:${feedId}`;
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
    if (t.status !== 'settled') { skip(t, 'pending'); continue; }
    if (t.amount_in_minor === 0) { skip(t, 'zero'); continue; }
    if (t.amount_in_minor > 0) { skip(t, 'inflow'); continue; }

    const date = isoDate(t.timestamp);
    if (!date) { skip(t, 'bad_date'); continue; }

    // Prefer TrueLayer's cleaned merchant name over the bank's raw string:
    // "Tesco" categorises, "TESCO STORES 3297 LONDON SW1" is the same
    // merchant but noisier to read on Activity.
    const merchant = (t.enrichment?.merchant_name || t.description || '').trim();
    const amount: Pence = Math.abs(t.amount_in_minor);

    rows.push({ date, amount, merchant, categoryId: categorize(merchant), feedId: t.id });
  }

  return { rows, skipped };
}

/**
 * Strip a merchant string down to what two records of the same purchase
 * share. Amex writes "TESCO STORES 3297 LONDON", the feed says "Tesco".
 */
export function normaliseMerchant(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(ltd|limited|plc|inc|llp|uk|gbr|london)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

function looksLikeSameMerchant(a: string, b: string): boolean {
  const x = normaliseMerchant(a);
  const y = normaliseMerchant(b);
  if (!x || !y) return false;
  if (x === y) return true;
  // One is the other plus store number / branch / city noise.
  const [shorter, longer] = x.length <= y.length ? [x, y] : [y, x];
  return shorter.length >= 4 && longer.startsWith(shorter);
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

    const likeness = existing.find(
      (t) =>
        !claimed.has(t.id) &&
        t.date === row.date &&
        t.amount === row.amount &&
        looksLikeSameMerchant(t.merchant ?? t.note ?? '', row.merchant),
    );
    if (likeness) {
      claimed.add(likeness.id);
      duplicates.push({ row, existingId: likeness.id, by: 'likeness' });
      continue;
    }

    fresh.push(row);
  }

  return { fresh, duplicates };
}

/** Turn a deduped feed row into a Coast transaction ready for the store. */
export function toTransaction(row: FeedTransaction): Transaction {
  return {
    id: feedTransactionId(row.feedId),
    amount: row.amount,
    categoryId: row.categoryId,
    date: row.date,
    merchant: row.merchant,
    source: 'import',
  };
}
