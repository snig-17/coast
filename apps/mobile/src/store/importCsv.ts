import {
  parseCsv,
  ParsedTransaction,
  BankFormat,
  Transaction,
  Pence,
  EntrySource,
  findDuplicate,
} from '@coast/core';

export interface ImportRow extends ParsedTransaction {
  key: string;        // stable per-row id within this session
  include: boolean;
  duplicate: boolean; // matches a transaction already in the store
  pending?: boolean;  // feed rows only: reported pending, not settled
}

export interface ImportSession {
  format: BankFormat;
  rows: ImportRow[];
}

export interface ImportSummary {
  total: number;
  included: number;
  duplicates: number;
  includedAmount: Pence;
}

export function buildImportSession(text: string, existing: Transaction[]): ImportSession {
  const { format, rows } = parseCsv(text);
  // One claimed set across the whole file, so a single held transaction never
  // absorbs two CSV rows (see findDuplicate in @coast/core).
  const claimed = new Set<string>();
  const decorated: ImportRow[] = rows.map((r, i) => {
    const duplicate = findDuplicate(r, existing, claimed) !== undefined;
    return {
      ...r,
      key: `${i}|${r.date}|${r.amount}|${r.merchant}`,
      duplicate,
      include: !duplicate,
    };
  });
  return { format, rows: decorated };
}

export function toggleInclude(rows: ImportRow[], key: string): ImportRow[] {
  return rows.map((r) => (r.key === key ? { ...r, include: !r.include } : r));
}

export function setRowCategory(rows: ImportRow[], key: string, categoryId: string): ImportRow[] {
  return rows.map((r) => (r.key === key ? { ...r, categoryId } : r));
}

export function summarize(rows: ImportRow[]): ImportSummary {
  let included = 0;
  let duplicates = 0;
  let includedAmount = 0;
  for (const r of rows) {
    if (r.duplicate) duplicates++;
    if (r.include) {
      included++;
      includedAmount += r.amount;
    }
  }
  return { total: rows.length, included, duplicates, includedAmount };
}

/**
 * Turn reviewed rows into transactions.
 *
 * `source` is required, not defaulted. This is the commit path for both a CSV
 * the user chose to import and a bank feed that arrived on its own, and a later
 * sync needs to know which rows it owns. A silent default is what made the
 * original bug invisible — every caller said 'import' by accident — and with
 * nothing reading `source` yet, a third caller getting it wrong would be caught
 * by no test and no screen.
 */
export function commitRows(
  rows: ImportRow[],
  makeId: (r: ImportRow, i: number) => string,
  source: EntrySource,
): Transaction[] {
  return rows
    .filter((r) => r.include)
    .map((r, i) => {
      const t: Transaction = {
        id: makeId(r, i),
        amount: r.amount,
        categoryId: r.categoryId,
        date: r.date,
        merchant: r.merchant,
        source,
      };
      if (r.pending) t.pending = true;
      return t;
    });
}
