import { normaliseMerchant, isLikelySame, findDuplicate } from '../dedupe';
import { Transaction } from '../types';

const DATE = '2026-11-04';
const tesco = { date: DATE, amount: 1250, merchant: 'TESCO STORES 3297 LONDON' };

const txn = (id: string, amount: number, merchant: string): Transaction => ({
  id,
  amount,
  categoryId: 'groceries',
  date: DATE,
  merchant,
  source: 'feed',
});

describe('normaliseMerchant', () => {
  it('strips branch, city and company noise', () => {
    expect(normaliseMerchant('TESCO STORES 3297 LONDON')).toBe('tescostores3297');
    expect(normaliseMerchant('Pret A Manger Ltd')).toBe('pretamanger');
  });
});

describe('isLikelySame', () => {
  it('matches an enriched merchant name against a raw CSV descriptor', () => {
    expect(isLikelySame({ date: DATE, amount: 1250, merchant: 'Tesco' }, tesco)).toBe(true);
  });

  it('does not match different merchants of similar length', () => {
    expect(
      isLikelySame(
        { date: DATE, amount: 500, merchant: 'Pret' },
        { date: DATE, amount: 500, merchant: 'Greggs' },
      ),
    ).toBe(false);
  });

  it('requires the same date and amount', () => {
    expect(isLikelySame({ date: '2026-11-05', amount: 1250, merchant: 'Tesco' }, tesco)).toBe(false);
    expect(isLikelySame({ date: DATE, amount: 1251, merchant: 'Tesco' }, tesco)).toBe(false);
  });

  it('accepts a known false positive: Uber and Uber Eats, one day, one amount', () => {
    // The prefix rule is looser than the exact merchant equality it replaced,
    // so a 15.00 ride and a 15.00 takeaway on the same day collide. Accepted
    // deliberately: the bug it fixes (every CSV-imported purchase counted
    // twice against the feed, halving the spend room with nothing on screen
    // to say so) is far more common, and the review screen stands in front of
    // this one. A token-boundary rule would not help — 'tesco' continues into
    // 'tescostores3297' on a letter, so requiring a boundary would break the
    // primary case to fix the rare one.
    expect(
      isLikelySame(
        { date: DATE, amount: 1500, merchant: 'Uber' },
        { date: DATE, amount: 1500, merchant: 'Uber Eats' },
      ),
    ).toBe(true);
  });

  it('falls back to note when a side has no merchant', () => {
    expect(isLikelySame({ date: DATE, amount: 1250, note: 'Tesco' }, tesco)).toBe(true);
  });

  it('never matches when either side has no usable label', () => {
    expect(isLikelySame({ date: DATE, amount: 1250 }, tesco)).toBe(false);
  });
});

describe('findDuplicate', () => {
  it('claims each existing row at most once, so two genuine same-day purchases both survive', () => {
    const existing = [txn('a', 1250, 'Tesco'), txn('b', 1250, 'Tesco')];
    const claimed = new Set<string>();
    expect(findDuplicate(tesco, existing, claimed)!.id).toBe('a');
    expect(findDuplicate(tesco, existing, claimed)!.id).toBe('b');
    expect(findDuplicate(tesco, existing, claimed)).toBeUndefined();
  });

  it('leaves claimed untouched when nothing matches', () => {
    const claimed = new Set<string>();
    expect(findDuplicate(tesco, [txn('a', 99, 'Tesco')], claimed)).toBeUndefined();
    expect(claimed.size).toBe(0);
  });
});
