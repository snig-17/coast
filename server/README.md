# Salt Edge server

Holds the Salt Edge `App-id` and `Secret` so they never reach the app bundle.
`EXPO_PUBLIC_*` variables are inlined into the JavaScript at build time, so a
secret in one is a published secret.

## Run it

```
cp server/.env.example server/.env    # then fill in the two values
node server/saltedge.mjs
```

It refuses to start if either credential is missing, and says which.

`server/.env` and `server/.state.json` are gitignored. Never commit them, and
never paste the Secret into a chat, an issue or a log.

## What it is for

Sandbox work only, for now. Salt Edge's fake providers use country code `XF` and
are visible to Test and Pending clients by default — `fakebank_oauth_with_pending_xf`
is the one that returns pending transactions.

Request signing is optional in Test status and required when the client goes
Live. `sign()` below is the hook for that, deliberately unimplemented: adding it
is one function rather than a restructure.
