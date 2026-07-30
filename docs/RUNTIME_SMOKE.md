# Runtime smoke test

`npm run smoke:runtime` verifies a running local Galaxy Chicken stack against the
configured development database. It covers the readiness probes, important user
and administrator read endpoints, authentication guards, response shapes, and
end-to-end Socket.IO message delivery between two real local users.

## Safety

The script intentionally refuses to run when:

- either API has `NODE_ENV` other than `development` or `test`;
- SQL Server is not a loopback server;
- a database name looks like a production, live, or staging database;
- either API URL is not a loopback URL.

JWTs are minted in memory from active local database accounts and their current
`TokenVersion`. Secrets, tokens, email addresses, and user names are never printed.
The realtime test inserts one message through the public API, verifies that a second
Socket.IO client receives it, then deletes that exact message and restores the
conversation and user presence timestamps. Search-history and message-read changes
made by read endpoints are also restored. Fixture-dependent checks are skipped when
they cannot be performed without risking existing local data.

## Run

Start SQL Server and both APIs first:

```powershell
npm run dev
```

In another terminal:

```powershell
npm run smoke:runtime
```

The command exits with a non-zero status when setup, a required endpoint, response
schema, cleanup operation, or realtime delivery fails. Optional integrations such
as weather may be reported as skipped when their local API keys are not configured.

Optional environment variables:

| Variable | Purpose |
|---|---|
| `SMOKE_USER_API_URL` | User API loopback URL; defaults to the port in `apps/user-api/.env` |
| `SMOKE_ADMIN_API_URL` | Admin API loopback URL; defaults to the port in `apps/admin-api/.env` |
| `SMOKE_USER_ID` | Select a particular active local user |
| `SMOKE_ADMIN_USER_ID` | Select a particular active local administrator |
| `SMOKE_REQUEST_TIMEOUT_MS` | HTTP and SQL timeout, default `10000` |
| `SMOKE_SOCKET_TIMEOUT_MS` | Socket connection and delivery timeout, default `15000` |

For full coverage, the local database should contain an active super administrator,
an active user with a wallet and content, and an active conversation containing two
users. Missing fixtures are listed explicitly as skipped checks.
