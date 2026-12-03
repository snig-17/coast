import { narrowNature } from '../providers/types';

describe('narrowNature', () => {
  it('narrows every Salt Edge nature to one Coast cares about', () => {
    expect(narrowNature('checking')).toBe('current');
    expect(narrowNature('account')).toBe('current');
    expect(narrowNature('savings')).toBe('savings');
    expect(narrowNature('credit_card')).toBe('card');
    expect(narrowNature('card')).toBe('card');
    expect(narrowNature('debit_card')).toBe('card');
    expect(narrowNature('credit')).toBe('credit');
    expect(narrowNature('loan')).toBe('credit');
    expect(narrowNature('mortgage')).toBe('credit');
    expect(narrowNature('investment')).toBe('investment');
  });

  it('falls back to other rather than guessing, for a nature it has not seen', () => {
    expect(narrowNature('ewallet')).toBe('other');
    expect(narrowNature('crypto')).toBe('other');
    expect(narrowNature('insurance')).toBe('other');
    expect(narrowNature('bonus')).toBe('other');
    expect(narrowNature('something_new')).toBe('other');
  });

  it('ignores case and surrounding space, because provider strings vary', () => {
    expect(narrowNature(' CHECKING ')).toBe('current');
  });

  it('treats an empty nature as other rather than throwing', () => {
    expect(narrowNature('')).toBe('other');
  });
});
