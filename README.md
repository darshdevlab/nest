# Nest by CloudEagle

Nest builds a connector from a SaaS app’s API docs. Calendly is the demo. Agents draft a read-only client, a sandbox runs it against fixtures, and a person approves the jump to production.

The preview runs with no secrets. Models, the Calendly API, and the sandbox are fixtures unless you set the env vars below.

## Layout

```
apps/web        Next.js portal
apps/api        Hono API, mounted at /api inside the Next app
packages/agents Orchestrator, roster, mock model, OpenRouter path
packages/gateway Tool Gateway checks
packages/sandbox GET-only proxy, pagination, Calendly fixtures
packages/db     Drizzle schema (ctl, staging, data) and the memory store
```

## Run it

Node 22 and pnpm 10.

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000). Sign in with the prefilled CloudEagle work email. Both Sign in and Continue with SSO submit that form.

```bash
pnpm test
pnpm --filter web build
pnpm exec playwright install chromium
pnpm test:e2e
```

Copy `.env.example` if you want a local env file. Leave the secrets commented out.

## What the preview does

- Integrations list, a new run from a docs URL, a per-agent timeline, sandbox logs, spec and production approval, versions and rollback, alerts, the roster, the audit trail, the kill switch, and a cost meter.
- Better Auth checks the email and password (memory adapter). The portal then keeps its own httpOnly session cookie.
- `LLM_MODE=mock` (the default) returns a scripted reply per agent. `LLM_MODE=real` with `OPENROUTER_API_KEY` calls OpenRouter through the Vercel AI SDK and the fallback chain.
- The orchestrator pauses at G2 (production) and, in manual mode, at G1 (spec). Halt stops the next step.
- With `DATABASE_URL`, the API uses Neon through Drizzle. Without it, state lives in the Node process.

## Not attached in this preview

- Vercel Workflow’s durable runtime. Pause, resume, and the human gates run in the API process. A cold start forgets in-memory runs.
- Vercel Sandbox microVMs. The harness enforces the same caps in-process: deny-all egress except `api.calendly.com`, GET-only, 1 vCPU / 2 GB as recorded limits, 10 minutes, and 2 concurrent runs.
- A live Calendly call. Users and pages come from fixtures.
- A production Better Auth secret or an OAuth provider. SSO uses the same demo password.

## Assets

The “cloudeagle.ai” wordmark is the SVG from [cloudeagle.ai](https://www.cloudeagle.ai/), saved at `apps/web/public/cloudeagle-wordmark.svg`. It is not redrawn.

The Nest tile is `apps/web/public/nest-app-icon.jpg`. The original file was not in this workspace, so the tile is a reconstruction: blue square, white interlocking rings, center dot.
