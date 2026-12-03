# Test report

Unit tests start from an empty database, except the one that sets the seed env and signs in the CloudEagle admin. Playwright seeds that admin into pglite. Public sign-up stays disabled.

## Unit (vitest)

91 tests across gateway, sandbox, orchestrator, Calendly, database, simulation, chat, product flow, the model roster, and API.

- Gateway allowlist, canary, budget, docs URL rejection, redirect following, markdown and OpenAPI condensation, AES-GCM token round trip, missing encryption key
- Pagination, 401/403, 429, GET-only proxy, unknown field dropped, concurrency cap
- Vercel Sandbox policy is the customer host only, token stays in the network policy, write plans never create a sandbox. Off Vercel, missing credentials fail closed with no rows. On Vercel the SDK is called and uses the deployment OIDC token
- Orchestrator: manual spec and production gates, automatic promotion when review is off, a person is required for a non-GET spec, missing token, write plan sent back to the developer, QA reject twice, human reject, kill switch, rollback with and without an earlier version, injection flagged, malformed JSON, extra field, model fallback
- Calendly client: GET /users/me and /organization_memberships, bearer token, pagination on the same host, 401, and a refusal to call any other host
- Memory store starts empty. pglite applies the migration, blocks audit updates and deletes, hides one account's rows from another, and stores run chat messages per account
- Run chat: a scripted endpoint answer, a mid-run change on the timeline, an off-topic reply, a blocked guardrail bypass, and a live run that asks for a key
- Product flow: Auto approve reaches production with six simulated Calendly rows, a TRD, generated files, and alerts. Ask mode pauses for the plan, the merge, and promotion. A change request stays on the plan. A rejection stores no rows. The kill switch stops the run
- Model roster: the approved Calendly mix, a free fallback on every role, the $1.96 estimate ($1.30 with caching), and a cache breakpoint for Anthropic, OpenAI GPT-5.6 and newer, and Gemini
- API: sign-up endpoint returns 400, seeded admin signs in as CloudEagle admin, sign-out deletes the session, wrong password, empty integration list, private docs URL, encrypted token not returned, kill switch, zero cost meter, cross-account 404. A product run starts only when the body asks for it and test mode is on. A missing source, a bad URL, an unreachable host, and an unparsable document return 400. Live mode without a key still stops at Add a key, and a start without the product flag still stops at Needs an API token

## Playwright

13 tests against `next start` with `NEST_DB=pglite` and `NEST_WORKFLOW=inline`.

- Seeded admin, no sign-up link, `/sign-up` is 404, sign-up API is 400, empty integrations, first-time admin steps. Test mode starts an Auto approve product run from a docs URL: plan, TRD, code, sandbox logs, merged pull request, synced rows, monitoring, and an unread alert. No invented acme rows. Token save shows a hint only
- Sign-in, kill switch, simulated cost against the $5 cap, 375 / 1440 / 3840
- The sign-in form has email and password only. There is no SSO button. The first submit shows Signing in, and a wrong password shows an error
- Sidebar footer on desktop and the mobile bar shows the name, email, Take the tour, and Sign out without opening a menu. Sign out posts `{}` to `/api/auth/sign-out` and returns to login. Test mode uses the same flag as Settings and the header badge, and it survives reload. Agent portraits show on the army cards and the run timeline
- Product tour on first sign-in, Next, Back, Skip, and Take the tour from the sidebar. A simulated gate failure shows the spend gate, then approval promotes the run
- A simulated run chat answers an endpoint question, applies a mid-run change on the timeline, and tells an off-topic question it is outside this integration
- Ask mode, started from pasted docs, pauses for the plan, accepts a change request in the TRD and the chat, then pauses again for merge and for promotion
- A bad URL, an unreachable host, and an unparsable document stay on the form with an error. A markdown file upload runs Auto approve, and the integration page shows the source, monitoring, and chat history
- Live mode without a key stops and asks for an OpenRouter key. Integrations and Existing infra show the same count. A 375px page does not scroll sideways

## Real on the preview

Better Auth, Neon, docs fetch, encrypted tokens, Vercel Workflow, Vercel Sandbox. Live mode without a key does not invent a run.

## Simulated

Model output, until `OPENROUTER_API_KEY` is set. The UI label is `AI: simulated until key added`. Test mode replays a scripted product run: plan, TRD, code, sandbox, pull request, rows, monitoring, and alerts. Those rows use calendly.example addresses and are marked simulated. Live mode without a key stops and asks for the key.

## Not configured

A Calendly personal access token is entered in Settings by the customer. It is not an environment variable.
