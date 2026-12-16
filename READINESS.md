# Readiness report

Updated 16 December 2026 after the peer review. Earlier measurements below describe the local test environment.

## Live URL

- [Campus Events on Render](https://campus-events-63xx.onrender.com) runs the Docker image from codex/peer-review-fixes. On 16 December the service returned HTTP 200 on /health and passed 34/34 Exercise 4 checks. The live checks below used the Render service on 16 December 2026.
- [Separate preview](https://campus-events-273223004.vercel.app) runs on Vercel with a dedicated Neon Postgres database in Frankfurt.
- The deployment build runs numbered migrations before serving traffic. The preview has no demo accounts or seeded events. Use the local seed command in README.md for a populated demonstration.
- Verified the public home page, /health and /api/events on 16 December. Chrome rendered the empty state. The Exercise 4 checker passed all 34 checks. Google OAuth and Gemini were tested on Render, separately from this Vercel preview.

## Environment variables

| Variable | Secret? | Where it lives | What breaks without it |
|---|---|---|---|
| `DATABASE_URL` | yes | Render environment | nothing starts (locally: falls back to embedded PGlite in `.data/`) |
| `PUBLIC_BASE_URL` | no | Render environment | Google redirect URI is wrong, sign-in with Google fails |
| `NODE_ENV=production` | no | Render environment | session cookie is sent without `Secure` |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | secret: yes | Render environment, Codespaces secrets | the Google button is hidden; password sign-in still works |
| `GEMINI_API_KEY` | yes | Render environment, Codespaces secrets | suggestions use the fallback; everything else works |
| `MODEL_NAME`, `MODEL_TIMEOUT_MS` | no | `render.yaml` / defaults | defaults: `gemini-3.5-flash-lite`, 8000 ms |
| `MCP_TOKEN` | yes | the agent's environment only | project MCP tools answer "Not signed in" |
| `DEMO_PASSWORD` | yes | your shell, only when seeding | `npm run seed` refuses to run |

How I checked: `grep -rn "process.env" src scripts` shows every variable is read in `src/config.js` or `scripts/seed.js`; `node checks/ex2.mjs` runs the secret scan (no key in the repository).

## What happens when things fail

- **The model is slow, down, rate-limited or has no key:** an 8 s timeout, then the deterministic keyword fallback, labelled as such. How I checked: `test/suggest.test.js` (AC-14, AC-15) and `docs/ui/model-fallback.png`.
- A cold start may delay the first response. The UI shows loading feedback and a wake-up message after three seconds. See docs/ui/state-loading.png for a simulated delay.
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

1. **Live booking demo.** The Robotics Lab demo club has a one-seat Beginner Robotics Workshop. Booking filled it and put the event in My events. Cancelling restored the seat after refresh. Local seed data is separate.
2. **Google sign-in.** A real test account completed Google consent and returned to the existing Campus Events account on Render. The OAuth app remains in testing mode. The server checks issuer, audience and expiry on the ID token received directly over TLS. It does not independently verify its signature.
3. **Gemini.** A fictional robotics description produced an AI suggestion on Render, labelled as unsaved. The organiser accepted “Beginner Robotics Workshop” with tags tech and workshop before publishing. The automated tests still use a fake provider for repeatability.
4. **The rate limiter is in memory**: it resets on every deploy or restart and would not work with two instances.
5. **Independent review evidence.** See REVIEW.md for all ten responses. An additional independent review pass has not been recorded.
6. **Docker** builds in CI. Render starts the container and serves /health. The Vercel preview uses the Express function entry point.
7. **My events does one query per event** (`registrations.mine`), fine for tens of events, slow for thousands.
8. **The waterfall has four round trips** (see above).
9. **No account deletion or data export.**

## The model feature in production

- What leaves the app: only the event description the organiser typed (max 2000 characters), sent to Google's Gemini API. No names, emails, registrations or ids are sent. The prompt is never logged; `model_calls` stores only source, failure reason, length and time.
- Price of one call (list price, Google AI Studio pricing page, checked 2026-12-16): Gemini 3.5 Flash-Lite costs $0.30 per 1M input tokens and $2.50 per 1M output tokens. One suggestion is about 300 input tokens (prompt plus a typical description) and about 40 output tokens: 300 × $0.30/1M + 40 × $2.50/1M ≈ $0.00009 + $0.00010 ≈ **$0.0002 per call**, so 1000 suggestions cost about 19 cents. This paid-tier estimate excludes additional thinking tokens. The free tier has usage limits.
- When the provider is down: timeout after 8 s, fallback, the UI says so (see "What happens when things fail").
- How I checked: the price from the pricing page; token counts estimated by length (about 4 characters per token). **TODO:** replace them with real `usageMetadata` numbers from one live call.

## The MCP server in production

- Who may call the tools: whoever holds an `MCP_TOKEN`. That token is an ordinary session created on the Account screen; a tool may do exactly what that user may do. `suggest_event_details` refuses a member's token like the API does. Tokens live 90 days and are stored hashed.
- What it exposes: upcoming events, the caller's own registrations, register and cancel for the caller, and suggestions for organisers. It deliberately has no tool to create or delete events, or to list attendees: those stay in the browser, where a person confirms them.
- It runs over stdio on the user's own machine and connects to the same database as the site (`DATABASE_URL`), so it needs the Neon URL to act on production data.
- How I checked: `test/mcp.test.js` (AC-11, AC-16, AC-17, the stdio protocol test) and `npm run mcp:check` (12/12).
