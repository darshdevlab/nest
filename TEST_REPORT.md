# Test report

Ran on 2 Dec 2026 in this workspace.

| Suite | Result |
| --- | --- |
| Unit and integration (`pnpm test`, Vitest) | 54 passed, 0 failed |
| End to end (`pnpm test:e2e`, Playwright, Chromium) | 4 passed, 0 failed |
| `pnpm --filter web lint` | clean |
| `pnpm --filter web build` | succeeded |

CI is `.github/workflows/ci.yml` (install, unit tests, web build, Playwright).

## Unit and integration

Gateway (`packages/gateway/src/gateway.test.ts`, 21)

- Allowlist: a role can call only its tools
- Doc Reader has no tools
- Developer cap 25, other roles 10
- Kill switch blocks tools and model calls
- Budget stops past $5 and warns at 80%
- Token caps stop the run
- Fallback chain moves on 429, 5xx, and timeouts
- A non-retryable error is not swallowed
- Exhausted timeouts fail the chain
- Step timeout constant is 120s
- Malformed and partial JSON are rejected
- Hallucinated fields are rejected
- Canary leak is a hard fail
- Invalid, non-https, and private docs hosts are rejected
- Prompt injection is flagged and hidden text is stripped
- Oversized docs are rejected
- A spec host that was not registered is rejected
- Write methods in a code plan are blocked
- Audit hashes chain from the genesis hash
- Sandbox caps match the harness (1 vCPU, 2 GB, 10 min, 2 concurrent)
- A clean spec is accepted

Sandbox (`packages/sandbox/src/sandbox.test.ts`, 12)

- Cursor walk through the last page
- Empty page
- Cursor loop is stopped
- 401 and 403
- 429 honors Retry-After and retries once
- A second 429 raises RateLimitError
- Egress to a non-allowlisted host is blocked
- POST and DELETE never hit the wire
- Unknown Calendly fields are dropped
- A GET plan runs against the allowlisted host
- A write plan fails without a fetch
- A third concurrent sandbox is refused

Orchestrator (`packages/agents/src/orchestrator.test.ts`, 11)

- Happy path reaches G2, approval publishes Ada and Grace, integration goes Live
- Fix loop: write plan returns to the Developer, then the sandbox passes
- QA rejects twice and the run stops for a human
- Human rejection at G2 publishes nothing
- Halt on a paused run, and approval is refused while halted
- Rollback moves the active pointer to v0
- Prompt injection in the docs is flagged and the spec host stays `api.calendly.com`
- Malformed model JSON stops the run
- An invented field stops the run
- A 429 falls through to the next model
- Doc Reader cannot call `write_code`

Database (`packages/db/src/db.test.ts`, 3)

- Memory store seeds the demo user and has no audit update or delete
- Halt flag
- pglite creates `ctl`, `staging`, and `data`; the audit trigger rejects UPDATE and DELETE; version activation flips the pointer

API (`apps/api/src/app.test.ts`, 7)

- Missing session is 401
- Wrong password is 401 (Better Auth)
- Seeded integrations after sign-in
- Invalid docs URL, a non-Calendly host, and an oversized body are 400
- Create run, approve G2, see Ada in production data, roll back to v0
- Manual run stops at G1, halt, advance ends HALTED
- Roster has 8 agents and Doc Reader has no tools; cost cap is $5

## End to end

Playwright against `next start` on port 3210. All four passed.

- Happy path: sign in, integrations list, start Calendly, wait at G2, approve, MONITOR, Ada visible, roll back to v0
- Fix loop shows the blocked POST, QA rejection ends NEEDS_HUMAN, human rejection at G2 ends NEEDS_HUMAN
- Halt while a run waits at G1, then the run page shows HALTED
- Layouts at 375, 1440, and 3840

Screenshots from that run:

- `/opt/cursor/artifacts/login-1440.png`
- `/opt/cursor/artifacts/login-375.png`
- `/opt/cursor/artifacts/integrations-1440.png`
- `/opt/cursor/artifacts/integrations-375.png`
- `/opt/cursor/artifacts/integrations-3840.png`
- `/opt/cursor/artifacts/run-g1.png`
- `/opt/cursor/artifacts/run-g2.png`
- `/opt/cursor/artifacts/run-monitor.png`
- `/opt/cursor/artifacts/qa-reject.png`
- `/opt/cursor/artifacts/rollback.png`
- `/opt/cursor/artifacts/kill-switch.png`

## Mocked or not done

- Model calls use the mock provider. OpenRouter is coded and not called. No key is committed.
- Calendly HTTP is a fixture. No customer credential is stored.
- The sandbox is in-process. It is not a Vercel Sandbox microVM.
- Human gates pause and resume in the API process. The Vercel Workflow runtime is not compiled in.
- Neon is implemented and covered with pglite. The preview has no `DATABASE_URL`, so it uses the memory store. A new serverless instance starts empty apart from the seed.
- Better Auth (memory adapter) checks the password. The portal session is a separate httpOnly cookie. There is no OAuth app, so SSO submits the same form. The preview signing secret is a public fallback, not a production secret.
- The Nest tile is still the reconstructed icon from the first slice.
