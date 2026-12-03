import { Mutation, Entity, enqueue, collapse } from '../store/mutations';

const upsert = (entity: Entity, id: string, payload?: unknown): Omit<Mutation, 'seq'> => ({
  entity,
  op: 'upsert',
  id,
  payload,
});
const del = (entity: Entity, id: string): Omit<Mutation, 'seq'> => ({ entity, op: 'delete', id });

describe('enqueue', () => {
  it('assigns monotonic seq from one', () => {
    const q = enqueue(enqueue([], upsert('transaction', 't1')), upsert('payment', 'p1'));
    expect(q.map((m) => m.seq)).toEqual([1, 2]);
  });

  it('does not mutate the queue it is given', () => {
    const q: Mutation[] = [];
    enqueue(q, upsert('transaction', 't1'));
    expect(q).toEqual([]);
  });
});

describe('collapse', () => {
  it('collapses repeated edits of one row to the last', () => {
    let q: Mutation[] = [];
    for (const amount of [100, 200, 300]) q = enqueue(q, upsert('transaction', 't1', { amount }));
    const c = collapse(q);
    expect(c).toHaveLength(1);
    expect(c[0].payload).toEqual({ amount: 300 });
  });

  it('lets a later delete win over an earlier upsert', () => {
    const q = enqueue(enqueue([], upsert('transaction', 't1')), del('transaction', 't1'));
    expect(collapse(q)).toEqual([expect.objectContaining({ op: 'delete', id: 't1' })]);
  });

  it('lets a later upsert win over an earlier delete', () => {
    const q = enqueue(enqueue([], del('transaction', 't1')), upsert('transaction', 't1'));
    expect(collapse(q)[0].op).toBe('upsert');
  });

  it('keeps different rows apart', () => {
    const q = enqueue(enqueue([], upsert('transaction', 't1')), upsert('transaction', 't2'));
    expect(collapse(q)).toHaveLength(2);
  });

  it('keeps the same id in different entities apart', () => {
    const q = enqueue(enqueue([], upsert('transaction', 'x')), upsert('payment', 'x'));
    expect(collapse(q)).toHaveLength(2);
  });

  it('returns entries in ascending seq', () => {
    let q: Mutation[] = [];
    q = enqueue(q, upsert('transaction', 't1'));
    q = enqueue(q, upsert('payment', 'p1'));
    q = enqueue(q, upsert('transaction', 't1', { amount: 1 }));
    expect(collapse(q).map((m) => m.seq)).toEqual([2, 3]);
  });

  it('is a no-op on an empty queue', () => {
    expect(collapse([])).toEqual([]);
  });
});
