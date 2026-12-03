import { SEED_STATE } from '@coast/core';
import {
  KeyValueStore,
  STORAGE_KEY,
  QUEUE_KEY,
  loadState,
  saveState,
  loadQueue,
  saveQueue,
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
    await saveQueue(kv, one);
    expect(await loadQueue(kv)).toEqual(one);
  });

  it('returns an empty queue when nothing is stored', async () => {
    expect(await loadQueue(memoryKV())).toEqual([]);
  });

  it('returns an empty queue rather than throwing on corrupt JSON', async () => {
    expect(await loadQueue(memoryKV({ [QUEUE_KEY]: '{not json' }))).toEqual([]);
  });

  it('returns an empty queue when the stored value is not an array', async () => {
    expect(await loadQueue(memoryKV({ [QUEUE_KEY]: '{"seq":1}' }))).toEqual([]);
  });

  it('returns an empty queue when an entry is not a mutation', async () => {
    expect(await loadQueue(memoryKV({ [QUEUE_KEY]: '[{"seq":"one","entity":"nope"}]' }))).toEqual([]);
  });

  it('keeps the queue under a different key from the state', async () => {
    const kv = memoryKV();
    await saveState(kv, SEED_STATE);
    await saveQueue(kv, one);
    expect(await loadState(kv)).toEqual(SEED_STATE);
    expect(await loadQueue(kv)).toEqual(one);
  });
});
