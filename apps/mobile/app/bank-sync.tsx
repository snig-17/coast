/**
 * Open banking sync, behind EXPO_PUBLIC_BANK_SYNC.
 *
 * Talks to the local server in `server/`, never to the provider directly:
 * BankSync authenticates with an API key, which cannot live in a bundle.
 *
 * NOT YET REWIRED. This screen still speaks the deleted TrueLayer spike
 * server's contract, which `server/banksync.mjs` replaced. Task 7 of
 * docs/superpowers/plans/2026-12-03-feature-0-connection-and-sync.md rebuilds
 * it against the new routes and adds the account confirmation and connection
 * health Feature 0 requires. It is off by default until then.
 */
import { useState } from 'react';
import { ScrollView, View, Pressable, TextInput, Linking, ActivityIndicator } from 'react-native';
import { useRouter } from 'expo-router';
import { useCoastStore } from '../src/store/store';
import { buildFeedSession, FeedSession, feedRowId } from '../src/store/importFeed';
import { commitRows, summarize, toggleInclude } from '../src/store/importCsv';
import { Screen } from '../src/design/primitives/Screen';
import { AppText } from '../src/design/primitives/Text';
import { Money } from '../src/design/primitives/Money';
import { Card } from '../src/design/primitives/Card';
import { PillButton } from '../src/design/primitives/PillButton';
import { SectionHeader } from '../src/design/primitives/SectionHeader';
import { theme } from '../src/design/theme';

const ENABLED = process.env.EXPO_PUBLIC_BANK_SYNC === '1';
const SERVER = process.env.EXPO_PUBLIC_SPIKE_SERVER ?? 'http://localhost:4000';

type Account = { id: string; type: string; currency?: string; account_holder_names?: string[] };

const SKIP_LABEL: Record<string, string> = {
  inflow: 'money in',
  foreign_currency: 'not in pounds',
  zero: 'zero value',
  bad_date: 'unreadable date',
};

