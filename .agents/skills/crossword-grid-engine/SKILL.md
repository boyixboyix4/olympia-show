---
name: crossword-grid-engine
description: >-
  Use when designing the 7-row horizontal crossword dataset, computing column
  offsets to align the vertical keyword "TÁI SINH", or implementing crossword
  cell rendering and reveal logic for Part 2 of the "Thời kì Phục Hưng"
  minigame. Do not use when editing Part 1 quiz questions, styling theme
  colors/audio, or running Browser Subagent QA.
---

# Crossword Grid Engine (7 Rows → Vertical "TÁI SINH")

## Overview

Matrix alignment engine, dataset contract, and interactive reveal mechanics for **Phần 2** of the **"Thời kì Phục Hưng"** minigame: **7 horizontal rows** whose intersection cells align in a single straight vertical column spelling **`T Á I S I N H`**.

## When to Use

- Selecting or validating the 7 horizontal Renaissance clue/answer pairs.
- Computing `leftOffset` and `totalColumns` so the vertical keyword column aligns strictly across all 7 rows.
- Implementing row selection, clue display, answer checking, row reveal, and final `"TÁI SINH"` keyword reveal.

## When NOT to Use

- **Part 1 20-question quiz data & 15s timer:** Use `quiz-data-schema`.
- **Colors (`#0B132B` / `#D4AF37`), `Lora` font, or Web Audio SFX:** Use `renaissance-ui-theme`.
- **Live 16:9 viewport & alignment QA:** Use `presentation-stage-qa`.

## Vertical Keyword Specification

The vertical keyword **"TÁI SINH"** has **7 letters** corresponding strictly to **Rows 1–7**:

| Row | Target Key Letter | Note |
| :---: | :---: | :--- |
| 1 | `T` | First word: **TÁI** |
| 2 | `Á` | Must display `Á` (or match normalized `A` on keyboard input while rendering `Á`) |
| 3 | `I` | End of **TÁI** |
| 4 | `S` | Second word: **SINH** (consider subtle vertical gap/divider above row 4 without breaking column alignment) |
| 5 | `I` | |
| 6 | `N` | |
| 7 | `H` | End of **SINH** |

## Column Alignment Algorithm

Given 7 rows, each with `letters` (normalized uppercase string without spaces, e.g. `"GUTENBERG"`) and `keyIndex` (`0`-based index inside `letters` matching the target row letter):

```ts
const maxLeft = Math.max(...rows.map((r) => r.keyIndex));
const rowsWithOffset = rows.map((r) => ({
  ...r,
  leftOffset: maxLeft - r.keyIndex, // Empty spacer cells before letter[0]
}));
const totalColumns = Math.max(
  ...rowsWithOffset.map((r) => r.leftOffset + r.letters.length)
);
```

All 7 rows are rendered inside a single CSS Grid with `grid-template-columns: auto repeat(${totalColumns}, var(--cell-size))` (row number badge + `totalColumns` fixed square cells), guaranteeing that column index `maxLeft` forms an exact vertical line for `"TÁI SINH"`.

## Execution Checklist

### 1. 7-Row Data Integrity
- [ ] Define exactly **7** horizontal rows (`rowNumber: 1..7`), each with `clue`, `answerDisplay` (readable form with spaces/diacritics), `letters` (exact grid characters), `keyIndex`, and `fact` (optional brief historical note).
- [ ] Verify programmatically that `rows[i].letters[rows[i].keyIndex]` matches the exact `i`-th character of `"TÁISINH"` (`["T", "Á", "I", "S", "I", "N", "H"]`) — or explicitly document if `Á` is rendered via `displayChar` when intersected with unaccented `A`.
- [ ] Keep every `letters.length` reasonable (ideally `5–13` characters) and `totalColumns <= 16` so the entire 7-row grid plus clue panel fits comfortably in `16:9` without shrinking cells below readable size.
- [ ] Ensure every clue is historically accurate to the Renaissance and unambiguous.

### 2. Grid Alignment & Visual Highlighting
- [ ] Render the matrix using fixed equal cell dimensions (`--cell-size`) and `leftOffset` empty spacers so the vertical keyword column (`col === maxLeft`) never shifts by even `1px` between rows.
- [ ] Visually distinguish the vertical `"TÁI SINH"` column with a `#D4AF37` gold frame/glow so audiences immediately recognize the vertical mystery word.
- [ ] Add a subtle row spacing separator or word-break badge between Row 3 (`I`) and Row 4 (`S`) to signify **"TÁI | SINH"** without misaligning the column.

### 3. Presenter & Player Interaction
- [ ] Allow the presenter/team to click any unrevealed row `1–7` to highlight it and display its horizontal clue clearly.
- [ ] Support both **interactive typing** (if players type an answer, use an opaque `#FFFFFF`/`#0F172A` input with `NFC` + accent-tolerant comparison as configured) and **one-click Presenter Reveal / Wrong Mark** for fast classroom pacing.
- [ ] Ensure numeric or single-character cell inputs never clamp on empty `""` during `Backspace` (permit empty draft state cleanly).
- [ ] Provide a dedicated **"Mở Từ Khóa: TÁI SINH"** (Reveal Keyword) control that animates/highlights all 7 vertical letters and displays the thematic synthesis message about the Renaissance (*Sự tái sinh của tri thức, nghệ thuật và giá trị con người*).
