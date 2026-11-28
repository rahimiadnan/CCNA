"""Validate data files and merge them into data/bundle.js (window.CCNA_DATA).

Usage:
    python scripts/build_bundle.py

Inputs:
    data/course-map.json    all playlist videos (+ chapters)
    data/blueprint.json     exam objectives -> videos / chapter filters, notes registry
    data/notes/*.json       deep-dive revision notes (one per topic)
    data/day*.json          per-video lesson data (optional)
    data/glossary.json      one home anchor per term (auto-linked on note pages)
    data/practice-log.json  error log of licensed practice questions (references + reflection only)

Checks (any ERROR = exit 1, bundle not written):
    * text files are UTF-8 without BOM, no mojibake; every HTML page has <meta charset="utf-8">
    * schema of notes/lessons (incl. keywords, confusables, lab, prerequisites, exhibits)
    * blueprint video keys / chapter regexes, unique question & keyword ids
    * glossary + practice log fields
    * every relative link / #anchor in HTML pages and JSON links resolves
Browsers block fetch() of local files on file://, so every page reads this one script instead.
"""
import datetime as dt
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
OUT = DATA / "bundle.js"

DOMAINS = {"D1", "D2", "D3", "D4", "D5", "D6"}
SOURCES = {"From Video", "Agent Practice"}
PRIORITIES = {"High", "Med", "Low"}
KEYWORD_MODES = {"term", "reverse", "number", "cloze", "type"}
QUESTION_FORMATS = {"standard", "read-output"}
BOILERPLATE = re.compile(r"^(Introduction|Things we('ll)? cover(ed)?|Quiz \d+|Boson ExSim|Thank you.*|Supplementary Materials)$", re.I)
TEXT_EXT = {".md", ".py", ".html", ".js", ".css", ".json", ".txt", ".yml", ".yaml"}
SKIP_DIRS = {".git", ".venv", "venv", ".cache", "transcripts", "__pycache__", "node_modules"}
# Typical UTF-8-read-as-cp1252 sequences, written as escapes so this file does not flag itself.
MOJIBAKE = ["\u00e2\u20ac", "\u00c3\u00a2", "\u00c3\u00a9", "\u00f0\u0178", "\u00e2\u0080"]

errors, warnings = [], []


def err(where, msg):
    errors.append("%s: %s" % (where, msg))


def warn(where, msg):
    warnings.append("%s: %s" % (where, msg))


def rel(p):
    return p.relative_to(ROOT).as_posix()


def load(path):
    try:
        return json.loads(path.read_text(encoding="utf-8"))
    except (OSError, ValueError) as ex:
        err(rel(path), "cannot read JSON (%s)" % ex)
        return None


# ---------------------------------------------------------------- encoding
def check_encoding():
    for p in sorted(ROOT.rglob("*")):
        if not p.is_file() or p.suffix.lower() not in TEXT_EXT or SKIP_DIRS.intersection(p.relative_to(ROOT).parts):
            continue
        if p == OUT:
            continue
        b = p.read_bytes()
        if b.startswith(b"\xef\xbb\xbf"):
            err(rel(p), "has a UTF-8 BOM (save as UTF-8 without BOM)")
        try:
            t = b.decode("utf-8")
        except UnicodeDecodeError as ex:
            err(rel(p), "is not valid UTF-8 (%s)" % ex)
            continue
        for s in MOJIBAKE:
            if s in t:
                err(rel(p), "contains mojibake %r (file was read/written with the wrong encoding)" % s)
                break
        if p.suffix.lower() == ".html" and not re.search(r'<meta\s+charset="utf-8"\s*/?>', t, re.I):
            err(rel(p), 'missing <meta charset="utf-8">')


# ---------------------------------------------------------------- schema helpers
def check_type(where, obj, field, types, required=True):
    if field not in obj:
        if required:
            err(where, "missing field '%s'" % field)
        return False
    if not isinstance(obj[field], types):
        err(where, "field '%s' has wrong type" % field)
        return False
    return True


def need_keys(where, obj, keys):
    for k in keys:
        if not obj.get(k):
            err(where, "missing '%s'" % k)


