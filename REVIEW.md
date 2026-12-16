# Peer review of Club Events

Prepared for Aleksandar Dimitrov Moev (273223004) · 16 December 2026  
Project by Artem Vieshkin (273223019) · [Reviewed revision](https://github.com/IceCrqme/webdev-273223019/tree/e0cc9f4dc2ea01fc8ce811256324bff94f9cf9b4)

## Overall assessment

The strongest part of Club Events is that students get the same registration rules through the website and MCP. The organizer dashboard also keeps generated descriptions editable and lets organizers continue when the model is unavailable. Before presenting, I would fix the upcoming list first. A student can see an event with places available, press Register and be told it has already started. One change to how the app handles dates should address both R1 and R2.

## Scope and evidence

Codex reviewed the source and ran the existing suite in a disposable checkout with Node 24.24.0 and local SQLite. The legacy backend checks and 159 Mocha tests passed. Two additional date cases used synthetic records. A separate copy of the frontend test simulated a delayed model response. No changes were pushed. Live deployment, real Google and Gemini calls, and screen reader behavior were outside this review.

## Findings and verdicts

| ID | Finding | Priority | Verdict | Evidence and recommendation |
|---|---|---|---|---|
| R1 | A past event still appears as upcoming (AC-4) | High | Confirmed | At 15:13 UTC on 16 December, the list included an event starting at midnight UTC that day. Registration returned EVENT_PAST. Compare instants consistently in both paths. |
| R2 | Events with different time offsets appear in the wrong order | Medium | Confirmed | The list put 10:00 UTC before 11:00 at UTC+02, which is 09:00 UTC. Sort by the normalized instant. |
| R3 | A delayed AI suggestion can land in the wrong draft (AC-9, UI) | Medium | Confirmed | After the title changed, the old response populated the empty description. Discard outdated responses and offer regeneration. No automatic publication was observed. |
| R4 | Seeing another organizer’s event implies permission to edit it (authorization, AC-5 and AC-8) | None | False positive | Reading is intentional. The ownership test passed, with 403 for both update and delete. The UI only renders actions for the owner. Keep this regression test. |
| R5 | The acceptance table omits existing test evidence | Low | Confirmed | SPEC.md lines 109–134 leave AC-1, AC-5, AC-8 and AC-20 through AC-25 empty. Link the tests below and record a Codespaces startup check for AC-1. |

## How to verify the changes

**R1 and R2.** The dashboard sends ISO dates via `public/organizer.js:237`. The service preserves the string, then compares it with SQLite CURRENT_TIMESTAMP and orders by the original text at `src/services/eventService.js:67–84`. An ISO date uses a T where SQLite uses a space. For the same calendar day, that separator can decide the comparison before the hour is considered. Registration instead compares JavaScript dates at lines 254–256.

1. With the clock fixed at 2026-12-16 15:13 UTC, create an event at 2026-12-16T00:00:00.000Z. Verify it is absent from both the HTTP list and MCP list_events. Include a case exactly at the start time.
2. Create events at 2099-01-01T10:00:00Z and 2099-01-01T11:00:00+02:00. Expect the second event first. Normalize existing and new dates to one UTC representation, define how timezone-free input is interpreted, and use the same strict future comparison everywhere.

**R3.** In the pending-response test at `test/frontend.test.js:767–788`, start generation for Community Garden Day. Change the title to Robotics Night before resolving the promise. After awaiting generation, the expected empty description instead contained “A generated description.” The handler at `public/organizer.js:297–351` checks the current description but does not check whether the original draft is still active. Track the draft, title and keywords across the request. Repeat with an unchanged draft to ensure valid suggestions still work.

**R4.** See `test/eventManagement.test.js:262–282` and `public/organizer.js:126–142`. The ownership checks are worth demonstrating with two organizers.

**R5.** Link `test/eventManagement.test.js` and `test/frontend.test.js:663` for organizer behavior and `test/eventRegistration.test.js:90–193` for AC-20 through AC-25. Update the older 116-test statement in SPEC.md or label it as historical.

## MCP and model checks

All seven project tool tests passed. The three tools in `mcp-server/projectTools.js:35–79` delegate listing, details and registration to the event service. This reuse also carries R1 and R2 into MCP. The model tests cover provider failure, deterministic fallback and manual editing. R3 concerns the UI after a successful response.

## Precision per pass

One Codex review produced five candidates. Four were confirmed and one was a false positive, giving 4/5 (80%) at the finding level. R1 and R2 share a root cause. The local verification was part of the same review. No independent second agent result is available.

## What no agent found

An independent human pass remains open. A useful check is to navigate to Edit using only the keyboard and see whether focus reaches the populated form and returns after cancellation. No manual result is claimed.

## Replies to the review of my project

[Artem’s Campus Events review](https://github.com/IceCrqme/webdev-273223019/blob/e0cc9f4dc2ea01fc8ce811256324bff94f9cf9b4/REVIEW.md) uses its own numbering below. These are preliminary replies. No fixes or CI results are claimed.

- **R1 and R10** — Request the original login observations and reproduce the sign-up failure locally. Verify whether the account persists after session creation fails and whether normal sign-in recovers it.
- **R2** — In src/services/registrations.js the default time is captured before waiting for the event lock. Agree on the cutoff in AC-9 and test a request spanning the start time.
- **R3–R6 and R9** — Request the missing evidence for organizer departures, past edits, input types, middleware ordering and cookie handling. Keep these open until each has a reproducible result or evidence for a dispute.
- **R7** — The skip link targets a main element with tabindex="-1". Confirm actual focus movement with Tab and Enter before deciding.
- **R8** — Prioritize the reported overflow. Repeat at 380, 768 and 1280 CSS pixels with long content and verify the document width stays within the viewport. Record before and after results.
