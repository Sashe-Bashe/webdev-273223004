# Campus Events · Student Club Event Booking

## Project option
Club events.

## Goals
- Students find upcoming events of the university's clubs and book a place in a few clicks, from a phone or a laptop.
- Club organisers publish an event with a capacity and see who is coming, and the app never lets an event be overbooked.
- An organiser can paste a rough event description and get a suggested title and tags, which they confirm or edit before anything is saved.
- The same rules hold whether a person uses the website or an agent uses the MCP server.

## Non-goals
- No payments or paid tickets: every event is free.
- No waiting list: a full event is full.
- No email or push notifications and no reminders.
- No reading event posters from images (vision): the model feature works on text only.
- No admin panel and no club approval workflow: whoever creates a club is its organiser.
- No chat or comments on events.

## Constraints
- Stack: Node.js 22.9 or later, Express 4, PostgreSQL. Production uses a hosted Postgres (Neon); local development and the test suite use PGlite, which is real Postgres compiled to WebAssembly, so the same SQL and migrations run everywhere.
- Plain HTML, CSS and JavaScript in the browser, served by the same Express app. No front-end framework and no build step.
- The public course preview uses Vercel and Neon. Docker remains a supported build target. The interface must handle delayed responses during a cold start.
- The repository is public: every key and secret lives in Codespaces secrets or Vercel environment variables.
- Free model quota is shared and small, so the app must work fully without a model key.

## The model feature
- Model: Google Gemini 2.5 Flash (`gemini-2.5-flash`, set by `MODEL_NAME`), hosted, text only. Chosen because it has a free tier, returns JSON on request, and is fast enough for a form helper; a local model would not fit Render's free 512 MB.
- Input: the free-text description an organiser types for a new event (at most 2000 characters). Only that text is sent; no names, emails, club members or registrations leave the app.
- Output: a suggested title (3–80 characters) and 1–4 tags chosen from the fixed list `academic, career, culture, music, sports, tech, social, volunteering, workshop, outdoors`. The UI shows it as a labelled suggestion inside the form; nothing is saved until the organiser presses "Create event".
- When it fails: every call has an 8 s timeout. If there is no key, the provider is down, it is rate-limited (429), it times out, or its answer is not valid (bad JSON, tag not on the list, empty or too-long title), the app uses a deterministic fallback (first sentence as the title, keyword matching for tags) and the UI says "The AI suggestion is unavailable, so this is a basic suggestion". The form keeps working either way.

## Auth
- Local: email and password. The password (at least 8 characters) is stored only as a salted scrypt hash. A session is a random 32-byte token in an HttpOnly, SameSite=Lax cookie (Secure in production); the database stores only its SHA-256 hash.
- Provider: Google, OpenID Connect authorization-code flow run on the server, with `state` and PKCE (S256). The client secret never reaches the browser.
- Linking: one person, one account. A Google identity is found by its stable `sub`. If it is new and Google says the email is verified, it is linked to the existing account with that email; if the email is not verified and an account with it exists, the sign-in is refused and the person is asked to sign in with their password. Both ways in produce the same kind of session for the same `users` row.

## MCP tools
| Tool | What it does | Who may call it |
| --- | --- | --- |
| `upcoming_events` | Lists upcoming club events, soonest first, with club, start time, place and how many places are left. Optional tag filter. | Any user with a valid MCP_TOKEN |
| `my_registrations` | Lists the events the signed-in user has registered for, soonest first. | The token's user, for themselves only |
| `register` | Registers the signed-in user for an event by id; refuses a full event, a duplicate or an event that has started. | The token's user, for themselves only |
| `cancel_registration` | Cancels the signed-in user's own registration for an event by id. | The token's user, for themselves only |
| `suggest_event_details` | Suggests a title and tags from the fixed list for an event description, falling back to a basic suggestion when the model is unavailable. Saves nothing. | Organisers of at least one club |
| `find_lecture` | Exercise 1: looks up a course lecture by number and returns its title and topics. | Anyone, no token needed |
| `search_lectures` | Exercise 1: lists lectures whose title or topics mention a keyword. | Anyone, no token needed |

