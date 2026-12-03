# Provider servers

`banksync.mjs` is the one in use. `saltedge.mjs` is a working fallback, kept
because provider access has proved fragile twice: TrueLayer closed Console
signups to new users, and Salt Edge would not come up.

Both hold the provider credential so it never reaches the app bundle.
`EXPO_PUBLIC_*` variables are inlined into the JavaScript at build time, so a
secret in one is a published secret.

## Run it

```
cp server/.env.example server/.env    # then fill in BANKSYNC_API_KEY
node server/banksync.mjs
```

It refuses to start if nothing is configured, and says what is missing.

`server/.env` and `server/.state.json` are gitignored. Never commit them, and
never paste the Secret into a chat, an issue or a log.

## What they are for

Both are passthroughs: they set headers, forward paths and follow cursors, and
return the provider's rows unchanged. Every mapping decision — natures, pence,
the sign of an amount, account naming — lives in `@coast/core/providers` where
it is pure and tested. A server that also mapped would put the decisions that
corrupt a finance app in the one place with no unit tests.

BankSync takes either a pasted `BANKSYNC_API_KEY` or the one-tap OAuth install
(`BANKSYNC_CLIENT_ID` + `BANKSYNC_APP_SLUG`, PKCE, scope `banks:read`). API-key
mode needs no consent flow and therefore exposes no consent expiry — see §R.2 of
the 2026-12-03 spec for what that costs.

For Salt Edge, request signing is optional in Test status and required Live;
`sign()` in `saltedge.mjs` is the hook, deliberately unimplemented.
