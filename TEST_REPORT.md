# Test report

Unit tests start from an empty database, except the one that sets the seed env and signs in the CloudEagle admin. Playwright seeds that admin into pglite. Public sign-up stays disabled.

## Unit (vitest)

96 tests across gateway, sandbox, orchestrator, Calendly, database, simulation, chat, product flow, the model roster, the quality gate, the GitHub publisher, and API.

- Gateway allowlist, canary, budget, docs URL rejection, redirect following, markdown and OpenAPI condensation, AES-GCM token round trip, missing encryption key
- Pagination, 401/403, 429, GET-only proxy, unknown field dropped, concurrency cap
- Vercel Sandbox policy is the customer host only, token stays in the network policy, write plans never create a sandbox. Off Vercel, missing credentials fail closed with no rows. On Vercel the SDK is called and uses the deployment OIDC token
- Orchestrator: manual spec and production gates, automatic promotion when review is off, a person is required for a non-GET spec, missing token, write plan sent back to the developer, QA reject twice, human reject, kill switch, rollback with and without an earlier version, injection flagged, malformed JSON, extra field, model fallback
- Calendly client: GET /users/me and /organization_memberships, bearer token, pagination on the same host, 401, and a refusal to call any other host
- Memory store starts empty. pglite applies the migration, blocks audit updates and deletes, hides one account's rows from another, and stores run chat messages per account
- Run chat: a scripted endpoint answer, a mid-run change on the timeline, an off-topic reply, a blocked guardrail bypass, and a live run that asks for a key
- Product flow starts in a brief. Ready to build then runs the plan. Auto approve reaches production with six Calendly rows, a TRD, generated files, and alerts. Ask mode pauses for the plan, the merge, and promotion. A change request stays on the plan. A rejection stores no rows. The kill switch stops the run. User review is the default. Live mode without an OpenRouter key stays in the chat and points to Settings
- Model roster: the approved Calendly mix, a free fallback on every role, the $1.96 estimate ($1.30 with caching), and a cache breakpoint for Anthropic, OpenAI GPT-5.6 and newer, and Gemini
- API: sign-up endpoint returns 400, seeded admin signs in as CloudEagle admin, sign-out deletes the session, wrong password, Test mode lists the sample Demo API and Live mode lists none, private docs URL, encrypted token not returned, kill switch, zero cost meter, cross-account 404. A product chat starts from the product flag in test mode and in live mode. A missing source, a bad URL, an unreachable host, and an unparsable document return 400. A start without the product flag still stops at the review gate. Live mode without a key asks for the OpenRouter key in Settings. The per-run review line is $2.50. The gateway hard cap stays $5

## Playwright

13 tests against `next start` with `NEST_DB=pglite` and `NEST_WORKFLOW=inline`.

- Seeded admin, no sign-up link, `/sign-up` is 404, sign-up API is 400. Test mode shows the sample Demo API. A Calendly chat runs Auto approve through UAT proof. The pull request panel says there is no GitHub pull request yet. The bell shows an unread alert. No invented acme rows. The OpenRouter key in Settings shows the last 4 only. The run cap field defaults to 2.50
- Sign-in, no kill switch in the UI, gateway cap against $5, 375 / 1440 / 3840
- The sign-in form has email and password only. There is no SSO button. The first submit shows Signing in, and a wrong password shows an error
- Sidebar footer shows the name, email, a Test badge, Tour, Test mode, and Log out. Sign out posts `{}` to `/api/auth/sign-out` and returns to login. Test mode is the footer switch, not a header badge, and it survives reload. The shell uses a violet accent in Test mode and the brand blue in Live mode. Agent cards open a modal. Portraits show on the army cards
- Product tour on first sign-in, one step per page, Next, Back, Skip, and Take the tour from the sidebar. A simulated gate failure shows the spend gate, then approval promotes the run
- A simulated run chat answers an endpoint question, applies a mid-run change on the timeline, and tells an off-topic question it is outside this integration
- Ask mode, started from pasted docs, asks clarifying questions, takes an app token without echoing it, pauses for the plan, accepts a change request in the TRD and the chat, then pauses again for merge and for promotion. Data shows the synced rows
- A bad URL, an unreachable host, and an unparsable document stay on the form with an error. A markdown file upload runs Auto approve, and the document panel shows the file name. Monitoring is its own page
- Live mode without a key stays in the chat and asks for an OpenRouter key in Settings. Infra shows the platform. A 375px page does not scroll sideways

## Real on the preview

Better Auth, Neon (database nest on project darsh-ops), docs fetch, encrypted tokens, Vercel Workflow, Vercel Sandbox, and the React Flow infra diagram. Live mode without a key does not invent a run. Live mode hides the sample Demo API and any run that was only a Test mode simulation, including their rows, alerts, spend, and audit lines. The hashed audit log omits simulated-run rows. A GitHub pull request link is shown only when GitHub returns a URL.

## Sample, Test mode only

One Demo API integration. Endpoint GET https://api.demo.nest/v1/items. The key is a dummy hint. Two sample rows (sample.one@example.com and sample.two@example.com) on the Data page. No sample pull request number and no sample audit rows. Turning Test mode off hides all of that.

## Not live until keys exist

Model calls need an OpenRouter key in Settings or `OPENROUTER_API_KEY`. A real pull request on nest-integrations-demo/integrations needs `GITHUB_TOKEN`. Neither is set on the preview, so the app does not invent a model reply or a GitHub URL. The Calendly token is collected in the chat and stored encrypted. The gateway still stops a run at $5. The editable review cap defaults to $2.50.
