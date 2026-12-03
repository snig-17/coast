import { ProviderConnection } from './types';

/**
 * What a connection's state means, in one sentence a user can act on.
 *
 * The spec is specific about this: connection health is shown "in plain
 * language: connected, needs reconnection, or sync failed — with a one-tap
 * fix", and an expired connection must never be presented as a zero balance.
 * So the state is decided here, once, from the provider's own fields, rather
 * than each screen interpreting a status string its own way.
 */
export type HealthState =
  | 'connected'
  | 'stale'
  | 'syncing_failed'
  | 'needs_reconnect'
  | 'consent_expiring'
  | 'disabled';

export interface Health {
  state: HealthState;
  /** The one sentence shown to the user. No error classes, no field names. */
  reason: string;
  /** Hours since the last successful sync. Absent when it has never synced. */
  staleHours?: number;
}

/** Warn this many days before a consent lapses, so reconnecting is never a surprise. */
export const CONSENT_WARNING_DAYS = 7;

/**
  * Past this, the state becomes 'stale' and the sentence carries the age.
  *
  * It is a state rather than only a number because a screen that switches on
  * the state would otherwise render "up to date" over month-old figures. With
  * BankSync there is no consent object to read, so staleness is the only
  * warning a user gets before their permission quietly lapses.
  */
export const STALE_HOURS = 48;

const DAY_MS = 86400000;
const HOUR_MS = 3600000;

export function connectionHealth(c: ProviderConnection, now: Date): Health {
  // A timestamp we cannot parse is no timestamp. Reporting NaN hours would put
  // "NaN days old" in front of a user.
  const lastSuccessMs = c.lastSuccessAt === undefined ? NaN : Date.parse(c.lastSuccessAt);
  const staleHours = Number.isNaN(lastSuccessMs)
    ? undefined
    : Math.floor((now.getTime() - lastSuccessMs) / HOUR_MS);

  const withStale = (state: HealthState, reason: string): Health =>
    staleHours === undefined ? { state, reason } : { state, reason, staleHours };

  // Order matters. An inactive connection with a stale timestamp and an error
  // is a reconnect, not a stale sync: offering "retry" would fail every time.

  if (c.status === 'disabled') {
    return withStale(
      'disabled',
      'Your bank has blocked this connection. Reconnecting will not help; contact your bank.',
    );
  }

  if (c.consentStatus === 'expired' || c.consentStatus === 'revoked') {
    return withStale(
      'needs_reconnect',
      'Your permission for this bank has run out. Reconnect to keep your figures up to date.',
    );
  }

  if (c.status === 'inactive') {
    return withStale(
      'needs_reconnect',
      'This connection has stopped working. Reconnect to your bank to start it again.',
    );
  }

  if (staleHours === undefined) {
    return { state: 'syncing_failed', reason: 'Nothing has arrived from this bank yet.' };
  }

  if (c.lastError !== undefined) {
    return withStale(
      'syncing_failed',
      'The last update from this bank did not finish. Your figures may be out of date.',
    );
  }

  const expiryMs = c.consentExpiresAt === undefined ? NaN : Date.parse(c.consentExpiresAt);
  if (!Number.isNaN(expiryMs)) {
    const daysLeft = (expiryMs - now.getTime()) / DAY_MS;
    // Already past. consentStatus not having caught up is the provider's lag,
    // not a reason to tell the user it runs out "soon" and they can wait.
    if (daysLeft <= 0) {
      return withStale(
        'needs_reconnect',
        'Your permission for this bank has run out. Reconnect to keep your figures up to date.',
      );
    }
    if (daysLeft <= CONSENT_WARNING_DAYS) {
      return withStale(
        'consent_expiring',
        'Your permission for this bank runs out soon. Reconnect when it suits you.',
      );
    }
  }

  if (staleHours >= STALE_HOURS) {
    const days = Math.floor(staleHours / 24);
    return withStale('stale', `Connected, but these figures are ${days} days old.`);
  }

  return withStale('connected', 'Connected and up to date.');
}
