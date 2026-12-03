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