## UI
- Stack: plain HTML, CSS custom properties as design tokens (`src/web/tokens.css`), vanilla JavaScript with a small hash router (`src/web/app.js`). Light and dark theme follow the operating system.
- Screens, each with loading, empty, error and success states:
  1. Sign in / create account, with "Continue with Google".
  2. Events: the upcoming list, filter by tag.
  3. Event: details, places left, register or cancel.
  4. My events: the user's registrations.
  5. Clubs: list, join or leave, create a club.
  6. Organise: create and edit events of the user's clubs, with the "Suggest title and tags" helper.
  7. Account: name, sign out, create an MCP token.

## Architecture
A registration traced through every layer:
- The browser calls `POST /api/events/12/registrations` from `src/web/app.js` via `src/web/api.js`.
- `src/http/app.js` runs the shared middleware: JSON body, CSRF guard (JSON content type and same origin for every write), and `loadUser`, which turns the session cookie into `req.user`.
- `src/routes/events.js` reads the id and the user, calls the service, and turns the result into `201` (or the error into its status).
- `src/services/registrations.js` holds the rules: signed in, event exists, not started, not already registered, not full. It runs inside one transaction and locks the event row (`SELECT … FOR UPDATE` in the data layer) so two last-place requests cannot both succeed.
- `src/data/registrations.js` and `src/data/events.js` are the only places that write SQL; `src/db.js` is the only module that knows whether it talks to `pg` or PGlite.
- The MCP tool `register` in `mcp-server/tools.js` calls the same `registrations.register()`.

Where my code does not match the layering: `src/services/auth.js` builds the cookie options (`cookieOptions()`), which is an HTTP concern sitting in a service, because the session lifetime and the cookie lifetime must be the same number and I wanted one place for it.

## Acceptance criteria
- [AC-1] A visitor who creates an account with email, name and an 8+ character password is signed in and sees the Events screen; the `users` row holds a scrypt hash, never the password.
- [AC-2] A person who signs in with a wrong password sees "Email or password is incorrect", gets 401, and no row is added to `sessions`.
- [AC-3] A person who signs in with Google whose verified email matches an existing account ends up in that same account: no new `users` row, one new `identities` row.
- [AC-4] A Google sign-in whose email is not verified and matches an existing account is refused with "Sign in with your password first", and no `identities` row is created.
- [AC-5] A Google callback whose `state` does not match the cookie is refused with 401 and nobody is signed in.
- [AC-6] A signed-in member who registers for an upcoming event with free places sees "You're registered", one row appears in `registrations`, and places left drops by one.
- [AC-7] A member who registers for a full event sees "This event is full" (409) and no row is added to `registrations`.
- [AC-8] A member who registers twice for the same event sees "You are already registered for this event" (409).
- [AC-9] A member whose event has started by the time the registration transaction acquires the event lock sees "This event has already started" (409).
- [AC-10] A member who cancels their registration no longer sees the event on My events; only their own row is deleted, and cancelling a registration they do not have answers 404.
- [AC-11] Only an organiser of the club can create, edit or delete its events; anyone else gets 403 "Only organisers of this club can do that", through the API and through MCP alike.
- [AC-12] An event that has already started cannot be edited or rescheduled (409). An organiser who lowers capacity below the number already registered sees "Capacity cannot be lower than the 3 people already registered" (409) and the event is unchanged.
- [AC-13] An organiser who asks for a suggestion gets a title of at most 80 characters and only tags from the fixed list, shown as a suggestion; no `events` row exists until they press Create event.
- [AC-14] When the model has no key, times out, is rate-limited or errors, the suggestion still arrives with `source: "fallback"` and the screen says the AI suggestion is unavailable.
- [AC-15] Model output with a tag that is not on the list, an empty title or invalid JSON is not shown; the fallback is used instead.
- [AC-16] The MCP tool `register`, called with a member's token, creates the same registration as the website and refuses a full event with the same "This event is full" message.
- [AC-17] A project MCP tool called with no token or an invalid token returns a tool error "Not signed in" and changes nothing.
- [AC-18] A request to a member-only endpoint without a session gets 401 and a JSON body with a readable `error` sentence, never a stack trace.
- [AC-19] A write request with a form content type or from another origin is refused with 403, so another site cannot make a signed-in member register or cancel.

