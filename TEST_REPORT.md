# Test report

Unit and Playwright tests run against an empty database. Nothing is seeded.

## Unit (vitest)

68 tests across gateway, sandbox, orchestrator, Calendly, database, and API.

- Gateway allowlist, canary, budget, docs URL rejection, redirect following, markdown and OpenAPI condensation, AES-GCM token round trip, missing encryption key
- Pagination, 401/403, 429, GET-only proxy, unknown field dropped, concurrency cap
- Vercel Sandbox policy is the customer host only, token stays in the network policy, write plans never create a sandbox. Off Vercel, missing credentials fail closed with no rows. On Vercel the SDK is called and uses the deployment OIDC token
- Orchestrator: manual spec and production gates, automatic promotion when review is off, a person is required for a non-GET spec, missing token, write plan sent back to the developer, QA reject twice, human reject, kill switch, rollback with and without an earlier version, injection flagged, malformed JSON, extra field, model fallback
- Calendly client: GET /users/me and /organization_memberships, bearer token, pagination on the same host, 401, and a refusal to call any other host
- Memory store starts empty. pglite applies the migration, blocks audit updates and deletes, and hides one account's rows from another. The auth user table stays empty until someone signs up
- API: sign-up, wrong password, empty integration list, private docs URL, encrypted token not returned, kill switch, zero cost meter, cross-account 404

## Playwright

3 tests against `next start` with `NEST_DB=pglite` and `NEST_WORKFLOW=inline`.

- New account, empty integrations, first-time admin steps, live fetch of `https://developer.calendly.com/api-docs`, automatic checks stop for a token, token save (hint only), continue, sandbox reports missing credentials, no invented rows
- Sign-in, kill switch, $0.0000 cost, 375 / 1440 / 3840
- SSO stays on the sign-in page and says it is not configured

## Real on the preview

Better Auth, Neon, docs fetch, encrypted tokens, Vercel Workflow, Vercel Sandbox.

## Simulated

Model output, until `OPENROUTER_API_KEY` is set. The UI label is `AI: simulated until key added`.

## Not configured

SSO. A Calendly personal access token is entered in Settings by the customer. It is not an environment variable.
