# Defence notes

> Draft written with Claude on 2026-12-12 from the code as it is. Before the defence: read every
> file named here, rewrite each answer in your own words, and change anything you would say differently.
> The committee asks whether the system is yours. These notes only help if you can say them without reading.

## What it does

Campus Events lets TU Sofia students find upcoming events of the student clubs and book a place, and lets club organisers publish events with a fixed capacity that can never be overbooked. Demo: sign in as the member, register for "Winter Hackathon 2026", try the full "Sunrise hike" (refused), then sign in as the organiser, paste a description, show the suggestion (and the fallback with the key removed), create the event.

## The three files I will open

1. `src/services/registrations.js`, because it shows a rule being enforced: `register()` checks started, already registered and full inside one transaction, with the event row locked so two last-place requests cannot both win.
2. `mcp-server/tools.js`, because it shows the boundary between layers: every tool calls the same service function as the HTTP route and imports nothing from `src/data/`, so the agent and the browser obey one set of rules.
3. `src/services/suggest.js`, because the model feature is where most of the questions are: the model client is injected, the answer is validated against the fixed tag list, and the fallback is deterministic.

## Decisions I can defend

- Stack: Node 22 + Express 4 + PostgreSQL, plain HTML/CSS/JS. Express because the course examples use it and it has very little magic to explain. Postgres because Exercise 4 hosts on Neon; locally and in tests I run PGlite, which is real Postgres in WebAssembly, so one SQL dialect everywhere. I rejected SQLite (a second dialect, and Render's free disk is not persistent) and React (a build step and a framework I would have to defend line by line). I would switch to a framework if the UI grew past about ten screens.
- Where the rules live: only in `src/services/`. Routes read the request and pick a status code; `src/data/` only runs parameterised SQL; `src/db.js` is the only file that knows pg vs PGlite. One place where the layering is not clean: `cookieOptions()` sits in `services/auth.js`, because the cookie lifetime must equal the session lifetime.
- Authentication and authorization: scrypt with a per-user salt; a random session token in an HttpOnly, SameSite=Lax cookie, only its SHA-256 stored. Google with the authorization-code flow, `state` against login CSRF and PKCE against stolen codes; accounts link by Google's `sub`, and by email only when Google says `email_verified`. Authorization is `requireOrganiser()` in the service, so 401 means "who are you?" and 403 means "you may not". I rejected JWTs: a server-side session can be revoked by deleting one row.
- The model, and why that one: Gemini 2.5 Flash, text only: free tier, JSON output mode, fast. I rejected reading posters (vision) because free-text output is easier to validate and test. It gets only the description, has an 8 s timeout, and its answer must fit the tag list or it is thrown away. Cost is about $0.0002 per suggestion at list price.
- What the MCP server exposes, and what it deliberately does not: upcoming events, my registrations, register, cancel, and suggestions for organisers. It does not create or delete events or show attendees, because those change other people's data or expose their emails and should stay where a person confirms them.
- The database shape: users, identities, sessions, clubs, club_members (many-to-many users–clubs with a role), events, registrations (many-to-many users–events, primary key `(event_id, user_id)` so the database itself refuses a double booking), and model_calls. Two numbered migrations, run at boot.

## How I know it works

- `npm test`: 73 tests, every one of the 23 acceptance criteria named in a test title (`grep -rn "AC-7" test/`). The model is always a fake client.
- `npm run coverage`: service layer 100% lines and functions (≥96% branches per file), whole `src/` 95.7% lines. Coverage only says the code ran; it does not say the assertions are good, which is why each AC test checks the database row as well as the response.
- By hand / in a browser: the keyboard-only flow, the four states and the model fallback in Playwright (`docs/ui/`), contrast with `scripts/contrast.mjs`, and the production path on a real PostgreSQL 16, including 8 parallel requests for one seat (1 won, 7 refused).

## What is wrong with it

From READINESS.md, ranked: (1) not deployed yet, so Google, Neon and Render have not been tested together; (2) Google sign-in and (3) the real Gemini call have never run against the real services; (4) the rate limiter is in memory and resets on deploy; (5) Exercise 5 review not done; (6) the Docker image has been built by CI but never run as a container yet; (7) My events runs one query per event; (8) four round trips before the events list.

## The thing in this repository I did not write and cannot explain

Honest answer: Claude generated the code from my spec, so the real question is what I still cannot explain. Write this one yourself after reading. Likely candidates: the `db.tx()` wrapper in `src/db.js` (how a pg pool client and a PGlite transaction get the same interface), why `SELECT … FOR UPDATE` makes the second request wait, and the CSP header in `src/http/app.js`.
