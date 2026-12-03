/**
 * Writes Coast owes the backend.
 *
 * Every mutating store action appends one entry here, and the drain in a later
 * plan sends them. The queue is ordered by `seq`, a counter local to this
 * device: `updated_at` is written by the server because device clocks skew,
 * and last-write-wins against a skewed clock discards the newer edit.
 *
 * Nothing in this file touches the network.
 */
export type Entity = 'transaction' | 'payment' | 'fund' | 'leak' | 'statement' | 'profile';

export type MutationOp = 'upsert' | 'delete';

export interface Mutation {
  seq: number;
  entity: Entity;
  op: MutationOp;
  id: string;
  payload?: unknown;
}

const key = (m: Pick<Mutation, 'entity' | 'id'>): string => `${m.entity}:${m.id}`;

/** Append one write, numbered above every write already queued. */
export function enqueue(queue: Mutation[], next: Omit<Mutation, 'seq'>): Mutation[] {
  const seq = queue.reduce((hi, m) => (m.seq > hi ? m.seq : hi), 0) + 1;
  return [...queue, { ...next, seq }];
}

/**
 * The shortest queue with the same effect: one entry per row, the last one.
 *
 * A row edited twenty times offline is one write, not twenty, which is what
 * keeps the queue proportional to rows touched rather than to edits made. The
 * upsert-versus-delete order needs no special case — highest seq wins, and a
 * delete followed by a re-add is genuinely an upsert.
 */
export function collapse(queue: Mutation[]): Mutation[] {
  const latest = new Map<string, Mutation>();
  for (const m of queue) {
    const held = latest.get(key(m));
    if (!held || m.seq > held.seq) latest.set(key(m), m);
  }
  return [...latest.values()].sort((a, b) => a.seq - b.seq);
}
