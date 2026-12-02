# Nest by CloudEagle

Nest reads an API docs URL, drafts a read-only connector, and runs it in a Vercel Sandbox. Automatic checks promote a passing run. A person is asked when a gate fails, the spec is not read-only, spend crosses $1, or the account turns review on.

Sign-up and sign-in use Better Auth. Accounts, runs, audit events, and encrypted customer tokens live in Neon. There is no seeded account and no sample integration.

The model call is the only simulated piece. Until `OPENROUTER_API_KEY` is set, the product says **AI: simulated until key added**. Setting that variable switches the same agents to OpenRouter. No code change.

## Run locally

```bash
pnpm install
export NEST_DB=pglite
export NEST_WORKFLOW=inline
export BETTER_AUTH_SECRET= # 32+ characters
export BETTER_AUTH_URL=http://127.0.0.1:3000
export TOKEN_ENCRYPTION_KEY= # any non-empty string
pnpm --filter web dev
```

`NEST_DB=pglite` is an empty Postgres for tests and local UI. A deployed preview uses `DATABASE_URL` and does not set `NEST_DB`.

## What is real

- Better Auth email and password on Neon (or pglite when `NEST_DB=pglite`)
- Drizzle tables in `ctl`, `staging`, and `data`, including the append-only audit trigger
- Docs fetch: https only, private hosts rejected, redirects checked, markdown and OpenAPI links on the same host parsed
- Customer tokens encrypted with AES-256-GCM. The ciphertext is what gets stored. The model never receives the token
- Vercel Workflow (`use workflow`, `use step`, hooks for spec approval, token entry, and production approval) on the preview
- Vercel Sandbox with a deny-all policy except the spec host, GET and HEAD only, 1 vCPU, 10 minute timeout. If sandbox credentials are missing, the run stops and says so
- Calendly is called with the token the customer pastes in Settings, against `api.calendly.com`

## What is still simulated

- The LLM, until `OPENROUTER_API_KEY` is present
- SSO. The button says it is not configured

## Tests

```bash
pnpm test
pnpm --filter web build
pnpm test:e2e
```