def validate_questions(where, d, all_qids, objective_ids):
    for i, q in enumerate(d["questions"]):
        qw = "%s q[%d]" % (where, i)
        qid = q.get("id")
        if not qid:
            err(qw, "missing id")
        elif qid in all_qids:
            err(qw, "duplicate question id %r (also in %s)" % (qid, all_qids[qid]))
        else:
            all_qids[qid] = where
        if q.get("source") not in SOURCES:
            err(qw, "source must be 'From Video' or 'Agent Practice'")
        if q.get("type") not in ("single", "multi"):
            err(qw, "type must be single or multi")
        if q.get("domain") not in DOMAINS:
            err(qw, "bad domain %r" % q.get("domain"))
        if "objective" in q and objective_ids and q["objective"] not in objective_ids:
            err(qw, "unknown objective %r" % q["objective"])
        if q.get("format", "standard") not in QUESTION_FORMATS:
            err(qw, "format must be one of %s" % sorted(QUESTION_FORMATS))
        if q.get("format") == "read-output" and not q.get("exhibit"):
            err(qw, "read-output question needs an 'exhibit'")
        opts = q.get("options") or []
        if len(opts) < 2:
            err(qw, "needs at least 2 options")
        letters = "ABCDEFGH"[:len(opts)]
        ans = q.get("answer") or []
        if not ans or any(a not in letters for a in ans):
            err(qw, "answer %r does not match options" % ans)
        if q.get("type") == "single" and len(ans) != 1:
            err(qw, "single question must have exactly 1 answer")
        if q.get("type") == "multi" and len(ans) < 2:
            err(qw, "multi question must have 2+ answers")
        if len(set(ans)) != len(ans):
            err(qw, "duplicate letters in answer")
        if not q.get("explanation"):
            err(qw, "missing explanation")
        oe = q.get("optionExplanations") or {}
        missing = [l for l in letters if not oe.get(l)]
        if missing:
            warn(qw, "no optionExplanations for %s" % ",".join(missing))
        if len(set(o.strip().lower() for o in opts)) != len(opts):
            err(qw, "duplicate options")


