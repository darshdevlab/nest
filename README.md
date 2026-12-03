# Nest by CloudEagle

Nest reads an API docs URL, drafts a read-only connector, and runs it in a Vercel Sandbox. Automatic checks promote a passing run. A person is asked when a gate fails, the spec is not read-only, spend crosses $1, or the account turns review on.

Sign-in uses Better Auth. Public sign-up is disabled. The sidebar profile menu, and the same menu on mobile, signs out through Better Auth and returns to the login screen. Signed-out visits to the app redirect there. The same menu can start the product tour. Simulation mode runs a scripted Calendly pipeline, including a gate that asks for approval. When `SEED_ADMIN_EMAIL`, `SEED_ADMIN_PASSWORD`, and `SEED_ADMIN_NAME` are set, the server creates that employee in the CloudEagle workspace as an admin. The password stays in the environment, not in the client. There is no sample integration.

Until `OPENROUTER_API_KEY` is set, model calls stay simulated and the product says **AI: simulated until key added**. Simulation mode can also replay a full scripted run. Those outputs are marked simulated. Setting the key switches the same agents to OpenRouter. No code change.

A Calendly run uses this mix. About $1.96 per run. About $1.30 with caching. This is an estimate.

- Orchestrator: `openai/gpt-6.1-terra`
- Doc Reader: `anthropic/claude-haiku-5.5`
- Architect: `openai/gpt-6.2-sol`
- Developer: `moonshotai/kimi-k3.1-pro`
- Tester: `openai/gpt-6.1-terra`
- QA: `google/gemini-4-hydrogen`
- DevOps: `openai/gpt-6-luna`
- Monitor: `deepseek/deepseek-v4.1-flash-1017`

Each role keeps a free fallback. Prompt caching is on for Anthropic, OpenAI GPT-5.6 and newer, and Gemini, which take an explicit cache breakpoint. Moonshot and DeepSeek cache on their own.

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

## Tests

```bash
pnpm test
pnpm --filter web build
pnpm test:e2e
```
