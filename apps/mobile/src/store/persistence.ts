import { CoastState, SEED_STATE, serialize, deserialize } from '@coast/core';
import { Mutation, Entity } from './mutations';

export interface KeyValueStore {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
}

export const STORAGE_KEY = 'coast/state/v1';
export const QUEUE_KEY = 'coast/queue/v1';

const freshSeed = (): CoastState => JSON.parse(JSON.stringify(SEED_STATE));

export async function loadState(kv: KeyValueStore): Promise<CoastState> {
  const raw = await kv.getItem(STORAGE_KEY);
  if (raw == null) return freshSeed();
  try {
    return deserialize(raw);
  } catch {
    return freshSeed();
  }
}

export async function saveState(kv: KeyValueStore, state: CoastState): Promise<void> {
  await kv.setItem(STORAGE_KEY, serialize(state));
}

const ENTITIES: Entity[] = ['transaction', 'payment', 'fund', 'leak', 'statement', 'profile'];

function isMutation(value: unknown): value is Mutation {
  if (typeof value !== 'object' || value === null) return false;
  const v = value as Record<string, unknown>;
  return (
    typeof v.seq === 'number' &&
    typeof v.id === 'string' &&
    (v.op === 'upsert' || v.op === 'delete') &&
    ENTITIES.includes(v.entity as Entity)
  );
}

/**
 * Pending writes, or an empty queue.
 *
 * A corrupt queue must never stop the app starting: losing writes that have
 * not reached the server is bad, and a user locked out of their own figures
 * is worse. Mirrors loadState's fallback.
 */
export async function loadQueue(kv: KeyValueStore): Promise<Mutation[]> {
  const raw = await kv.getItem(QUEUE_KEY);
  if (raw == null) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || !parsed.every(isMutation)) return [];
    return parsed;
  } catch {
    return [];
  }
}

export async function saveQueue(kv: KeyValueStore, queue: Mutation[]): Promise<void> {
  await kv.setItem(QUEUE_KEY, JSON.stringify(queue));
}