def validate_study_file(where, d, all_qids, objective_ids):
    """Shared checks for lesson (day*.json) and note (notes/*.json) files."""
    check_type(where, d, "title", str)
    if check_type(where, d, "domains", list):
        for x in d["domains"]:
            if x not in DOMAINS:
                err(where, "unknown domain %r" % x)
    if check_type(where, d, "objectives", list):
        for o in d["objectives"]:
            if objective_ids and o not in objective_ids:
                err(where, "objective %r is not in blueprint.json" % o)
    for f in ("topics", "selfCheck", "verify"):
        if check_type(where, d, f, list, required=False) and not all(isinstance(s, str) for s in d[f]):
            err(where, "'%s' must be a list of strings" % f)
    if check_type(where, d, "mustMemorize", list, required=False):
        for i, m in enumerate(d["mustMemorize"]):
            for k in ("term", "meaning", "trick", "priority"):
                if k not in m:
                    err(where, "mustMemorize[%d] missing '%s'" % (i, k))
            if m.get("priority") not in PRIORITIES:
                err(where, "mustMemorize[%d] priority must be High/Med/Low" % i)
    if check_type(where, d, "commands", list, required=False):
        for i, c in enumerate(d["commands"]):
            need_keys("%s commands[%d]" % (where, i), c, ("cmd", "mode", "purpose"))
    if check_type(where, d, "flashcards", list, required=False):
        for i, c in enumerate(d["flashcards"]):
            if not c.get("q") or not c.get("a"):
                err(where, "flashcards[%d] needs q and a" % i)
    if check_type(where, d, "questions", list, required=False):
        validate_questions(where, d, all_qids, objective_ids)
    if check_type(where, d, "keywords", list, required=False):
        ids = set()
        for i, k in enumerate(d["keywords"]):
            kw = "%s keywords[%d]" % (where, i)
            need_keys(kw, k, ("id", "front", "back", "mode"))
            if k.get("id") in ids:
                err(kw, "duplicate keyword id %r" % k.get("id"))
            ids.add(k.get("id"))
            if k.get("mode") not in KEYWORD_MODES:
                err(kw, "mode must be one of %s" % sorted(KEYWORD_MODES))
            if "accept" in k and not (isinstance(k["accept"], list) and all(isinstance(a, str) for a in k["accept"])):
                err(kw, "'accept' must be a list of strings")
            if k.get("mode") == "cloze" and "____" not in k.get("front", ""):
                err(kw, "cloze front must contain ____")
    if check_type(where, d, "confusables", list, required=False):
        for i, c in enumerate(d["confusables"]):
            need_keys("%s confusables[%d]" % (where, i), c, ("fact", "confusedWith", "difference"))
            if c.get("link") or c.get("objective"):
                JSON_LINKS.append(("%s confusables[%d]" % (where, i), c.get("link"), c.get("objective")))
    if check_type(where, d, "prerequisites", list, required=False):
        for i, p in enumerate(d["prerequisites"]):
            need_keys("%s prerequisites[%d]" % (where, i), p, ("title",))
            JSON_LINKS.append(("%s prerequisites[%d]" % (where, i), p.get("link"), p.get("objective")))
    if check_type(where, d, "lab", dict, required=False):
        lab = d["lab"]
        lw = where + " lab"
        need_keys(lw, lab, ("objective",))
        for f, t in (("devices", list), ("tasks", list), ("solution", dict), ("verify", list), ("breakFix", list)):
            check_type(lw, lab, f, t)
        names = set()
        for dev in lab.get("devices", []):
            need_keys(lw + " device", dev, ("name",))
            names.add(dev.get("name"))
            for itf in dev.get("interfaces", []):
                need_keys(lw + " %s interface" % dev.get("name"), itf, ("name", "ip"))
        for devname in lab.get("solution", {}):
            if devname not in names:
                err(lw, "solution for unknown device %r" % devname)
        for i, v in enumerate(lab.get("verify", [])):
            need_keys("%s verify[%d]" % (lw, i), v, ("cmd", "expect", "proves"))
        for i, b in enumerate(lab.get("breakFix", [])):
            need_keys("%s breakFix[%d]" % (lw, i), b, ("fault", "symptom", "fix"))


# ---------------------------------------------------------------- blueprint
def resolve_blueprint(bp, videos):
    """Turn each objective's video list into {key, chapters:[indices]} and check regexes."""
    ids = set()
    for o in bp.get("objectives", []):
        where = "blueprint %s" % o.get("id")
        if o.get("id") in ids:
            err(where, "duplicate objective id")
        ids.add(o.get("id"))
        if o.get("domain") not in DOMAINS:
            err(where, "bad domain")
        if o.get("note") and o["note"] not in bp.get("notes", {}):
            err(where, "note %r is not registered in blueprint.notes" % o["note"])
        resolved = []
        for v in o.get("videos", []):
            key = v.get("key")
            video = videos.get(key)
            if not video:
                err(where, "unknown video key %r" % key)
                continue
            chapters = video.get("chapters") or []
            useful = [i for i, c in enumerate(chapters) if not BOILERPLATE.match(c["title"].strip())]
            if v.get("match"):
                try:
                    rx = re.compile(v["match"], re.I)
                except re.error as ex:
                    err(where, "bad regex for %s: %s" % (key, ex))
                    continue
                picked = [i for i in useful if rx.search(chapters[i]["title"])]
                if chapters and not picked:
                    warn(where, "regex %r matched no chapters in %s" % (v["match"], key))
            else:
                picked = useful
            resolved.append({"key": key, "chapters": picked, "partial": bool(v.get("match"))})
        o["videos"] = resolved
    for k, n in bp.get("notes", {}).items():
        for oid in n.get("objectives", []):
            if oid not in ids:
                err("blueprint notes.%s" % k, "unknown objective %s" % oid)
    return ids


