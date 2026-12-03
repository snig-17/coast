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
  // The read itself is inside the try. A storage read that rejects used to
  // propagate, and the caller then kept the seed and persisted it over the
  // user's stored blob on their next action — their real figures, gone.
  try {
    const raw = await kv.getItem(STORAGE_KEY);
    if (raw == null) return freshSeed();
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
 * Pending writes and the account they belong to.
 *
 * The owner is stored with them because a queue outlives a launch: writes made
 * as one account, left undrained when the app was killed, must not drain into
 * the next account to sign in on this device.
 */
export interface StoredQueue {
  accountId: string | null;
  mutations: Mutation[];
}

const EMPTY: StoredQueue = { accountId: null, mutations: [] };

/**
 * Pending writes, or an empty queue.
 *
 * A corrupt or unreadable queue must never stop the app starting: losing
 * writes that have not reached the server is bad, and a user locked out of
 * their own figures is worse. Mirrors loadState's fallback.
 */
export async function loadQueue(kv: KeyValueStore): Promise<StoredQueue> {
  try {
    const raw = await kv.getItem(QUEUE_KEY);
    if (raw == null) return { ...EMPTY };
    const parsed: unknown = JSON.parse(raw);
    if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return { ...EMPTY };
    const v = parsed as Record<string, unknown>;
    const owner = v.accountId;
    if (owner !== null && typeof owner !== 'string') return { ...EMPTY };
    if (!Array.isArray(v.mutations) || !v.mutations.every(isMutation)) return { ...EMPTY };
    return { accountId: owner, mutations: v.mutations };
  } catch {
    return { ...EMPTY };
  }
}

export async function saveQueue(
  kv: KeyValueStore,
  accountId: string | null,
  mutations: Mutation[],
): Promise<void> {
  const stored: StoredQueue = { accountId, mutations };
  await kv.setItem(QUEUE_KEY, JSON.stringify(stored));
}

/**
 * Persist both halves, queue first.
 *
 * They were two un-awaited writes in no order, so a crash between them could
 * leave the new state beside the old queue: a row deleted locally with its
 * delete missing, which the next reconcile would resurrect. Queue first means
 * a crash can only leave the queue ahead of the state — a write replayed,
 * never a write lost.
 */
export async function persist(
  kv: KeyValueStore,
  state: CoastState,
  accountId: string | null,
  mutations: Mutation[],
): Promise<void> {
  await saveQueue(kv, accountId, mutations);
  await saveState(kv, state);
}
