---
name: quiz-data-schema
description: >-
  Use when defining data schemas, authoring or validating the 20 Renaissance
  multiple-choice questions, or implementing the 15-second countdown and
  scoring logic for Part 1 of the "Thời kì Phục Hưng" minigame. Do not use when
  styling UI colors/fonts/audio, building the Part 2 crossword grid, or running
  Browser Subagent QA.
---

# Quiz Data Schema & Part 1 Engine (20 Questions × 15s)

## Overview

Data contract, historical content standards, and timer/scoring state rules for **Phần 1** of the **"Thời kì Phục Hưng"** minigame: **20 multiple-choice questions** with a **15-second** countdown per question.

## When to Use

- Creating or updating TypeScript types, JSON data files, or schema validators for Part 1.
- Writing, reviewing, or balancing the 20 Renaissance questions in Vietnamese.
- Implementing the 15-second question timer, timeout lock, answer reveal, and score state.

## When NOT to Use

- **Navy/gold UI styling, `Lora` font, or Web Audio SFX:** Use `renaissance-ui-theme`.
- **Part 2 7-row `"TÁI SINH"` crossword matrix:** Use `crossword-grid-engine`.
- **Live 16:9 browser testing:** Use `presentation-stage-qa`.

## Canonical Data Schema

```ts
export interface QuizQuestion {
  id: number; // 1..20 sequential
  topic: "Nghệ thuật" | "Khoa học" | "Văn học & Triết học" | "Khám phá & Phát minh" | "Bối cảnh lịch sử";
  prompt: string; // Concise Vietnamese question (<= 140 chars recommended for 16:9)
  options: [string, string, string, string]; // Exactly 4 choices: A, B, C, D
  correctIndex: 0 | 1 | 2 | 3;
  timeLimitSec: 15; // Fixed 15s for Part 1
  explanation: string; // 1-2 sentence historical fact shown after reveal
}
```

## Execution Checklist

### 1. Dataset Completeness & Historical Accuracy
- [ ] Verify exact array length is `20` (`id` unique and sequential `1` through `20`).
- [ ] Cover core Renaissance pillars evenly across the 20 questions: origins in Italy (Florence, Medici), Humanism (*Chủ nghĩa nhân văn*), art & architecture (Leonardo da Vinci, Michelangelo, Raphael, Brunelleschi), literature & thought (Dante, Machiavelli, Shakespeare, Erasmus), science & inventions (Copernicus, Galileo, Gutenberg printing press).
- [ ] Ensure every question has **4 non-empty, distinct options** with no duplicate phrasing and exactly one unambiguously historically accurate answer (`correctIndex` in `0..3`).
- [ ] Check Vietnamese spelling, proper historical names, and diacritics (Unicode `NFC`).
- [ ] Keep `prompt` (`<= 140` chars), each option (`<= 65` chars), and `explanation` (`<= 180` chars) concise so cards never overflow a `16:9` projector slide.

### 2. 15-Second Countdown & State Integrity
- [ ] Set `timeLimitSec` to `15` for every Part 1 question; expose `TIME_PER_QUESTION = 15` as a single shared constant.
- [ ] Keep the 1-second countdown state **local** to the active quiz view/timer hook—never sync `localStorage` across the root app tree every second while modals or overlays are open.
- [ ] Clean up `setInterval` / `requestAnimationFrame` timers on question advance, pause, skip, or unmount to prevent accelerated double-ticking.
- [ ] Lock option selection immediately once an answer is clicked or `remainingSec === 0` (no double-scoring or post-timeout clicks).
- [ ] Clearly distinguish three post-question states: **Answered Correct**, **Answered Wrong**, and **Time Up (Hết giờ)**, displaying the `correctIndex` highlight and `explanation` before advancing.

### 3. Presenter Flow & Scoring Rules
- [ ] Support keyboard shortcuts (`1–4` or `A–D` to select, `Space`/`Enter` or Next button to advance, optional Pause/Resume timer for presenter commentary).
- [ ] Track `score`, `correctCount`, `streak` (optional bonus display), and `answersHistory` (`20` slots) cleanly without mutating the source question array.
- [ ] Provide a clean Part 1 summary card after Question 20 with a direct CTA to transition to **Phần 2: Giải Ô Chữ ("TÁI SINH")**.
- [ ] Add a lightweight runtime/build-time validation check (or unit check) asserting `questions.length === 20`, `options.length === 4`, `0 <= correctIndex <= 3`, and `timeLimitSec === 15`.
