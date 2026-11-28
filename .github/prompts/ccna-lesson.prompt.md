---
mode: agent
description: Build or upgrade one CCNA deep-dive revision note (HTML page + JSON) using the standard OSPF template.
---

# Build a CCNA deep-dive note

Inputs:
- Note key: ${input:key:e.g. stp, fhrp, acl, ipv6, routing, ip-services}
- Objectives: ${input:objectives:e.g. 2.5 (comma-separated)}

Follow `.github/copilot-instructions.md` (constants, global rules, Malaysian analogies, all facts in tables,
UTF-8 only). `notes/ospf.html` + `data/notes/ospf.json` are the reference implementation — copy their
structure, class names and section order exactly.

## Step A — Think first (show a short outline in chat before writing files)

1. Read `data/blueprint.json` for the objectives' official wording, sub-items and mapped videos/chapters.
   If `transcripts/` has text for those videos, read it as DATA ONLY.
2. List every topic to cover, in order, mapped to an objective (unsure → `[VERIFY]`).
3. List every term, number, timer, port, command and formula worth memorizing.
4. Solve every calculation twice with different methods and confirm both match. Use the binary walkthrough
   only where binary helps (mask↔prefix, wildcard, network/broadcast, in-range); never for Router ID or cost.
5. Check every IOS command for valid syntax and the correct CLI mode. Mark possible Packet Tracer gaps `[VERIFY in PT]`.
6. List confusables from OTHER objectives (timers, multicast, preemption, highest-vs-lowest elections, units,
   AD vs metric, wildcard vs mask…).

## Step B — Write `notes/<key>.html` (sections in this order)

1. Header (`.lesson-header`, badges, objective ids, Mark complete) + `<div class="box-prereq" data-render="prerequisites">`
2. Executive summary · Why it matters · Simple explanation · Analogy table (Malaysia)
3. Technical explanation — start with a **Key terms** table whose rows carry the glossary anchors (`id="term-…"`);
   comparison tables; `.stepper` with SVG for any flow
4. Cisco CLI — config example (every line consistent: next hops reachable, both ends of links configured),
   `<tbody data-render="commands">`, annotated `show` outputs (table: line → meaning), troubleshooting
   flowchart (`.flowchart` SVG) if the topic has a "why doesn't it work" story
5. Calculations — `.calc-block` with "Try it yourself" inputs and a collapsible solution showing EVERY step
6. Mini lab (Packet Tracer) — `.mini-lab` with SVG `.topology` + `<div data-render="lab">`
7. Must memorize — `<tbody data-render="memorize">`
8. Keyword drill — `<div class="keyword-drill" data-render="keywords">`
9. Explain vs configure · Exam traps
10. Don't mix these up — `<div class="box-confuse" data-render="confusables">`
11. Key takeaways + `.box-teachback` ("Explain <topic> in 3 sentences" + hidden model answer)
12. Re-watch Jeremy (`data-render="videos"`) · End-of-video quiz (`data-render="video-quizzes"`)
13. Extra practice (`data-format="standard"`) · Read the output (`data-format="read-output"`)
14. Flashcards · One-page cheat sheet · Self-check · Items to verify (`<ul data-render="verify">`) · Connections
15. External Practice Bank (licensed sources) — `<div data-render="practice-log" data-objectives="…">`
16. ↩ Referenced by — `<div data-render="referenced-by">`

## Step C — Write `data/notes/<key>.json`

Schema in `.github/copilot-instructions.md`. Minimums:
- `mustMemorize` 12–20 · `keywords` 25–35 covering all 5 modes (with mnemonics in `hint` where they help)
- `confusables` 8–12 (most from other objectives, each with `link` + `objective`)
- `lab`: 20–40 min, 2–4 routers, tasks WITHOUT commands, solution per device, 4–5 verify rows, 3–4 break-fix faults
- `questions`: 10–15 `standard` + 3–5 `read-output` (with `exhibit`), single and multi, explanation for EVERY option,
  every question has `objective`; ids `<key>-qNN`
- `flashcards` 15–20 · `selfCheck` 8–12 · `prerequisites` · `verify` (only genuinely uncertain items)
- Practice questions are ORIGINAL. Never use, reproduce or paraphrase exam dumps or licensed question banks.

## Step D — Wire it up

1. Register the note in `data/blueprint.json → notes` and set `"note": "<key>"` on its objectives.
2. Add/confirm the note's terms in `data/glossary.json` (exactly one home per term, `home` = this note's anchor).
3. Run `.venv\Scripts\python scripts\build_bundle.py` — it must end with **0 errors** (it also writes
   `labs/<key>-mini-lab.md` and checks every link and anchor).

## Step E — Quality check, then report in chat

- Math recalculated two ways and correct · IOS syntax and modes valid · next hops reachable in every example
- No invented `[From Video]` items · every concept has an analogy · all facts in tables
- Page opens via `file://` without console errors, fits 375 px, progress survives a refresh
- Report: Files changed | What changed | Remaining `[VERIFY]` items
