import { connectionHealth, CONSENT_WARNING_DAYS, STALE_HOURS } from '../providers/health';
import { ProviderConnection } from '../providers/types';

const base: ProviderConnection = { id: '1', providerName: 'Fake Bank', status: 'active' };
const NOW = new Date('2026-12-03T12:00:00Z');

describe('connectionHealth', () => {
  it('is connected when active with a recent success and a live consent', () => {
    const h = connectionHealth(
      { ...base, lastSuccessAt: '2026-12-03T06:00:00Z', consentStatus: 'active', consentExpiresAt: '2027-03-01T00:00:00Z' },
      NOW,
    );
    expect(h.state).toBe('connected');
  });

  it('needs a reconnect when the connection is inactive, because Salt Edge cannot refresh one', () => {
    expect(connectionHealth({ ...base, status: 'inactive' }, NOW).state).toBe('needs_reconnect');
  });

  it('needs a reconnect when the consent expired, and never reports it as connected', () => {
    const h = connectionHealth(
      { ...base, consentStatus: 'expired', consentExpiresAt: '2026-11-01T00:00:00Z', lastSuccessAt: '2026-12-03T06:00:00Z' },
      NOW,
    );
    expect(h.state).toBe('needs_reconnect');
  });

  it('needs a reconnect when the consent was revoked', () => {
    expect(connectionHealth({ ...base, consentStatus: 'revoked' }, NOW).state).toBe('needs_reconnect');
  });

  it('prefers the reconnect over a stale-sync reading, for an inactive connection', () => {
    const h = connectionHealth({ ...base, status: 'inactive', lastError: 'InvalidCredentials' }, NOW);
    expect(h.state).toBe('needs_reconnect');
  });

  it('warns before the consent expires, while the connection still works', () => {
    const h = connectionHealth(
      { ...base, consentStatus: 'active', consentExpiresAt: '2026-12-08T00:00:00Z', lastSuccessAt: '2026-12-03T06:00:00Z' },
      NOW,
    );
    expect(h.state).toBe('consent_expiring');
  });

  it('does not warn while the consent is further off than the warning window', () => {
    const far = new Date(NOW.getTime() + (CONSENT_WARNING_DAYS + 2) * 86400000).toISOString();
    const h = connectionHealth(
      { ...base, consentStatus: 'active', consentExpiresAt: far, lastSuccessAt: '2026-12-03T06:00:00Z' },
      NOW,
    );
    expect(h.state).toBe('connected');
  });

  it('reports a failed sync while the connection is still active', () => {
    const h = connectionHealth({ ...base, lastError: 'ConnectionFailed', lastSuccessAt: '2026-12-01T06:00:00Z' }, NOW);
    expect(h.state).toBe('syncing_failed');
  });

  it('reports a never-synced connection as failed, not as fresh', () => {
    expect(connectionHealth(base, NOW).state).toBe('syncing_failed');
  });

  it('reports a disabled connection as disabled, which no reconnect fixes', () => {
    expect(connectionHealth({ ...base, status: 'disabled' }, NOW).state).toBe('disabled');
  });

  it('counts how stale the data is, so a screen can say when it last worked', () => {
    const h = connectionHealth({ ...base, consentStatus: 'active', lastSuccessAt: '2026-12-01T12:00:00Z' }, NOW);
    expect(h.staleHours).toBe(STALE_HOURS);
  });

  it('leaves staleHours absent when it has never synced, rather than reporting zero', () => {
    expect(connectionHealth(base, NOW).staleHours).toBeUndefined();
  });

  it('gives a reason in plain language, with no error class or null in it', () => {
    const states: ProviderConnection[] = [
      base,
      { ...base, status: 'inactive', lastError: 'InvalidCredentials' },
      { ...base, status: 'disabled' },
      { ...base, consentStatus: 'expired' },
      { ...base, consentStatus: 'active', consentExpiresAt: '2026-12-08T00:00:00Z', lastSuccessAt: '2026-12-03T06:00:00Z' },
      { ...base, lastSuccessAt: '2026-12-03T06:00:00Z', consentStatus: 'active' },
    ];
    for (const c of states) {
      const { reason } = connectionHealth(c, NOW);
      expect(reason).toMatch(/^[A-Z]/);
      expect(reason.endsWith('.')).toBe(true);
      expect(reason).not.toMatch(/Error|error_class|null|undefined|NaN|_/);
    }
  });

  it('does not claim to be up to date once the figures are past the stale threshold', () => {
    const h = connectionHealth(
      { ...base, consentStatus: 'active', lastSuccessAt: '2026-11-03T12:00:00Z' },
      NOW,
    );
    expect(h.state).toBe('stale');
    expect(h.reason).not.toMatch(/up to date/i);
    expect(h.reason).toMatch(/30 days/);
  });

  it('is still connected just under the stale threshold', () => {
    const justUnder = new Date(NOW.getTime() - (STALE_HOURS - 1) * 3600000).toISOString();
    expect(connectionHealth({ ...base, consentStatus: 'active', lastSuccessAt: justUnder }, NOW).state).toBe(
      'connected',
    );
  });

  it('needs a reconnect when the expiry date has already passed, whatever the status says', () => {
    // Relying on the provider to flip consentStatus is relying on the provider.
    // The date is the fact we hold.
    const h = connectionHealth(
      { ...base, consentStatus: 'active', consentExpiresAt: '2026-12-01T00:00:00Z', lastSuccessAt: '2026-12-03T06:00:00Z' },
      NOW,
    );
    expect(h.state).toBe('needs_reconnect');
    expect(h.reason).not.toMatch(/soon|when it suits/i);
  });

  it('never reports NaN hours for an unparseable last-success timestamp', () => {
    const h = connectionHealth({ ...base, consentStatus: 'active', lastSuccessAt: 'not-a-date' }, NOW);
    expect(h.staleHours).toBeUndefined();
    expect(Number.isNaN(h.staleHours as number)).toBe(false);
  });

  it('does not warn on an unparseable consent expiry, rather than warning at random', () => {
    const h = connectionHealth(
      { ...base, consentStatus: 'active', consentExpiresAt: 'not-a-date', lastSuccessAt: '2026-12-03T06:00:00Z' },
      NOW,
    );
    expect(h.state).toBe('connected');
  });
});
