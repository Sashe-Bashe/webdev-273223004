# Agent log

One entry per agent session, newest at the bottom. Be honest: what went wrong is the useful part.

## 2026-12-12 · Exercise 1: MCP server
- Goal: a stdio MCP server with no SDK that passes `mcp-server/check.mjs` 12/12.
- Delegated: the protocol loop (`mcp-server/server.js`) and the tool table (`mcp-server/tools.js`) to Claude, from the exercise page and `messages.jsonl`.
- Checkpoints: read the generated `handle()` switch before running it; ran the self-check; ran one manual session and pasted it into the README.
- Went wrong: the first schema hard-coded `maximum: 12` from the exercise page, but `lectures.json` only has 10 lectures, so lecture 11 was "valid" by schema and still an error. Changed it to `lectures.length`.
- Changed by hand: nothing yet. The description experiment still has to be run in Gemini CLI.