# ---------------------------------------------------------------- links & anchors
class PageParser(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.ids, self.hrefs, self.text, self._skip = set(), [], [], 0

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if a.get("id"):
            self.ids.add(a["id"])
        if tag == "a" and a.get("href"):
            self.hrefs.append(a["href"])
        if tag in ("script", "style", "code", "pre"):
            self._skip += 1

    def handle_endtag(self, tag):
        if tag in ("script", "style", "code", "pre") and self._skip:
            self._skip -= 1

    def handle_data(self, data):
        if not self._skip:
            self.text.append(data)


PAGES = {}       # Path -> PageParser
JSON_LINKS = []  # (where, root-relative link, objective)


def parse_pages():
    for p in [ROOT / "index.html"] + sorted((ROOT / "notes").glob("*.html")) + sorted((ROOT / "tools").glob("*.html")) + sorted((ROOT / "lessons").glob("*.html")):
        if p.exists():
            pp = PageParser()
            pp.feed(p.read_text(encoding="utf-8"))
            PAGES[p.resolve()] = pp


def check_target(where, target, frag, objective_ids):
    """target: absolute Path of an HTML file in the repo; frag: anchor or ''."""
    if not target.exists():
        err(where, "broken link: %s does not exist" % rel(target) if target.is_relative_to(ROOT) else "broken link: %s" % target)
        return
    if not frag:
        return
    if target.name == "index.html" and target.parent == ROOT:
        m = re.fullmatch(r"obj-(\d+\.\d+)", frag)
        if m:
            if m.group(1) not in objective_ids:
                err(where, "anchor #%s: objective %s does not exist" % (frag, m.group(1)))
            return
        if re.fullmatch(r"domain-d[1-6]", frag):
            return
    page = PAGES.get(target.resolve())
    if page is None:
        warn(where, "cannot check anchor in %s" % rel(target))
    elif frag not in page.ids:
        err(where, "broken anchor %s#%s" % (rel(target), frag))


def check_page_links(objective_ids):
    for path, page in PAGES.items():
        where = rel(path)
        for href in page.hrefs:
            if re.match(r"^(https?:|mailto:|javascript:)", href) or href == "#":
                continue
            target, _, frag = href.partition("#")
            check_target(where, (path.parent / target).resolve() if target else path, frag, objective_ids)


def check_json_link(where, link, objective, objective_ids, notes_present):
    if objective and objective not in objective_ids:
        err(where, "unknown objective %r" % objective)
    if not link:
        return
    if re.match(r"^https?:", link):
        return
    target, _, frag = link.partition("#")
    m = re.fullmatch(r"notes/([\w-]+)\.html", target)
    if m and m.group(1) not in notes_present:
        if not objective:
            warn(where, "links to future note %s without an 'objective' fallback" % target)
        return  # note not written yet -> page falls back to the objective
    check_target(where, (ROOT / target).resolve(), frag, objective_ids)


def validate_glossary(glossary, objective_ids, notes_present):
    seen = {}
    for i, g in enumerate(glossary):
        where = "glossary[%d] %s" % (i, g.get("term"))
        need_keys(where, g, ("term", "home", "objective", "oneLine"))
        for t in [g.get("term")] + list(g.get("aliases", [])):
            k = (t or "").lower()
            if k in seen:
                err(where, "term/alias %r already defined by %s" % (t, seen[k]))
            seen[k] = g.get("term")
        if not re.fullmatch(r"notes/[\w-]+\.html#[\w-]+", g.get("home", "")):
            err(where, "home must look like notes/<key>.html#<id>")
        check_json_link(where, g.get("home"), g.get("objective"), objective_ids, notes_present)


def validate_practice_log(entries, objective_ids):
    if not isinstance(entries, list):
        err("practice-log.json", "must be a JSON array")
        return []
    for i, e in enumerate(entries):
        where = "practice-log[%d]" % i
        need_keys(where, e, ("source", "ref", "objective", "myMistake", "correctConcept", "date"))
        if e.get("objective") and e["objective"] not in objective_ids:
            err(where, "unknown objective %r" % e["objective"])
        if e.get("date") and not re.fullmatch(r"\d{4}-\d{2}-\d{2}", e["date"]):
            err(where, "date must be YYYY-MM-DD")
    return entries


def referenced_by(notes, glossary):
    """note key -> [{key, title, terms}] of OTHER notes that link to it or mention its glossary terms."""
    homes = {}
    for g in glossary:
        m = re.match(r"notes/([\w-]+)\.html", g.get("home", ""))
        if m:
            homes.setdefault(m.group(1), []).append(g)
    out = {k: [] for k in notes}
    for key in notes:
        page = PAGES.get((ROOT / "notes" / (key + ".html")).resolve())
        if not page:
            continue
        text = " ".join(page.text)
        linked = {re.match(r"(?:\.\./notes/|notes/|)([\w-]+)\.html", h).group(1)
                  for h in page.hrefs if re.match(r"(?:\.\./notes/|notes/|)([\w-]+)\.html", h) and "index" not in h}
        for other, terms in homes.items():
            if other == key or other not in out:
                continue
            hit = []
            for g in terms:
                for t in [g["term"]] + list(g.get("aliases", [])):
                    flags = 0 if not re.search(r"[a-z]", t) else re.I
                    if re.search(r"(^|[^\w-])%s(?![\w-])" % re.escape(t), text, flags):
                        hit.append(g["term"])
                        break
            if hit or other in linked:
                out[other].append({"key": key, "title": notes[key].get("title", key), "terms": sorted(set(hit))})
    return out


def md_escape(s):
    return str(s or "").replace("|", "\\|").replace("\n", " ")


def export_labs(notes):
    """Write labs/<key>-mini-lab.md from each note's 'lab' (offline / Packet Tracer copy)."""
    for key, n in notes.items():
        lab = n.get("lab")
        if not isinstance(lab, dict):
            continue
        lines = ["# Mini lab — %s" % n.get("title", key), "",
                 "> Generated from `data/notes/%s.json` by `scripts/build_bundle.py`. Edit the JSON, not this file." % key, "",
                 "**Objective:** %s  " % lab.get("objective", ""), "**Time:** %s" % lab.get("time", "20–40 min"), "",
                 "## Addressing", "", "| Device | Interface | IP / prefix | Connects to | Notes |", "|---|---|---|---|---|"]
        for d in lab.get("devices", []):
            for itf in d.get("interfaces", []):
                lines.append("| %s | %s | `%s` | %s | %s |" % (md_escape(d.get("name")), md_escape(itf.get("name")), md_escape(itf.get("ip")),
                                                            md_escape(itf.get("connectsTo")), md_escape(itf.get("notes"))))
        lines += ["", "## Tasks (no commands — work them out)", ""]
        lines += ["%d. [ ] %s" % (i + 1, t) for i, t in enumerate(lab.get("tasks", []))]
        lines += ["", "## Solution", ""]
        for dev, cfg in lab.get("solution", {}).items():
            lines += ["<details><summary>%s</summary>" % dev, "", "```text", cfg, "```", "", "</details>", ""]
        lines += ["## Verification", "", "| Command | Expected output | What proves success |", "|---|---|---|"]
        for v in lab.get("verify", []):
            lines.append("| `%s` | %s | %s |" % (md_escape(v.get("cmd")), md_escape(v.get("expect")).replace("  ", " "), md_escape(v.get("proves"))))
        lines += ["", "## Break-Fix challenge", ""]
        for i, b in enumerate(lab.get("breakFix", [])):
            lines += ["%d. **Fault:** %s  " % (i + 1, b.get("fault")), "   **Symptom:** %s" % b.get("symptom"),
                      "   <details><summary>Fix</summary>%s</details>" % b.get("fix"), ""]
        out = ROOT / "labs" / ("%s-mini-lab.md" % key)
        text = "\n".join(lines) + "\n"
        if not out.exists() or out.read_text(encoding="utf-8") != text:
            out.parent.mkdir(exist_ok=True)
            out.write_text(text, encoding="utf-8")
            print("Wrote %s" % rel(out))


# ---------------------------------------------------------------- main
def main():
    import argparse
    ap = argparse.ArgumentParser(description="Validate data and build data/bundle.js")
    ap.add_argument("--check", action="store_true", help="validate only; write nothing (bundle.js, labs/*.md)")
    ap.add_argument("--note", help="with --check: only report problems that involve this note key")
    args = ap.parse_args()

    check_encoding()
    parse_pages()

    course = load(DATA / "course-map.json") or []
    videos = {}
    for v in course:
        if "key" not in v:
            err("course-map.json", "entry without key (re-run build_course_map.py)")
            continue
        if v["key"] in videos:
            err("course-map.json", "duplicate key %s" % v["key"])
        videos[v["key"]] = v

    bp = load(DATA / "blueprint.json") or {"objectives": [], "notes": {}}
    objective_ids = resolve_blueprint(bp, videos)

    all_qids = {}
    notes = {}
    for p in sorted((DATA / "notes").glob("*.json")):
        d = load(p)
        if d is None:
            continue
        where = "notes/" + p.name
        key = d.get("key")
        if key != p.stem:
            err(where, "'key' must equal file name (%r)" % p.stem)
        if key not in bp.get("notes", {}):
            warn(where, "not registered in blueprint.notes")
        if not (ROOT / "notes" / (p.stem + ".html")).exists():
            warn(where, "notes/%s.html does not exist yet" % p.stem)
        validate_study_file(where, d, all_qids, objective_ids)
        notes[key] = d

    lessons = {}
    for p in sorted(DATA.glob("day*.json")):
        d = load(p)
        if d is None:
            continue
        check_type(p.name, d, "day", int)
        validate_study_file(p.name, d, all_qids, objective_ids)
        key = "day%02d" % d.get("day", 0) + ("-p%d" % d["part"] if d.get("part") else "")
        lessons[key] = d

    notes_present = {k for k in notes if (ROOT / "notes" / (k + ".html")).exists()}
    glossary = load(DATA / "glossary.json") if (DATA / "glossary.json").exists() else []
    validate_glossary(glossary or [], objective_ids, notes_present)
    practice = validate_practice_log(load(DATA / "practice-log.json") if (DATA / "practice-log.json").exists() else [], objective_ids)

    for where, link, objective in JSON_LINKS:
        check_json_link(where, link, objective, objective_ids, notes_present)
    if not errors and not args.check:
        export_labs(notes)
    check_page_links(objective_ids)

    if args.note:
        k = args.note
        mine = lambda s: ("notes/%s." % k) in s or ("notes/%s.json" % k) in s or s.startswith("notes/%s.html" % k) \
            or any(("glossary[%d]" % i) in s for i, g in enumerate(glossary or []) if ("notes/%s.html" % k) in g.get("home", ""))
        errors[:] = [e for e in errors if mine(e)]
        warnings[:] = [w for w in warnings if mine(w)]

    bundle = {
        "version": 3,
        "generated": dt.datetime.now().astimezone().isoformat(timespec="seconds"),
        "courseMap": course,
        "blueprint": bp,
        "notes": notes,
        "lessons": lessons,
        "glossary": glossary or [],
        "practiceLog": practice,
        "referencedBy": referenced_by(notes, glossary or []),
    }
    for w in warnings:
        print("WARN ", w)
    for e in errors:
        print("ERROR", e)
    if errors:
        print("\n%d error(s). bundle.js NOT written." % len(errors))
        sys.exit(1)
    if args.check:
        print("CHECK OK%s: %d warning(s). Nothing written." % (" (note %s)" % args.note if args.note else "", len(warnings)))
        return
    OUT.write_text(
        "/* GENERATED by scripts/build_bundle.py on %s. Do not edit by hand. */\n"
        "window.CCNA_DATA = %s;\n" % (bundle["generated"], json.dumps(bundle, ensure_ascii=False, separators=(",", ":"))),
        encoding="utf-8")
    nq = sum(len(n.get("questions", [])) for n in notes.values()) + sum(len(l.get("questions", [])) for l in lessons.values())
    nk = sum(len(n.get("keywords", [])) for n in notes.values())
    print("Wrote data/bundle.js: %d videos, %d objectives, %d notes, %d lessons, %d questions, %d keywords, %d glossary terms, %d log entries, %d warning(s)"
          % (len(course), len(objective_ids), len(notes), len(lessons), nq, nk, len(glossary or []), len(practice), len(warnings)))


if __name__ == "__main__":
    main()
