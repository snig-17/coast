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
 * Queue first because a crash between them can then only leave the queue ahead
 * of the state — a write replayed, never a write lost.
 *
 * Both are attempted even when the first fails. Making the state write
 * conditional on the queue write would mean one storage error stopped the
 * user's figures reaching disk at all, silently, for the rest of the session:
 * a fix for one data-loss window that opened another. The error is rethrown
 * rather than swallowed, so a caller can say something.
 */
export async function persist(
  kv: KeyValueStore,
  state: CoastState,
  accountId: string | null,
  mutations: Mutation[],
): Promise<void> {
  let failure: unknown;
  try {
    await saveQueue(kv, accountId, mutations);
  } catch (e) {
    failure = e;
  }
  try {
    await saveState(kv, state);
  } catch (e) {
    failure = failure ?? e;
  }
  if (failure !== undefined) throw failure;
}

/**
 * A persist that runs one write at a time.
 *
 * The store emits on every change, so two persists can be in flight at once.
 * Un-sequenced, their awaits interleave and the queue on disk can come from the
 * earlier call while the state comes from the later — exactly the "state ahead
 * of queue" the ordering above exists to prevent. Chaining makes the guarantee
 * hold for the real call pattern rather than for one call in isolation.
 *
 * A failed write does not wedge the chain; the next one still runs.
 */
export function createPersister(
  kv: KeyValueStore,
): (state: CoastState, accountId: string | null, mutations: Mutation[]) => Promise<void> {
  let chain: Promise<void> = Promise.resolve();
  return (state, accountId, mutations) => {
    chain = chain.then(
      () => persist(kv, state, accountId, mutations),
      () => persist(kv, state, accountId, mutations),
    );
    return chain;
  };
}