export default function BankSync() {
  const router = useRouter();
  const data = useCoastStore((s) => s.data);
  const addTransactions = useCoastStore((s) => s.addTransactions);

  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hostedPage, setHostedPage] = useState<string | null>(null);
  const [connectionId, setConnectionId] = useState('');
  const [accounts, setAccounts] = useState<Account[] | null>(null);
  const [session, setSession] = useState<FeedSession | null>(null);

  const call = async <T,>(label: string, path: string, init?: RequestInit): Promise<T | null> => {
    setBusy(label);
    setError(null);
    try {
      const res = await fetch(`${SERVER}${path}`, init);
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error ?? `${res.status} from the spike server`);
        return null;
      }
      return json as T;
    } catch {
      setError(`Could not reach the spike server at ${SERVER}. Is it running?`);
      return null;
    } finally {
      setBusy(null);
    }
  };

  const startConnection = async () => {
    const out = await call<{ connectionId: string; hostedPage: string | null }>(
      'connect', '/connect', { method: 'POST' },
    );
    if (!out) return;
    setConnectionId(out.connectionId);
    setHostedPage(out.hostedPage);
    setAccounts(null);
    setSession(null);
  };

  const loadAccounts = async () => {
    const out = await call<{ items: Account[] }>(
      'accounts', `/accounts?connection_id=${encodeURIComponent(connectionId)}`,
    );
    if (out) setAccounts(out.items ?? []);
  };

  const pull = async (accountId: string) => {
    const out = await call<{ items: unknown[]; truncated: boolean }>(
      'transactions',
      `/transactions?connection_id=${encodeURIComponent(connectionId)}&account_id=${encodeURIComponent(accountId)}`,
    );
    if (!out) return;
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
    setSession(buildFeedSession(out.items as any[], data.transactions));
  };

  const commit = () => {
    if (!session) return;
    // 'feed' so a later sync can tell which rows it owns, and leave alone the
    // ones the user typed or imported themselves.
    const txns = commitRows(session.rows, feedRowId, 'feed');
    if (txns.length === 0) return;
    addTransactions(txns);
    router.back();
  };

  if (!ENABLED) {
    return (
      <Screen>
        <Pressable onPress={() => router.back()} style={{ marginTop: theme.space.lg }}>
          <AppText variant="label" style={{ color: theme.accent }}>‹ Back</AppText>
        </Pressable>
        <AppText variant="title" style={{ marginTop: theme.space.xl }}>Bank sync is off</AppText>
        <AppText variant="body" muted style={{ marginTop: theme.space.sm }}>
          This is an experiment. Start the app with EXPO_PUBLIC_BANK_SYNC=1 to try it.
        </AppText>
      </Screen>
    );
  }

  const summary = session ? summarize(session.rows) : null;

  return (
    <Screen>
      <Pressable onPress={() => router.back()} style={{ marginTop: theme.space.lg }}>
        <AppText variant="label" style={{ color: theme.accent }}>‹ Back</AppText>
      </Pressable>

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 40 }}>
        <AppText variant="title" style={{ marginTop: theme.space.md }}>Bank sync</AppText>
        <AppText variant="body" muted style={{ marginTop: theme.space.sm }}>
          Experiment. Sandbox data only, through the local server at {SERVER}.
        </AppText>

        {error ? (
          <Card style={{ marginTop: theme.space.lg, backgroundColor: theme.card }}>
            <AppText variant="label" style={{ color: theme.overPace }}>SOMETHING WENT WRONG</AppText>
            <AppText variant="body" style={{ marginTop: theme.space.sm }}>{error}</AppText>
          </Card>
        ) : null}

        {busy ? (
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space.md, marginTop: theme.space.lg }}>
            <ActivityIndicator color={theme.accent} />
            <AppText variant="body" muted>Working on {busy}…</AppText>
          </View>
        ) : null}

        <SectionHeader label="1 · CONNECT A BANK" />
        <PillButton label="START A CONNECTION" onPress={startConnection} />
        {hostedPage ? (
          <Card style={{ marginTop: theme.space.lg }}>
            <AppText variant="label" muted>OPEN THIS, PICK THE MOCK BANK</AppText>
            <AppText variant="body" selectable style={{ marginTop: theme.space.sm }}>{hostedPage}</AppText>
            <View style={{ marginTop: theme.space.lg }}>
              <PillButton label="OPEN" variant="accent" onPress={() => Linking.openURL(hostedPage)} />
            </View>
            <AppText variant="body" muted style={{ marginTop: theme.space.lg }}>
              Sandbox login is john / doe. You land back on the return URI; the
              connection is live from then on.
            </AppText>
          </Card>
        ) : null}

        <SectionHeader label="2 · CONNECTION ID" />
        <TextInput
          value={connectionId}
          onChangeText={setConnectionId}
          placeholder="from step 1, or paste one"
          placeholderTextColor={theme.textMuted}
          autoCapitalize="none"
          autoCorrect={false}
          style={{
            fontFamily: theme.type.body.family,
            fontSize: theme.type.body.size,
            color: theme.text,
            borderBottomWidth: 1,
            borderBottomColor: theme.line,
            paddingVertical: theme.space.md,
          }}
        />
        <View style={{ marginTop: theme.space.lg }}>
          <PillButton label="LOAD ACCOUNTS" onPress={loadAccounts} />
        </View>

        {accounts ? (
          <>
            <SectionHeader label="3 · PICK AN ACCOUNT" />
            {accounts.length === 0 ? (
              <AppText variant="body" muted>
                No accounts yet. The connection may not be authorised — finish step 1 first.
              </AppText>
            ) : (
              accounts.map((a) => (
                <Pressable
                  key={a.id}
                  onPress={() => pull(a.id)}
                  style={{
                    flexDirection: 'row',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    paddingVertical: theme.space.lg,
                    borderTopWidth: 1,
                    borderTopColor: theme.line,
                  }}
                >
                  <View style={{ flex: 1, paddingRight: theme.space.md }}>
                    <AppText variant="body">
                      {a.account_holder_names?.[0] ?? a.type}
                    </AppText>
                    <AppText variant="label" muted>{a.currency ?? ''} · {a.id.slice(0, 12)}…</AppText>
                  </View>
                  <AppText variant="label" style={{ color: theme.accent }}>PULL 90 DAYS</AppText>
                </Pressable>
              ))
            )}
          </>
        ) : null}

        {session && summary ? (
          <>
            <SectionHeader label="4 · REVIEW" />
            <AppText variant="body" muted>
              {summary.total} usable · {summary.duplicates} already in Coast · {session.skipped.length} skipped
            </AppText>
            {session.skipped.length > 0 ? (
              <AppText variant="body" muted style={{ marginTop: theme.space.sm }}>
                Skipped: {Object.entries(
                  session.skipped.reduce<Record<string, number>>((acc, s) => {
                    const k = SKIP_LABEL[s.reason] ?? s.reason;
                    acc[k] = (acc[k] ?? 0) + 1;
                    return acc;
                  }, {}),
                ).map(([k, n]) => `${n} ${k}`).join(', ')}
              </AppText>
            ) : null}

            {session.rows.map((r) => (
              <Pressable
                key={r.key}
                onPress={() => setSession({ ...session, rows: toggleInclude(session.rows, r.key) })}
                style={{
                  flexDirection: 'row',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  paddingVertical: theme.space.md,
                  borderTopWidth: 1,
                  borderTopColor: theme.line,
                  opacity: r.include ? 1 : 0.4,
                }}
              >
                <View style={{ flex: 1, paddingRight: theme.space.md }}>
                  <AppText variant="body">{r.merchant || '(no description)'}</AppText>
                  <AppText variant="label" muted>
                    {r.date} · {r.categoryId}{r.duplicate ? ' · ALREADY HAVE IT' : ''}
                    {r.pending ? ' · PENDING' : ''}
                  </AppText>
                </View>
                <Money pence={r.amount} variant="body" />
              </Pressable>
            ))}

            <View style={{ marginTop: theme.space.xl }}>
              <PillButton
                label={summary.included === 0 ? 'NOTHING TO ADD' : `ADD ${summary.included} TO COAST`}
                variant="accent"
                onPress={commit}
              />
            </View>
          </>
        ) : null}
      </ScrollView>
    </Screen>
  );
}
