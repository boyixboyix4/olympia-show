---
name: presentation-stage-qa
description: >-
  Use when verifying the completed "Thời kì Phục Hưng" web minigame in a live
  browser across 16:9 viewport resolutions, testing Part 1 (20×15s), Part 2
  (7-row "TÁI SINH" alignment), Web Audio API triggers, and keyboard/input
  ergonomics via Browser Subagent. Do not use while initially writing theme CSS,
  quiz JSON data, or crossword alignment algorithms.
---

# Presentation Stage QA (16:9 & Browser Subagent)

## Overview

End-to-end verification runbook for the **"Thời kì Phục Hưng"** presentation minigame using a local dev/preview server and the **Browser Subagent** at standard `16:9` projector viewports (`1920x1080` and `1280x720`).

## When to Use

- After implementing or modifying UI, Part 1 quiz logic, Part 2 crossword grid, or Web Audio SFX.
- Before declaring the presentation minigame ready for live classroom/stage delivery.
- When diagnosing layout clipping, vertical crossword misalignment, timer drift, or audio/input bugs.

## When NOT to Use

- **Authoring theme tokens or audio synth code from scratch:** Use `renaissance-ui-theme`.
- **Writing or editing the 20 quiz questions:** Use `quiz-data-schema`.
- **Computing crossword `leftOffset` / `totalColumns`:** Use `crossword-grid-engine`.

## Execution Checklist

### 1. Launch & Environment Check
- [ ] Start the app cleanly (`npm run dev` or `npm run preview` on a known `localhost:PORT`) and verify zero build/TypeScript errors before opening the browser.
- [ ] Delegate live inspection to the **`browser` subagent** (never rely solely on `curl` or static file reads to sign off on UI/layout).
- [ ] Verify zero uncaught console errors, failed network requests (`404` fonts/assets), or React hydration/runtime warnings throughout the entire session.

### 2. `16:9` Projector Viewport & Visual Audit (`1920x1080` & `1280x720`)
- [ ] Test at both **`1920x1080`** and **`1280x720`** (standard `16:9` classroom/stage projectors).
- [ ] Confirm `document.documentElement.scrollHeight <= window.innerHeight` and `scrollWidth <= window.innerWidth` on every screen (Title, Part 1 Quiz, Part 1 Summary, Part 2 Crossword, Final Victory).
- [ ] Confirm `#0B132B` navy backdrop, `#D4AF37` gold accents, and `Lora` font actually render (inspect computed `fontFamily` and `line-height >= 1.5` on Vietnamese text; verify no clipped diacritics).
- [ ] Verify every form control / input has opaque background, readable text/caret contrast, and supports `Backspace`-to-empty, multi-character replacement, and Vietnamese typing without lag.

### 3. Part 1 Flow Verification (20 Questions × 15s)
- [ ] Confirm total question count displays `1 / 20` through `20 / 20`.
- [ ] Confirm the `15s` timer counts down smoothly (`15 -> 14 -> ... -> 0`), triggers urgency styling/tick in the final `5s`, and locks options cleanly at `0s` without double-ticking.
- [ ] Test at least one **Correct Answer**, one **Wrong Answer**, and one **Timeout (`0s`)** path; verify explanation renders without overflowing the `16:9` card.
- [ ] Advance through to Question `20` (or verify end-to-end progression + transition) and confirm score tally and Part 2 transition button work cleanly.

### 4. Part 2 Crossword Verification (7 Rows → `"TÁI SINH"`)
- [ ] Inspect all **7 horizontal rows** on screen; verify via bounding-box (`getBoundingClientRect().x` / `width`) or visual screenshot that the 7 vertical keyword cells spelling **`T Á I S I N H`** align on the exact same X coordinate (`<= 1px` variance).
- [ ] Select multiple rows, verify clue display updates cleanly, test answer input/validation and presenter reveal controls, and verify revealed rows fill without shifting grid columns.
- [ ] Trigger the final **"TÁI SINH"** keyword reveal and confirm the celebratory state fits cleanly inside `16:9`.

### 5. Web Audio API & Presenter Controls Check
- [ ] Click Start / first interactive button and verify `AudioContext.state === "running"` (resumed on user gesture).
- [ ] Toggle Mute/Unmute in the Presenter HUD and confirm UI state updates immediately with zero audio errors.
- [ ] Verify keyboard navigation (`Enter`/`Space`, `A–D` or `1–4` if enabled) and Reset/Replay flow return cleanly to the initial state.
