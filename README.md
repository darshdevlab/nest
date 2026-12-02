# Nest by CloudEagle

Nest is a prototype of an AI-generated integration builder. A person uploads a SaaS app’s API docs (the worked example is Calendly). A team of agents drafts the connector: API client, auth, user and usage retrieval, errors, pagination and logging. The code is meant to be tested in a sandbox, then approved by a human before production.

This repository is the whole prototype: the portal, the API and the agent stubs. This slice does not call a model and does not store secrets.

## What’s in this slice

- `/` is the sign-in screen. Sign in and Continue with SSO both open the integrations list. There is no real account check.
- `/integrations` lists Calendly, Slack, Salesforce and Zoom with the statuses from the prototype.
- The other nav items open a short stub so the shell stays clickable.
- `GET /api/integrations` returns that list.
- `GET /api/agents` returns the model roster. `POST /api/agents` returns a stub turn, or a refusal if a tool is named. Nothing is sent to OpenRouter.

## Layout

```
apps/web          Next.js App Router portal and route handlers
packages/agents   Typed agent roster, stub turn, Tool Gateway refusal
```

## Architecture

The production shape, not all of it built here:

| Piece | Role | This slice |
| --- | --- | --- |
| Portal | Sign-in, integrations, and later the project, alerts and Agent Army | Login and integrations list |
| API | Run state and the audit log | Route handlers over static fixtures |
| Agents | Orchestrator, Doc Reader, Architect, Developer, Tester, QA, DevOps, Monitor | Typed stubs in `@nest/agents` |
| Tool Gateway | Allowlist, secret injection, redaction, spend cap | Every tool call is refused |
| Sandbox | UAT for generated code, GET-only | Not built |
| Human gates | Plan approval and prod promotion | Not built |

Models propose. Deterministic checks dispose. The model never holds a credential. Doc Reader is the only role that would see raw docs, and it gets no tools. Prod promotion and any write scope stay a human click. Developer to Tester is capped at 3 tries. A run stops at $5.

### Roster

| Agent | Model |
| --- | --- |
| Orchestrator | `openai/gpt-6.2-sol` |
| Doc Reader | `anthropic/claude-haiku-5.5` |
| Architect | `anthropic/claude-opus-5.5` |
| Developer | `anthropic/claude-sonnet-5.5` |
| Tester | `openai/gpt-6.1-terra` |
| QA | `google/gemini-4-hydrogen` |
| DevOps | `openai/gpt-6-luna` |
| Monitor | `deepseek/deepseek-v4.1-flash-1017` |

Fallbacks live next to each role in `packages/agents`. They are not called.

## Run it

Requires Node 22 and pnpm 10.

```bash
pnpm install
pnpm dev
```

Open [http://localhost:3000](http://localhost:3000).

```bash
pnpm build
pnpm lint
```

Copy `.env.example` if you want a local env file. Leave `OPENROUTER_API_KEY` empty. Do not commit a real key.

## Assets

The “cloudeagle.ai” wordmark is the SVG served on [cloudeagle.ai](https://www.cloudeagle.ai/), saved at `apps/web/public/cloudeagle-wordmark.svg`. It is not redrawn.

The Nest tile is `apps/web/public/nest-app-icon.jpg`. The attached original file was not on disk in this workspace, so this tile is a reconstruction of that mark: blue square, white interlocking rings, center dot. The page clips it to a rounded square.

## Not built yet

- No model calls, no OpenRouter client, no sandbox, no GitHub push, no database.
- No password check. The prefilled password is only there so the field looks filled.
- Generated connector code, plan review, UAT and the prod gate are later slices.
