import { Pence } from './money';
import { Transaction } from './types';

/**
 * One duplicate rule for every source of spending.
 *
 * Coast learns about the same purchase twice: once from a bank feed, which
 * reports an enriched merchant name ("Tesco"), and once from a CSV export,
 * which reports the raw card descriptor ("TESCO STORES 3297 LONDON"). An
 * exact merchant comparison treats those as two purchases and halves the
 * spend room with no visible error, so the comparison is on likeness.
 */
export interface SpendLike {
  date: string;
  amount: Pence;
  merchant?: string;
  note?: string;
}

/** Strip branch numbers, city and company-form noise so two names can be compared. */
export function normaliseMerchant(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/\b(ltd|limited|plc|inc|llp|uk|gbr|london)\b/g, '')
    .replace(/[^a-z0-9]/g, '');
}

const label = (s: SpendLike): string => s.merchant ?? s.note ?? '';

/**
 * Same day, same amount, and recognisably the same merchant.
 *
 * The merchant test is deliberately asymmetric: one name may be the other
 * plus branch or city noise, so a prefix match counts. Four characters is
 * the floor, which keeps "Pret" from matching "Greggs" while letting
 * "Tesco" match "TESCO STORES 3297".
 */
export function isLikelySame(a: SpendLike, b: SpendLike): boolean {
  if (a.date !== b.date || a.amount !== b.amount) return false;

  const x = normaliseMerchant(label(a));
  const y = normaliseMerchant(label(b));
  if (!x || !y) return false;
  if (x === y) return true;

  const [shorter, longer] = x.length <= y.length ? [x, y] : [y, x];
  return shorter.length >= 4 && longer.startsWith(shorter);
}

/**
 * The existing transaction `row` duplicates, if any, claiming it so no single
 * held transaction absorbs two incoming rows — two real £12.50 Tesco shops on
 * one day must survive as two.
 */
export function findDuplicate(
  row: SpendLike,
  existing: Transaction[],
  claimed: Set<string>,
): Transaction | undefined {
  const hit = existing.find((t) => !claimed.has(t.id) && isLikelySame(t, row));
  if (hit) claimed.add(hit.id);
  return hit;
}
