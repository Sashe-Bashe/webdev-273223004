# Readiness report

Written 2026-12-12, before the first production deploy. Every claim says how it was checked. Items marked **TODO** need the live deployment and are Aleksandar's to do (steps in the Live URL section).

## Live URL

- **TODO, not deployed yet.** Target: `https://campus-events-273223004.onrender.com` (Render, Docker, free plan) with the database on Neon (free Postgres).
- Steps: 1) create a Neon project, copy its connection string; 2) on Render, New → Blueprint → this repository (it reads `render.yaml`), fill in the `sync: false` variables below; 3) when it is live, put the URL in `course.json` → `liveUrl` and in the Google OAuth client's redirect URIs; 4) run `DATABASE_URL=<neon url> DEMO_PASSWORD=<yours> npm run seed` once from the codespace.
- How I checked so far: the production code path was run locally with `NODE_ENV=production` against a real PostgreSQL 16 through `pg` (seed, sign in, register, the full-event refusal). `node checks/ex4.mjs <url>` checks `/health` and the page once it is live.

## Environment variables

| Variable | Secret? | Where it lives | What breaks without it |
|---|---|---|---|
| `DATABASE_URL` | yes | Render env | nothing starts (locally: falls back to embedded PGlite in `.data/`) |
| `PUBLIC_BASE_URL` | no | Render env | Google redirect URI is wrong, sign-in with Google fails |
| `NODE_ENV=production` | no | `render.yaml` | session cookie is sent without `Secure` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | secret: yes | Render env, Codespaces secrets | the Google button is hidden; password sign-in still works |
| `GEMINI_API_KEY` | yes | Render env, Codespaces secrets | suggestions use the fallback; everything else works |
| `MODEL_NAME`, `MODEL_TIMEOUT_MS` | no | `render.yaml` / defaults | defaults: `gemini-2.5-flash`, 8000 ms |
| `MCP_TOKEN` | yes | the agent's environment only | project MCP tools answer "Not signed in" |
| `DEMO_PASSWORD` | yes | your shell, only when seeding | `npm run seed` refuses to run |

How I checked: `grep -rn "process.env" src scripts` shows every variable is read in `src/config.js` or `scripts/seed.js`; `node checks/ex2.mjs` runs the secret scan (no key in the repository).

## What happens when things fail

- **The model is slow, down, rate-limited or has no key:** an 8 s timeout, then the deterministic keyword fallback, labelled as such. How I checked: `test/suggest.test.js` (AC-14, AC-15) and `docs/ui/model-fallback.png`.
- **The free Render service is asleep:** the first request takes 30–60 s; every screen shows a loading state at once, and after 3 s it says the server is waking up. How I checked: Playwright with a 4 s delay (`docs/ui/state-loading.png`).
- **The database is unreachable or throws:** the API answers 500 with "Something went wrong on our side. Please try again." and logs the error; no stack trace reaches the browser. How I checked: `test/api.test.js` "an unexpected fault is a 500 with a sentence".
- **Two people take the last place at once:** the event row is locked (`SELECT … FOR UPDATE`) inside a transaction, so one wins. How I checked: `test/rules.test.js` AC-7 race test, and a manual run on PostgreSQL 16 with 8 parallel requests: 1 registered, 7 refused.
- **Google is down or the code is bad:** "Google sign-in failed. Please try again." on the sign-in screen; password sign-in is unaffected. How I checked: `test/oauth.test.js`.

## The four states of one screen

The Events screen: loading (skeleton cards, `docs/ui/state-loading.png`), empty ("No upcoming career events" plus a next step, `docs/ui/state-empty.png`), error (a sentence and "Try again", `docs/ui/state-error.png`), success (the cards, `docs/ui/events-1280.png`). How I checked: each forced in Playwright by delaying or replacing the API answer.

## The request waterfall

Events screen, cold load, local server (Playwright request log, ms from the first request):

| ms | request |
|---|---|
| 0 | `GET /` |
| 21 | `GET /tokens.css`, `/style.css`, `/app.js` (in parallel) |
| 32 | `GET /api.js`, `/ui.js` (imported by app.js: a second round trip) |
| 39–40 | `GET /api/me` and `GET /api/tags` (in parallel) |
| 57 | `GET /api/events` |

