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

[Artem’s Campus Events review](https://github.com/IceCrqme/webdev-273223019/blob/e0cc9f4dc2ea01fc8ce811256324bff94f9cf9b4/REVIEW.md) uses the IDs below. The response covers specific regression cases, including independent checks of the six items Artem marked unsure. The original evidence for those six was incomplete.

[Failing CI run](https://github.com/Sashe-Bashe/webdev-273223004/actions/runs/49846145392) · [Passing CI run](https://github.com/Sashe-Bashe/webdev-273223004/actions/runs/49846927261)

Each test was committed before its fix. The first run failed all ten new cases. After the fixes, the test, coverage, spec and MCP jobs passed. The test job also built the Docker image.

| ID | Response | Regression test | Fix |
|---|---|---|---|
| R1 | Rejected logins now run one password derivation for both unknown users and wrong passwords. The test counts operations, without claiming identical elapsed times. | [ce71379](https://github.com/Sashe-Bashe/webdev-273223004/commit/ce71379fb8bb138112132042978641d02ea4d156) | [d0599fc](https://github.com/Sashe-Bashe/webdev-273223004/commit/d0599fc232368942830889e6e787b535f05c190e) |
| R2 | Registration checks the start time after obtaining the row lock. At the exact start it returns 409 and leaves no booking. | [01a3e53](https://github.com/Sashe-Bashe/webdev-273223004/commit/01a3e53eff3459b81cae2538fcddac8e1c9a82ae) | [9a4a99a](https://github.com/Sashe-Bashe/webdev-273223004/commit/9a4a99a2eecc03c9461cc07cd36dbcf3f65e9bdf) |
| R3 | Both departures lock the same club before checking membership. One organiser remains in the concurrent test. | [1eafa9a](https://github.com/Sashe-Bashe/webdev-273223004/commit/1eafa9a4542366633483761696ebb89eb5032681) | [a64c936](https://github.com/Sashe-Bashe/webdev-273223004/commit/a64c93602d65cb014bf16e5b938f3b284113ddd6) |
| R4 | Adopted a read-only policy for edits after the start. Moving a started event into the future now returns 409. | [4c2e1bd](https://github.com/Sashe-Bashe/webdev-273223004/commit/4c2e1bd4f6ba6f03bfe511b078d6fe87400291e8) | [87936b1](https://github.com/Sashe-Bashe/webdev-273223004/commit/87936b17862f492c5c53c7e4cb8ae5af4180b4ba) |
| R5 | Structured text, nested tags and boolean capacity are rejected. Numeric route IDs still work. | [82679a2](https://github.com/Sashe-Bashe/webdev-273223004/commit/82679a255814998f2269560427ba1d73f71e9fee) | [57fda30](https://github.com/Sashe-Bashe/webdev-273223004/commit/57fda3001353322cffb3b12a2e43cea9ce791e7f) |
| R6 | Origin checks run before JSON parsing and session lookup. A refused origin with invalid JSON returns 403. | [84f4a92](https://github.com/Sashe-Bashe/webdev-273223004/commit/84f4a926deaac8c869875bb9a06d432f9cabffad) | [3bdf327](https://github.com/Sashe-Bashe/webdev-273223004/commit/3bdf32736e7baad41fa143fd06b7b71b1484fdad) |
| R7 | Skip activation focuses main and preserves the current filter. Chrome retained the Events page on keyboard activation. | [ef541f0](https://github.com/Sashe-Bashe/webdev-273223004/commit/ef541f072e4d20673259b128d4b302f692b2b0ea) | [a1de6d7](https://github.com/Sashe-Bashe/webdev-273223004/commit/a1de6d7ee1525f6a9c3b405d880d4741c701cfed) |
| R8 | Cards shrink and long metadata wraps. In Chrome, three synthetic cards with 80-character titles, 60-character club names and 120-character locations produced document widths of 365, 753 and 1280 px in 380, 768 and 1280 px frames. No horizontal overflow. | [f79ffc4](https://github.com/Sashe-Bashe/webdev-273223004/commit/f79ffc4a48f79845b6f3562201635018533fec86) | [b6c752c](https://github.com/Sashe-Bashe/webdev-273223004/commit/b6c752c5c0f158b1a39b83d376206edeafd6c142) |
| R9 | A malformed cookie value is ignored independently. An invalid session yields 401 on /api/me and health stays available. | [8f03b42](https://github.com/Sashe-Bashe/webdev-273223004/commit/8f03b42f430c5ba09e914e1bd3c3e74e8ad83fe0) | [54084a4](https://github.com/Sashe-Bashe/webdev-273223004/commit/54084a412357e26dd7ca25588cbf55fd984407e5) |
| R10 | Account and initial session creation share one transaction. A simulated session failure rolls back the account and the same email succeeds on retry. | [cc38d61](https://github.com/Sashe-Bashe/webdev-273223004/commit/cc38d61803cd8242f3b943b5d2486816e359e0f3) | [7e1a65b](https://github.com/Sashe-Bashe/webdev-273223004/commit/7e1a65b6bddd3c52df912e6417c3275cdc3b64db) |
