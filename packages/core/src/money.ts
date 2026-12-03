export type Pence = number;

export function parseAmount(input: string): Pence {
  const cleaned = input.replace(/[^0-9.\-]/g, '').trim();
  if (cleaned === '' || cleaned === '-' || cleaned === '.') return 0;
  const value = Math.round(parseFloat(cleaned) * 100);
  return Number.isFinite(value) ? value : 0;
}

export type MoneyMode = 'auto' | 'exact' | 'whole';

export function formatGBP(pence: Pence, mode: MoneyMode = 'auto'): string {
  const negative = pence < 0;
  const abs = Math.abs(pence);
  let body: string;
  if (mode === 'whole') {
    body = Math.round(abs / 100).toLocaleString('en-GB');
  } else if (mode === 'exact' || abs % 100 !== 0) {
    body = (abs / 100).toLocaleString('en-GB', {
      minimumFractionDigits: 2,
      maximumFractionDigits: 2,
    });
  } else {
    body = Math.trunc(abs / 100).toLocaleString('en-GB');
  }
  return `${negative ? '-' : ''}£${body}`;
}

/**
 * Pence as a plain decimal string for a text input: 1250 -> "12.50", 1200 -> "12".
 *
 * Not formatGBP: that is for reading, and carries a currency symbol and
 * thousands separators. This is for typing into, so it round-trips through
 * parseAmount and drops decimals that are only zeroes — nobody wants to
 * delete ".00" before correcting an amount.
 */
export function toAmountInput(pence: Pence): string {
  // Rounded first: a fractional pence would otherwise produce "12.50.4", which
  // parseAmount reads back as a different number. Money must not change value
  // by passing through a text field.
  const whole_pence = Math.round(pence);
  const negative = whole_pence < 0;
  const abs = Math.abs(whole_pence);
  const whole = Math.trunc(abs / 100);
  const remainder = abs % 100;
  const body = remainder === 0 ? `${whole}` : `${whole}.${`${remainder}`.padStart(2, '0')}`;
  return negative ? `-${body}` : body;
}
