import { Pence } from '../money';
import { FeedTransactionInput } from '../bankSync';

/**
 * Coast's own model of a bank connection, and the one interface every provider
 * is reached through.
 *
 * The spec requires this layer: providers differ in history depth, in what
 * recurring-payment data they expose, and in field naming, so each one is
 * normalised on import and no feature code learns whose API it is talking to.
 * Nothing in this file calls the network.
 */

/**
 * Salt Edge reports fourteen account natures. Coast asks one question — how
 * much can I safely spend — so it needs to know whether money is available,
 * saved, owed or invested, and nothing finer.
 */
export type AccountNature = 'current' | 'savings' | 'card' | 'credit' | 'investment' | 'other';

export interface ProviderAccount {
  id: string;              // the provider's own id; transactions are scoped to it
  connectionId: string;
  name: string;
  nature: AccountNature;
  balance: Pence;
  currency: string;        // ISO 4217
  maskedNumber?: string;   // last digits only, for the confirmation screen
}

export type ConnectionStatus = 'active' | 'inactive' | 'disabled';

export interface ProviderConnection {
  id: string;
  providerName: string;
  status: ConnectionStatus;
  lastSuccessAt?: string;  // ISO; absent means never synced
  lastError?: string;      // the provider's error class, for logs not for users
  consentExpiresAt?: string;
  consentStatus?: 'active' | 'expired' | 'revoked';
  /**
   * How far back the fetched history actually reaches.
   *
   * A bank that returned 32 days must not let a screen imply a full period —
   * the spec requires the window be recorded rather than assumed. Absent means
   * the provider did not say.
   */
  historyFromDate?: string;
}

export interface ConnectSession {
  url: string;             // the hosted consent page to open
  expiresAt: string;
}

/** Everything Coast needs from a provider. Implementations live beside this file. */
export interface Provider {
  connect(returnTo: string): Promise<ConnectSession>;
  listConnections(): Promise<ProviderConnection[]>;
  listAccounts(connectionId: string): Promise<ProviderAccount[]>;
  listTransactions(connectionId: string, accountId: string): Promise<FeedTransactionInput[]>;
  refresh(connectionId: string): Promise<void>;
}

const NATURES: Record<string, AccountNature> = {
  account: 'current',
  checking: 'current',
  savings: 'savings',
  card: 'card',
  credit_card: 'card',
  debit_card: 'card',
  credit: 'credit',
  loan: 'credit',
  mortgage: 'credit',
  investment: 'investment',
};

/**
 * A provider's account nature as one of Coast's six.
 *
 * Unknown natures become 'other' rather than being guessed at: a provider can
 * add a nature at any time, and mistaking a crypto wallet for a current account
 * would put its balance into money the user thinks they can spend.
 */
export function narrowNature(raw: string): AccountNature {
  return NATURES[raw.trim().toLowerCase()] ?? 'other';
}
