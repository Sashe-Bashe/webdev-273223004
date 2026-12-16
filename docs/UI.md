# UI checklist

Checked on 2026-12-12 against a local build with seeded data (`DEMO_PASSWORD=... npm run seed`), in Chrome driven by Playwright. The screenshots are in `docs/ui/`. Re-check the live site once it is deployed (see READINESS.md).

"Modern" is not a style. It is a short list of things a user notices when they are
missing: the screen tells you what is happening, you can get through it with a keyboard,
the text is readable, and nothing jumps around while it loads.

## Layout and typography

- [x] **One spacing scale and one type scale.** Sizes come from a small set of design tokens, not from numbers typed where they were needed.
  - how I checked: every colour, space, type size and radius is a custom property in `src/web/tokens.css` (7 spaces, 6 type sizes, 3 radii); `grep -nE "[0-9]+px|#[0-9a-f]{3,6}" src/web/style.css` finds only 1px/2px/3px borders and outlines, the 44px tap size is `--tap`.
- [x] **Responsive at 380, 768 and 1280 pixels wide.** No horizontal scrollbar, no text running under another element.
  - how I checked: Playwright opened all 7 screens at each width and compared `scrollWidth` with `clientWidth`: 18 of 18 had no horizontal scroll. Screenshots `docs/ui/*-380.png`, `*-768.png`, `*-1280.png`.
- [x] **Nothing jumps while the page loads.** Images and cards reserve their space before their content arrives.
  - how I checked: lists render skeleton cards of the same `min-height: 11rem` as the real cards (`docs/ui/state-loading.png`); the app has no images.

## The four states, on every screen

A screen that only handles "it worked" is a screen that lies to the user on the day it matters.

- [x] **Loading.** Something tells the user the app is working, within about 100 ms.
  - how I checked: the API was delayed 4 s in Playwright; skeleton cards appear with the first render, before any request answers (`docs/ui/state-loading.png`). After 3 s a sentence explains that the free server may be waking up.
- [x] **Empty.** The screen says what this list is for and what to do next, instead of showing nothing.
  - how I checked: an empty events list says "No upcoming career events" with a next step (`docs/ui/state-empty.png`); My events, Clubs and Organise each have their own empty text in `src/web/app.js`.
- [x] **Error.** A sentence a person can read. Never a raw JSON body, never a stack trace, never just "Error".
  - how I checked: the API was made to answer 500; the screen shows "This could not be loaded" with the server's sentence and a "Try again" button (`docs/ui/state-error.png`). `test/api.test.js` checks no response contains a stack trace.
- [x] **Success.** The user can see that what they did took effect, without reloading the page to find out.
  - how I checked: after Register the screen shows "You're registered for this event.", the places count drops, and a toast confirms it (`docs/ui/state-success.png`).

## Keyboard and accessibility

- [x] **The main flow works with the keyboard alone.** Sign in, do the core action, sign out, without touching the mouse.
  - how I checked: a Playwright run with only Tab/Enter/typing signed in as the demo member, opened "Winter Hackathon 2026", registered, and signed out from Account.
- [x] **The focused element is visible.** A `:focus-visible` outline that is not switched off.
  - how I checked: the focused password field computed `outline: solid 3px` (`docs/ui/keyboard-focus.png`); chips show the ring on their visible label.
- [x] **Text contrast is at least 4.5:1.** Name the tool you measured with.
  - how I checked: `node scripts/contrast.mjs`, which implements the WCAG 2.1 contrast formula over the tokens: 24 of 24 text/background pairs pass in light and dark, lowest 5.18:1 (white on the accent button). Re-check two pairs in Chrome DevTools' colour picker before the defence.
- [x] **Every input has a label** a screen reader reads, not just placeholder text.
  - how I checked: every input is inside a `<label for=…>`; the app uses no placeholder text at all; tags are a `<fieldset>` with a `<legend>`.
- [x] **The page has a correct `<title>` and `lang`.**
  - how I checked: `<html lang="en">`, and every screen sets `document.title` (for example "Upcoming events · Campus Events").
- [x] **Touch targets are at least 44 pixels.**
  - how I checked: Playwright measured every visible link, button and field on the New event screen: none under 44 px (the skip link was 41 px and was fixed).

## The model feature

- [x] **It shows that it is thinking.** A model call is slow and a free service may have been asleep; a frozen button is the worst possible answer.
  - how I checked: with the request delayed 3 s, the button shows a spinner and "Thinking" and a note says it can take a few seconds (`docs/ui/model-thinking.png`).
- [x] **It shows when it failed,** and the rest of the screen still works.
  - how I checked: with no key the fallback shows "The AI suggestion is unavailable right now, so this is a basic suggestion" (`docs/ui/model-fallback.png`); with a forced 500 an error sentence says the title and tags can still be filled in by hand, and the form still saves (`docs/ui/model-failed.png`).
- [x] **The user can tell the model's suggestion from a fact.** It is labelled as a suggestion, not presented as data the app knows.
  - how I checked: the result sits in a dashed box labelled "AI suggestion, not saved" or "Basic suggestion, not saved", and only fills the form when "Use this suggestion" is pressed.

## Decisions

- [x] **Dark mode, or a written decision not to have one.**
  - what I decided and why: dark mode follows the operating system (`prefers-color-scheme` in `tokens.css`), with no toggle. It costs one block of token overrides, and a toggle would mean storing a preference for little gain. Both themes pass the contrast script.

## Evidence

![Events at 380 px](ui/events-380.png)
![Loading](ui/state-loading.png) ![Empty](ui/state-empty.png) ![Error](ui/state-error.png) ![Success](ui/state-success.png)
![Model thinking](ui/model-thinking.png) ![Model fallback](ui/model-fallback.png) ![Model failed](ui/model-failed.png)

## 16 December peer review retest

Chrome rendered three synthetic cards at each width with unbroken club names (60 characters), titles (80) and locations (120). The document widths were 365, 753 and 1280 CSS pixels in 380, 768 and 1280 pixel frames. The first two measurements exclude the vertical scrollbar. No horizontal scrolling was needed. Activating Skip to content preserved the tech filter. On the deployed home page Enter moved focus to main without routing away.
