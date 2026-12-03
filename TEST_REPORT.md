# Test report

Unit tests start from an empty database, except the one that sets the seed env and signs in the CloudEagle admin. Playwright seeds that admin into pglite. Public sign-up stays disabled.

## Unit (vitest)

81 tests across gateway, sandbox, orchestrator, Calendly, database, simulation, chat, and API.

- Gateway allowlist, canary, budget, docs URL rejection, redirect following, markdown and OpenAPI condensation, AES-GCM token round trip, missing encryption key
- Pagination, 401/403, 429, GET-only proxy, unknown field dropped, concurrency cap
- Vercel Sandbox policy is the customer host only, token stays in the network policy, write plans never create a sandbox. Off Vercel, missing credentials fail closed with no rows. On Vercel the SDK is called and uses the deployment OIDC token
- Orchestrator: manual spec and production gates, automatic promotion when review is off, a person is required for a non-GET spec, missing token, write plan sent back to the developer, QA reject twice, human reject, kill switch, rollback with and without an earlier version, injection flagged, malformed JSON, extra field, model fallback
- Calendly client: GET /users/me and /organization_memberships, bearer token, pagination on the same host, 401, and a refusal to call any other host
- Memory store starts empty. pglite applies the migration, blocks audit updates and deletes, hides one account's rows from another, and stores run chat messages per account
- Run chat: a scripted endpoint answer, a mid-run change on the timeline, an off-topic reply, a blocked guardrail bypass, and a live run that asks for a key
- API: sign-up endpoint returns 400, seeded admin signs in as CloudEagle admin, sign-out deletes the session, wrong password, empty integration list, private docs URL, encrypted token not returned, kill switch, zero cost meter, cross-account 404

## Playwright

7 tests against `next start` with `NEST_DB=pglite` and `NEST_WORKFLOW=inline`.

- Seeded admin, no sign-up link, `/sign-up` is 404, sign-up API is 400, empty integrations, first-time admin steps, live fetch of `https://developer.calendly.com/api-docs`, automatic checks stop for a token, token save (hint only), continue, sandbox reports missing credentials, no invented rows
- Sign-in, kill switch, simulated cost against the $5 cap, 375 / 1440 / 3840
- The sign-in form has email and password only. There is no SSO button
- Sidebar footer on desktop and the mobile bar shows the name, email, Take the tour, and Sign out without opening a menu. Sign out posts `{}` to `/api/auth/sign-out` and returns to login. Test mode uses the same flag as Settings and the header badge, and it survives reload. Agent portraits show on the army cards and the run timeline
- Product tour on first sign-in, Next, Back, Skip, and Take the tour from the sidebar. A simulated gate failure shows the spend gate, then approval promotes the run
- A simulated run chat answers an endpoint question, applies a mid-run change on the timeline, and tells an off-topic question it is outside this integration

## Real on the preview

Better Auth, Neon, docs fetch, encrypted tokens, Vercel Workflow, Vercel Sandbox.

## Simulated

Model output, until `OPENROUTER_API_KEY` is set. The UI label is `AI: simulated until key added`. Test mode replays a scripted run and a scripted chat. Live mode without a key stops and asks for the key.

## Not configured

A Calendly personal access token is entered in Settings by the customer. It is not an environment variable.
