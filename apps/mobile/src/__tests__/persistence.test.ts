import { SEED_STATE } from '@coast/core';
import {
  KeyValueStore,
  STORAGE_KEY,
  QUEUE_KEY,
  loadState,
  saveState,
  loadQueue,
  saveQueue,
  persist,
  createPersister,
} from '../store/persistence';
import { Mutation } from '../store/mutations';

function memoryKV(seed: Record<string, string> = {}): KeyValueStore {
  const map = new Map(Object.entries(seed));
  return {
    getItem: async (k) => (map.has(k) ? map.get(k)! : null),
    setItem: async (k, v) => { map.set(k, v); },
  };
}

describe('persistence', () => {
  it('round-trips saved state', async () => {
    const kv = memoryKV();
    await saveState(kv, SEED_STATE);
    expect(await loadState(kv)).toEqual(SEED_STATE);
  });
  it('returns a fresh seed copy when nothing is stored', async () => {
    const loaded = await loadState(memoryKV());
    expect(loaded.income.monthly).toBe(SEED_STATE.income.monthly);
    expect(loaded).not.toBe(SEED_STATE);
  });
  it('falls back to seed on corrupt data instead of throwing', async () => {
    const loaded = await loadState(memoryKV({ [STORAGE_KEY]: 'not json' }));
    expect(loaded.income.monthly).toBe(SEED_STATE.income.monthly);
  });
});

describe('queue persistence', () => {
  const one: Mutation[] = [{ seq: 1, entity: 'transaction', op: 'upsert', id: 't1' }];

  it('round-trips a queue', async () => {
    const kv = memoryKV();
    await saveQueue(kv, 'acct_a', one);
    expect(await loadQueue(kv)).toEqual({ accountId: 'acct_a', mutations: one });
  });

  it('returns an empty queue when nothing is stored', async () => {
    expect(await loadQueue(memoryKV())).toEqual({ accountId: null, mutations: [] });
  });

  it('returns an empty queue rather than throwing on corrupt JSON', async () => {
    expect(await loadQueue(memoryKV({ [QUEUE_KEY]: '{not json' }))).toEqual({
      accountId: null,
      mutations: [],
    });
  });

  it('returns an empty queue when the stored value has no mutations array', async () => {
    expect(await loadQueue(memoryKV({ [QUEUE_KEY]: '{"seq":1}' }))).toEqual({
      accountId: null,
      mutations: [],
    });
  });

  it('returns an empty queue when an entry is not a mutation', async () => {
    const bad = '{"accountId":null,"mutations":[{"seq":"one","entity":"nope"}]}';
    expect(await loadQueue(memoryKV({ [QUEUE_KEY]: bad }))).toEqual({
      accountId: null,
      mutations: [],
    });
  });

  it('keeps the queue under a different key from the state', async () => {
    const kv = memoryKV();
    await saveState(kv, SEED_STATE);
    await saveQueue(kv, 'acct_a', one);
    expect(await loadState(kv)).toEqual(SEED_STATE);
    expect(await loadQueue(kv)).toEqual({ accountId: 'acct_a', mutations: one });
  });
});

function failingKV(): KeyValueStore {
  return {
    getItem: async () => { throw new Error('AsyncStorage unavailable'); },
    setItem: async () => { throw new Error('AsyncStorage unavailable'); },
  };
}

function recordingKV(): KeyValueStore & { writes: string[] } {
  const writes: string[] = [];
  return {
    writes,
    getItem: async () => null,
    setItem: async (k) => { writes.push(k); },
  };
}

describe('a storage read that fails outright', () => {
  it('loadState returns the seed instead of rejecting', async () => {
    const loaded = await loadState(failingKV());
    expect(loaded.income.monthly).toBe(SEED_STATE.income.monthly);
  });

  it('loadQueue returns an empty queue instead of rejecting', async () => {
    expect(await loadQueue(failingKV())).toEqual({ accountId: null, mutations: [] });
  });
});

describe('queue ownership', () => {
  const one: Mutation[] = [{ seq: 1, entity: 'transaction', op: 'upsert', id: 't1' }];

  it('stores which account the pending writes belong to', async () => {
    const kv = memoryKV();
    await saveQueue(kv, 'acct_a', one);
    expect(await loadQueue(kv)).toEqual({ accountId: 'acct_a', mutations: one });
  });

  it('reads an owner-less queue as anonymous', async () => {
    const kv = memoryKV();
    await saveQueue(kv, null, []);
    expect(await loadQueue(kv)).toEqual({ accountId: null, mutations: [] });
  });

  it('discards a stored queue whose shape is not an owner plus mutations', async () => {
    expect(await loadQueue(memoryKV({ [QUEUE_KEY]: '[{"seq":1}]' }))).toEqual({
      accountId: null,
      mutations: [],
    });
  });
});

describe('persist', () => {
  it('writes the queue before the state, so a crash can only replay a write and never lose one', async () => {
    const kv = recordingKV();
    await persist(kv, SEED_STATE, 'acct_a', []);
    expect(kv.writes).toEqual([QUEUE_KEY, STORAGE_KEY]);
  });
});

function slowKV(order: string[], failOn?: string): KeyValueStore {
  return {
    getItem: async () => null,
    setItem: async (k) => {
      await new Promise((r) => setTimeout(r, 5));
      order.push(k);
      if (k === failOn) throw new Error('AsyncStorage unavailable');
    },
  };
}

describe('persist when one half fails', () => {
  it('still writes the state when the queue write fails, rather than losing both', async () => {
    const order: string[] = [];
    await expect(persist(slowKV(order, QUEUE_KEY), SEED_STATE, 'acct_a', [])).rejects.toThrow();
    expect(order).toContain(STORAGE_KEY);
  });

  it('still attempts the queue when the state write fails', async () => {
    const order: string[] = [];
    await expect(persist(slowKV(order, STORAGE_KEY), SEED_STATE, 'acct_a', [])).rejects.toThrow();
    expect(order).toContain(QUEUE_KEY);
  });

  it('reports the failure rather than resolving as if it wrote', async () => {
    await expect(persist(slowKV([], QUEUE_KEY), SEED_STATE, 'acct_a', [])).rejects.toThrow(
      /AsyncStorage unavailable/,
    );
  });
});

describe('createPersister', () => {
  it('serialises overlapping writes, so a later state cannot land before an earlier queue', async () => {
    const order: string[] = [];
    const kv = slowKV(order);
    const write = createPersister(kv);
    void write(SEED_STATE, 'acct_a', []);
    await write(SEED_STATE, 'acct_a', []);
    expect(order).toEqual([QUEUE_KEY, STORAGE_KEY, QUEUE_KEY, STORAGE_KEY]);
  });

  it('keeps going after a failed write instead of wedging the chain', async () => {
    const order: string[] = [];
    let fail = true;
    const kv: KeyValueStore = {
      getItem: async () => null,
      setItem: async (k) => {
        if (fail && k === QUEUE_KEY) throw new Error('transient');
        order.push(k);
      },
    };
    const write = createPersister(kv);
    // The first rejects: persist reports rather than swallowing.
    await expect(write(SEED_STATE, 'acct_a', [])).rejects.toThrow(/transient/);
    fail = false;
    // The chain is not wedged by it.
    await expect(write(SEED_STATE, 'acct_a', [])).resolves.toBeUndefined();
    expect(order).toContain(QUEUE_KEY);
  });
});
