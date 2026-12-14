---
name: renaissance-ui-theme
description: >-
  Use when designing, styling, or implementing visual themes, typography, 16:9
  stage layouts, UI components, or Web Audio API sound effects for the
  "Thời kì Phục Hưng" presentation minigame. Do not use when authoring Part 1
  quiz data schemas, calculating Part 2 crossword grid alignments, or running
  end-to-end Browser Subagent QA.
---

# Renaissance UI Theme & Audio Stage

## Overview

Design system and audio-visual stage specification for the **"Thời kì Phục Hưng"** presentation minigame: deep navy (`#0B132B`) and antique gold (`#D4AF37`) aesthetic, `Lora` serif typography with crisp Vietnamese diacritics, zero-scroll `16:9` projection framing, and dependency-free Web Audio API sound effects.

## When to Use

- Defining CSS tokens, Tailwind theme variables, surfaces, borders, or contrast rules.
- Configuring `Lora` typography, Vietnamese diacritic spacing, or projector-scale sizing.
- Building the `16:9` presenter stage shell, header HUD, transitions, or opaque controls.
- Implementing the Web Audio API synthesizer module (countdown tick, correct/wrong SFX, reveal fanfare, mute toggle).

## When NOT to Use

- **Part 1 quiz data & 15s state rules:** Use `quiz-data-schema`.
- **Part 2 crossword offset math & 7-row matrix:** Use `crossword-grid-engine`.
- **Live 16:9 viewport & flow verification:** Use `presentation-stage-qa`.

## Design Tokens

| Token | Value | Usage |
| :--- | :--- | :--- |
| `--bg-stage` | `#0B132B` | Primary projector backdrop (Midnight Navy) |
| `--bg-surface` | `#1C2541` | Card / question / crossword panel surface |
| `--bg-elevated` | `#253256` | Hover / active option card surface |
| `--accent-gold` | `#D4AF37` | Borders, highlights, keyword column, active states |
| `--accent-gold-soft` | `#F3E5AB` | Secondary gold labels, subtle dividers |
| `--text-primary` | `#F8F5EC` | Main parchment-white copy on dark navy |
| `--text-muted` | `#CBD5E1` | Helper text, question index, subtitles |
| `--state-correct` | `#15803D` / `#4ADE80` | Correct answer fill / bright highlight |
| `--state-wrong` | `#991B1B` / `#F87171` | Wrong or timed-out feedback |

## Execution Checklist

### 1. Color Palette & Contrast Compliance
- [ ] Enforce `#0B132B` as the primary stage background and `#D4AF37` as the signature accent across borders, badges, active timers, and title ornaments.
- [ ] Verify contrast ratio `>= 4.5:1` for body text (`#F8F5EC` on `#0B132B` / `#1C2541`) and dark text (`#0B132B`) whenever placed on solid `#D4AF37` buttons/cells.
- [ ] Apply subtle Renaissance framing (double hairline gold border or corner filigree CSS) without reducing readable content area.

### 2. Typography (`Lora`) & Vietnamese Readability
- [ ] Load `Lora` (weights `400`, `600`, `700`, italic `400`/`600`) with `vietnamese` subset (Google Fonts or local `.woff2` fallback to `Georgia, serif`).
- [ ] Set `line-height >= 1.5` on all Vietnamese prose, quiz prompts, answer options, and crossword clues so stacked diacritics (`ế`, `ộ`, `ử`, `ậ`) never clip.
- [ ] Enforce projector-ready scale (`clamp(...)` or `16:9` root scaling) so body/option text stays comfortably readable from the back of a classroom/auditorium.

### 3. `16:9` Presentation Stage & Opaque Controls
- [ ] Lock the main stage inside a centered `16:9` frame (`aspect-ratio: 16 / 9`, bounded by `100vw` / `100dvh`) with `overflow: hidden` on the outer viewport so no scrollbars appear during presentation.
- [ ] Style every `<input>`, `<select>`, and `<textarea>` (e.g., team name, host jump-to-question, crossword letter input) with explicit opaque background (`#FFFFFF`), crisp text (`#0F172A`), explicit `caret-color`, `opacity: 1`, and readable `::selection` (plus a dedicated `.dark-control` override if dark inputs are used intentionally).
- [ ] Include a minimal Presenter HUD (Part 1 / Part 2 switcher, sound mute toggle, fullscreen toggle, score/progress indicator) tucked neatly into the header bar.

### 4. Web Audio API Sound Engine
- [ ] Implement a dedicated `audioEngine` module using native `AudioContext` (oscillators + gain envelopes) with zero external audio file dependencies that could 404 offline.
- [ ] Unlock/resume `AudioContext` cleanly on the presenter's first user gesture (`click` or `keydown`) to satisfy browser autoplay policies.
- [ ] Implement distinct, balanced sound cues:
  - [ ] `playTick(urgent?: boolean)`: subtle wooden/clock tick during the `15s` countdown, sharper pitch in the last `5s`.
  - [ ] `playCorrect()`: warm major-triad chime on correct quiz answer or crossword row solve.
  - [ ] `playWrong()`: soft low dissonant tone on wrong answer or timeout.
  - [ ] `playReveal()`: resonant harp/chord sweep when revealing a crossword row or the `"TÁI SINH"` vertical keyword.
  - [ ] `playVictory()`: celebratory Renaissance cadence on quiz/game completion.
- [ ] Provide a persistent Mute/Unmute toggle in the Presenter HUD that immediately zeroes master `GainNode` volume and wraps audio calls in `try/catch` for headless/restricted environments.