### Slice 1: sign-in and the events list
- [AC-20] The Events screen lists upcoming events soonest first, each with club, start time, place and places left; events that have already started are not listed.
- [AC-21] With no upcoming events the Events screen says "No upcoming events yet" instead of an empty page.
- [AC-22] A member who signs out has their `sessions` row deleted, and the next `GET /api/me` answers 401.
- [AC-23] Opening an event whose id is not a whole number (for example `/#/events/abc` or `GET /api/events/abc`) shows "That event does not exist." with 404, never a 500.

## Traceability
Every test title starts with the criterion id it proves, so `grep -rn "AC-7" test/` finds the evidence.

| Criterion | Test |
| --- | --- |
| AC-1 | `test/api.test.js` · AC-1 sign-up signs the visitor in and stores a scrypt hash |
| AC-2 | `test/api.test.js` · AC-2 a wrong password is 401 and creates no session |
| AC-3 | `test/oauth.test.js` · AC-3 a verified Google email links to the existing account |
| AC-4 | `test/oauth.test.js` · AC-4 an unverified Google email that matches an account is refused |
| AC-5 | `test/oauth.test.js` · AC-5 a callback with the wrong state is refused |
| AC-6 | `test/rules.test.js` · AC-6 registering takes one place |
| AC-7 | `test/rules.test.js` · AC-7 a full event refuses the registration |
| AC-8 | `test/rules.test.js` · AC-8 registering twice is refused |
| AC-9 | `test/rules.test.js` · AC-9 an event that started cannot be joined |
| AC-10 | `test/rules.test.js` · AC-10 cancelling removes only your own registration |
| AC-11 | `test/rules.test.js`, `test/api.test.js`, `test/mcp.test.js` · AC-11 … |
| AC-12 | `test/rules.test.js` · AC-12 capacity cannot drop below registrations |
| AC-13 | `test/suggest.test.js` · AC-13 a valid model answer becomes a suggestion and saves nothing |
| AC-14 | `test/suggest.test.js` · AC-14 … (no key, timeout, 429, error) |
| AC-15 | `test/suggest.test.js` · AC-15 … (bad tag, empty title, invalid JSON) |
| AC-16 | `test/mcp.test.js` · AC-16 the register tool follows the same rules as the API |
| AC-17 | `test/mcp.test.js` · AC-17 a project tool without a valid token is a tool error |
| AC-18 | `test/api.test.js` · AC-18 a member endpoint without a session is 401 with a sentence |
| AC-19 | `test/api.test.js` · AC-19 cross-site and form writes are refused |
| AC-20 | `test/api.test.js` · AC-20 the events list is upcoming only, soonest first |
| AC-21 | `test/api.test.js` · AC-21 the empty list is an empty array the UI explains |
| AC-22 | `test/api.test.js` · AC-22 signing out deletes the session |
| AC-23 | `test/api.test.js` · AC-23 an id that is not a number is 404, not 500 |

## Spec vs result
- Passed: all 23 criteria have a passing test (`npm test`, 83 tests). AC-7 also has a race test: on real PostgreSQL 16, eight simultaneous requests for a one-place event gave exactly one registration and seven "This event is full".
- Missed by the first build, found by the tests:
  - `GET /api/events/abc` passed `NaN` straight to Postgres and answered 500 with "invalid input syntax for type integer". Ids from a URL or a tool argument now go through `toId()` in `src/errors.js` and answer 404. This became a new criterion, **AC-23** (the real change to this spec).
  - The sign-in rate limiter (20 attempts per 10 minutes per address) counted sign-ups too, so the API tests locked themselves out after 20 accounts. The limit is now passed into `createApp`, and a separate test checks that the 4th attempt against a limit of 3 gets 429.
  - The Exercise 1 schema said lectures 1 to 12 (from the exercise page) while `lectures.json` has 10. The range now comes from the file.
- Missed by the first build, found in the browser (Playwright, `docs/ui/`):
  - A slow screen that finished after the user had moved on drew over the new screen (seen when the Events error state was replaced by the sign-in form). Each navigation now gets its own container.
  - The signed-out menu showed the text "nullnullnull": `replaceChildren` turns `null` into text. Fixed by filtering the list.
- Reinterpreted: the course page suggests reading event posters (vision) for the club-events topic. This spec chose text only (see Non-goals), because text output is easier to validate against the fixed tag list and the free image quota is smaller.