Four round trips before the list. The module imports could be preloaded with `<link rel="modulepreload">` and `/api/events` could start in parallel with `/api/me`; not done yet (listed under gaps). How I checked: `page.on('request')` timing in Playwright.

## Security basics

- Passwords: scrypt, random salt per user, constant-time compare (`src/services/auth.js`). Sessions: random 32-byte token, only its SHA-256 stored, cookie HttpOnly + SameSite=Lax + Secure in production.
- CSRF: every write must be JSON and same-origin (`csrfGuard` in `src/http/app.js`), plus SameSite. How I checked: AC-19 test (form post and foreign Origin both 403).
- Injection: every query is parameterised (`$1…`), only in `src/data/`. How I checked: `grep -rn "\${" src/data` shows only the column-list constants, no user input.
- XSS: the UI builds DOM with `textContent` (`h()` in `src/web/ui.js`), never `innerHTML`; CSP `default-src 'self'` with no inline scripts. How I checked: `grep -rn innerHTML src/web` finds only the comment that says it is not used; the CSP header is asserted in `test/api.test.js`.
- Authorization: in services only (`requireOrganiser`, `requireUser`), so the API and MCP share it. How I checked: AC-11 tests through the service, the API and MCP.
- Brute force: 20 sign-in attempts per 10 minutes per address, then 429. How I checked: rate-limit test.
- OAuth: `state` + PKCE S256, `iss`/`aud`/`exp` checked, linking only on `email_verified`. How I checked: `test/oauth.test.js` (AC-3, AC-4, AC-5).

## Known gaps, ranked by risk

1. **Not deployed yet**, so the live URL, Google redirect URIs and Neon have not been tested together. Highest risk on defence day.
2. **Google sign-in has never run against the real Google** (only with an injected exchange). The id_token is trusted because it came straight from Google over TLS, without checking its signature against Google's keys; acceptable for the authorization-code flow, but say so if asked.
3. **The real Gemini call has never run** (no key in this workspace); only the fake client and a fake `fetch`. Run one suggestion with a real key before the defence.
4. **The rate limiter is in memory**: it resets on every deploy or restart and would not work with two instances.
5. **Exercise 5 (peer review) is not done**: `REVIEW.md` and the `test(Rn)` / `fix(Rn)` commits need a review partner.
6. **The Docker image has only been built by CI** (GitHub Actions, green on 2026-12-12), never run as a container; Render's first deploy will be its first real run.
7. **My events does one query per event** (`registrations.mine`), fine for tens of events, slow for thousands.
8. **The waterfall has four round trips** (see above).
9. **No account deletion or data export.**

## The model feature in production

- What leaves the app: only the event description the organiser typed (max 2000 characters), sent to Google's Gemini API. No names, emails, registrations or ids are sent. The prompt is never logged; `model_calls` stores only source, failure reason, length and time.
- Price of one call (list price, Google AI Studio pricing page, checked 2026-12-12): Gemini 2.5 Flash costs $0.30 per 1M input tokens and $2.50 per 1M output tokens. One suggestion is about 300 input tokens (prompt plus a typical description) and about 40 output tokens: 300 × $0.30/1M + 40 × $2.50/1M ≈ $0.00009 + $0.00010 ≈ **$0.0002 per call**, so 1000 suggestions cost about 19 cents. Thinking is turned off (`thinkingBudget: 0`), so no hidden thinking tokens are billed.
- When the provider is down: timeout after 8 s, fallback, the UI says so (see "What happens when things fail").
- How I checked: the price from the pricing page; token counts estimated by length (about 4 characters per token). **TODO:** replace them with real `usageMetadata` numbers from one live call.

## The MCP server in production

- Who may call the tools: whoever holds an `MCP_TOKEN`. That token is an ordinary session created on the Account screen; a tool may do exactly what that user may do. `suggest_event_details` refuses a member's token like the API does. Tokens live 90 days and are stored hashed.
- What it exposes: upcoming events, the caller's own registrations, register and cancel for the caller, and suggestions for organisers. It deliberately has no tool to create or delete events, or to list attendees: those stay in the browser, where a person confirms them.
- It runs over stdio on the user's own machine and connects to the same database as the site (`DATABASE_URL`), so it needs the Neon URL to act on production data.
- How I checked: `test/mcp.test.js` (AC-11, AC-16, AC-17, the stdio protocol test) and `npm run mcp:check` (12/12).
