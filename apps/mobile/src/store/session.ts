import { CoastState } from '@coast/core';

/**
 * Whether this device is working against an account.
 *
 * Coast is usable with no account, indefinitely and with every feature: a
 * finance app that demands a sign-up before it will show you a number has
 * lost the argument before it starts. So writes always land locally, and the
 * mutation queue only accumulates once there is a server to send it to.
 */
export interface Session {
  accountId: string | null;
}

export const ANONYMOUS: Session = { accountId: null };

export function shouldQueue(session: Session): boolean {
  return session.accountId !== null;
}

/**
 * Whether this state is the user's own, rather than the demo seed.
 *
 * On first sign-in Coast pushes local state up to an empty account. The test
 * cannot be "the cache is non-empty": loadState returns SEED_STATE when
 * storage is empty, and the seed ships with demo payments, leaks and a
 * statement, so every fresh install would look like real history and seed
 * fake figures into a new account.
 *
 * Completing onboarding is the moment the numbers become the user's.
 */
export function hasOwnData(state: CoastState): boolean {
  return state.onboardingComplete;
}
