# CCNA 200-301 Study System

A personal, offline-first study system for the **Cisco CCNA 200-301 v1.1** exam, built
from **Jeremy's IT Lab – Free CCNA 200-301 Complete Course**
([playlist](https://www.youtube.com/playlist?list=PLxbwE86jKRgMpuZuLBivzlM8s2Dk5lXBQ)).

- Plain HTML, CSS and JavaScript. No frameworks, no CDN, no build step.
- Open `index.html` by double-clicking it (`file://`) or host it on GitHub Pages.
- Progress is saved in your browser (`localStorage`, keys start with `ccna:`).
  Use **Export / Import progress** to back it up or move it between laptop and phone.

| Setting | Value |
|---|---|
| Target exam date | 2026-12-25 |
| Study time | 90 min on weekdays, 2 h on weekends |
| Repo visibility | private |

## Folder layout

| Path | What it holds |
|---|---|
| `index.html` | Dashboard: countdown, streak, confidence, domain readiness, all 53 exam objectives linked to Jeremy's videos & chapters |
| `assets/style.css` | Shared design system (dark mode by default, light toggle, print styles) |
| `assets/app.js` | Shared components and progress logic (`window.CCNA`) |
| `assets/dashboard.js` | Dashboard objective list, filters, confidence ratings |
| `assets/note.js` | Glossary auto-linking on note pages (first mention of each term → its home note) |
| `assets/analytics.js` | Strengths & weaknesses report (`tools/analytics.html`) and dashboard summary |
| `assets/mock-exam.js` | Timed mock exam (`tools/mock-exam.html`): domain-weighted question draw, no going back, per-domain results and review |
| `notes/` | Deep-dive revision notes per topic (`ospf.html`, …) |
| `lessons/` | One HTML page per video (`dayXX-<slug>.html`) — optional, for later |
| `data/` | `course-map.json` (126 videos + 1,810 chapters), `blueprint.json` (exam objectives → videos), `notes/*.json`, `glossary.json`, `practice-log.json`, generated `bundle.js` |
| `tools/` | Analytics, quiz, mock exam, flashcards, subnet practice, cheat sheet, revision plan |
| `labs/` | Mini-lab instructions (`<key>-mini-lab.md`, generated from the note JSON) and your Packet Tracer `.pkt` files |
| `transcripts/` | **Private, git-ignored.** Raw transcripts used to write lessons |
| `scripts/` | Python helpers: course map, transcript fetch, bundle build |
| `.github/copilot-instructions.md` | Always-on rules for Copilot in this repo |
| `.github/prompts/` | Reusable prompt files (lesson, review, weak topics, mock exam, verify) |

## Why `data/bundle.js` and not `fetch()`?

Browsers block `fetch()` of local JSON files on `file://`. So `scripts/build_bundle.py`
merges all data files into one script:

```js
window.CCNA_DATA = { version: 3, generated: "…", courseMap: [ … ], blueprint: { … }, notes: { "ospf": { … } },
                     lessons: { … }, glossary: [ … ], practiceLog: [ … ], referencedBy: { … } };
```

Every page loads `data/bundle.js` and then `assets/app.js`. Lesson keys are
`dayXX` or `dayXX-pY` (for multi-part videos); note keys are topic names (`ospf`).

## Revision workflow (current)

1. Open `index.html`. Set the filter to **🔥 My hard topics** or **😟 Weak or shaky**.
2. Open the topic's **📘 deep-dive note** and read it. Do the "Try it yourself" calculations and the **Mini lab**.
3. Run the **Keyword drill** until every card is in box 3+; re-drill "❌ Only my misses".
4. Rate each objective on the dashboard: 😟 Weak / 🤔 Shaky / ✅ Confident.
5. For anything not ✅: open the objective's **chapters** — each link jumps to the exact minute in Jeremy's video.
6. Answer the note's practice and **Read the output** questions (original exam-style, not dumps).
7. Log every question you miss in licensed practice exams (Boson, Cisco Press, Cisco U) in the note's
   **External Practice Bank** — reference + your own reflection only.
8. Check **📊 Analytics** (`tools/analytics.html`): weakest objectives, overconfident ratings, trend. Study the weakest first.

## Daily workflow (per-video lessons, optional)

1. Watch the next video in the playlist.
2. `python scripts/fetch_transcript.py <day>` → saves to `transcripts/` (never committed).
3. In Copilot Chat, run the `/ccna-lesson` prompt with the day number.
4. Open the new lesson page, do the quiz, flip the flashcards, tick the self-check.
5. Commit the lesson page and JSON (not the transcript).

## Component reference (for lesson authors)

| Class / attribute | Use |
|---|---|
| `.box-memorize` `.box-tip` `.box-trap` `.box-analogy` `.box-verify` | Callout boxes (green / yellow / red / blue / grey) |
| `.badge-d1` … `.badge-d6`, `data-badges="D1 D3"` | Domain badges |
| `.tag-from-video` `.tag-agent-practice` | Question source labels |
| `.cli-block` (+ `data-title`) wrapping `<pre>` | Cisco console. Prompts such as `R1#` are highlighted; Copy copies the commands only |
| `.stepper` with `svg [data-step="1 2"]` and `ol.stepper-steps > li` | Next / Back packet-flow walk-through |
| `.flashcard > .flashcard-inner > .flashcard-front + .flashcard-back` | Click-to-flip card |
| `.quiz-item` (`data-answer="B"`, `data-type="single\|multi"`) | Multiple-choice question with instant feedback |
| `[data-quiz]` | Container that shows a live score |
| `.calc-block` with `input[data-answer="a\|b"]` + `details.calc-solution` | "Try it yourself" calculation |
| `table.subnet-map[data-base="10.0.0.0/24"][data-new-prefix="26"]` | Auto-generated subnet table |
| `.binary-grid[data-octets="192.168.1.130"][data-prefix="26"]` | 8-bit octet grids |
| `.compare-table` | Zebra-striped comparison table |
| `.progress-ring[data-value="72"][data-label="Ready"]` | Circular progress |
| `nav.section-nav` | Sticky table of contents built from `h2` headings |
| `ul.self-check` | "I can…" checkboxes saved to `ccna:selfcheck` |
| `button[data-mark-complete]` | Marks `<body data-lesson="dayXX">` as done |
| `[data-render="questions\|flashcards\|selfcheck"]` | Render from `window.CCNA_DATA` |
| `[data-render="commands\|memorize\|verify"]` on `<tbody>` / `<ul>` | Note tables from the note JSON |
| `[data-render="questions"][data-format="read-output"]` | Exhibit questions (CLI output shown above the question) |
| `.keyword-drill[data-render="keywords"]` | Keyword drill: term→meaning, reverse, numbers, fill-the-blank, type-the-command (IOS abbreviations accepted). Knew/Didn't → Leitner boxes; "Only my misses"; keys Space / 1 / 2 |
| `.box-confuse[data-render="confusables"]` | ⚠️ Don't mix these up (orange, icon + label): fact vs look-alike from another objective |
| `.mini-lab` + `.topology` SVG + `[data-render="lab"]` | Packet Tracer mini lab: addressing, tasks, per-device solution, verification, break-fix, saved checklist |
| `.binary-walk[data-ip][data-prefix][data-tasks]` | 6-step binary walkthrough (count bits → place values → AND/invert → decimal → shortcut → both methods agree), auto-generated |
| `.box-prereq[data-render="prerequisites"]` | 📚 Prerequisites at the top of a note |
| `.box-teachback` | 🗣️ "Explain it in 3 sentences" + hidden model answer |
| `.flowchart` | Container for a troubleshooting flowchart SVG |
| `[data-render="practice-log"][data-objectives]` | External Practice Bank: error log form + table (no question text, no dumps) |
| `[data-render="referenced-by"]` | ↩ Notes that link to / mention this note's terms (computed by `build_bundle.py`) |
| `[data-render="videos\|video-quizzes"][data-objectives]` | Jeremy's videos with chapter links / his in-video quiz chapters |
| `a.glossary-link` | Added automatically by `note.js` from `data/glossary.json` |
| `#analytics-summary`, `#analytics-page` | Analytics summary (dashboard) and full report (`tools/analytics.html`) |
| Missing data | Every `data-render` block shows "⚠️ Data not loaded. Run build_bundle.py" |
| `details.collapsible`, `[data-expand-all]`, `[data-collapse-all]` | Collapsible sections |
| `[data-export]`, `[data-import]` | Progress backup buttons |

## Progress storage

| Key | Contents |
|---|---|
| `ccna:lessons` | `{ "day01": { status, started, updated, completed } }` |
| `ccna:selfcheck` | `{ "day01": { "0": "2026-11-05" } }` |
| `ccna:quiz-history` | Every answer: `qid, day, part, objective, domain, topic, source, correct, selected, mode, date, ts` (feeds analytics; mock exam answers use `mode: "mock"`) |
| `ccna:flashcards` | Per-card Leitner state `{ box 1–5, due, last, knew, missed }` (keyword-drill ids are `<note>:<id>`) |
| `ccna:streak` | `{ days: [ "YYYY-MM-DD" ], best }` |
| `ccna:objectives` | `{ "3.4": { level: "weak\|shaky\|confident", updated } }` |
| `ccna:labs` | `{ "ospf": { tasks: { "0": date }, breakfix: { "2": date } } }` |
| `ccna:practice-log` | External Practice Bank entries added in the browser (Download button → `data/practice-log.json`) |
| `ccna:mock-exams` | Finished mock exams (last 50): `date, ts, mode, total, correct, pct, durationSec, timeUp, byDomain, items[{id, sel, ok}]` |
| `ccna:mock-current` | The mock exam in progress: `mode, ids, answers, idx, startedAt, endsAt` (not exported) |
| `ccna:theme` | `dark` or `light` (not exported) |

## Setup

```powershell
python -m venv .venv
.venv\Scripts\python -m pip install -r requirements.txt
.venv\Scripts\python scripts\build_course_map.py   # playlist + chapters (cached in .cache/)
.venv\Scripts\python scripts\build_bundle.py       # validate data + write data/bundle.js
```

`build_bundle.py` checks every objective's video keys and chapter filters, note/question schema
(keywords, confusables, lab, prerequisites, exhibits), duplicate question IDs and answer letters, glossary and
practice-log entries, **every relative link and #anchor** in the HTML pages, and **file encoding** (UTF-8 without
BOM, no mojibake, `<meta charset="utf-8">`). It refuses to write the bundle if anything is wrong. It also writes
`labs/<key>-mini-lab.md` from each note's `lab` data.

### Encoding (Windows)

All files are UTF-8 without BOM. If dashes and emoji show up as garbled accented letters, you are viewing a UTF-8 file as ANSI —
e.g. Windows PowerShell 5.1 `Get-Content` without `-Encoding utf8`. Open files in VS Code, and never write repo
files with PowerShell 5.1 `Set-Content` / `Out-File` / `>`; use the editor or Python with `encoding="utf-8"`.

### Testing tip

The repo lives in OneDrive. If pages load slowly in automated browser tests, copy the repo to a local folder
first (e.g. `robocopy . %TEMP%\ccna-test /MIR /XD .git .venv .cache`) and test there.
