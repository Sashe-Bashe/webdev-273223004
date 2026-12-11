# Agent log

One entry per agent session, newest at the bottom. Be honest: what went wrong is the useful part.

## 2026-12-12 · Exercise 1: MCP server
- Goal: a stdio MCP server with no SDK that passes `mcp-server/check.mjs` 12/12.
- Delegated: the protocol loop (`mcp-server/server.js`) and the tool table (`mcp-server/tools.js`) to Claude, from the exercise page and `messages.jsonl`.
- Checkpoints: read the generated `handle()` switch before running it; ran the self-check; ran one manual session and pasted it into the README.
- Went wrong: the first schema hard-coded `maximum: 12` from the exercise page, but `lectures.json` only has 10 lectures, so lecture 11 was "valid" by schema and still an error. Changed it to `lectures.length`.
- Changed by hand: nothing yet. The description experiment still has to be run in Gemini CLI.

## 2026-12-12 · Exercises 2–4: spec, the whole project, tests, readiness
- Goal: the Campus Events project (club events topic, approved 19/11) meeting every item on the course project page.
- Delegated: to Claude: reading the course pages and the self-checks, writing SPEC.md, the backend (Express, Postgres via pg/PGlite, migrations), Google sign-in, the Gemini feature with fallback, the MCP tools, the UI, 73 tests, Dockerfile, render.yaml, docs/UI.md and READINESS.md.
- Plan as reviewed: spec first (23 ACs), then layers bottom-up (migrations → data → services → routes → UI), MCP tools last so they could only call existing services, tests per AC, then the self-checks.
- Checkpoints: ran `node checks/ex2.mjs` and `ex3.mjs` after the spec and the backend; ran the whole suite after each fix; opened every screen at 380/768/1280 in Chrome; ran the production path on a real PostgreSQL 16.
- Went wrong: (1) `/api/events/abc` gave a 500 from Postgres, so ids now go through `toId()` (new AC-23). (2) The sign-in rate limiter locked the tests out after 20 sign-ups. (3) A slow screen drew over the next screen after navigation; found only in the browser. (4) The signed-out menu printed "nullnullnull". (5) The first DEFENSE notes and the description experiment were written as if they had happened; replaced with TODOs, because only a real run counts. (6) Gemini 2.5 Flash thinking tokens could eat `maxOutputTokens`, so thinking is switched off.
- Changed by hand: TODO (Aleksandar): note here what you change after reading the code.
