"""Build data/course-map.json from Jeremy's IT Lab CCNA playlist.

Usage:
    python scripts/build_course_map.py            # playlist + chapters (slow, ~126 requests, cached)
    python scripts/build_course_map.py --flat     # playlist only, no chapters
    python scripts/build_course_map.py --refresh  # ignore the chapter cache

Each entry:
    { "order", "key", "day", "part", "title", "topic", "video_id", "url", "duration",
      "type": "lecture|lab|extra", "domains": [], "domainsNote", "status": "not-started",
      "chapters": [{"t": seconds, "title": "...", "url": "...&t=123s"}] }

Domains are inferred from the title and are marked [VERIFY] in "domainsNote".
"""
import argparse
import json
import re
import sys
from pathlib import Path

try:
    import yt_dlp
except ImportError:
    sys.exit("yt-dlp is missing. Run: .venv\\Scripts\\python -m pip install -r requirements.txt")

ROOT = Path(__file__).resolve().parent.parent
PLAYLIST_URL = "https://www.youtube.com/playlist?list=PLxbwE86jKRgMpuZuLBivzlM8s2Dk5lXBQ"
OUT = ROOT / "data" / "course-map.json"
CACHE = ROOT / ".cache" / "chapters.json"

# Title keyword pattern -> domain. A video may match several domains.
DOMAIN_KEYWORDS = [
    (r"network devices|interfaces and cables|connecting devices|tcp/ip|osi|ipv4 addressing|configuring ip|"
     r"ipv4 header|subnetting|tcp & udp|wireshark|ipv6|lan architectures|wan architectures|virtualization|"
     r"containers|vrf|virtualbox|wireless fundamentals|ethernet lan switching|packet tracer|intro to the cli", "D1"),
    (r"switch interfaces|configuring interfaces|vlan|dtp|vtp|spanning tree|stp|portfast|bpdu|root guard|"
     r"loop guard|etherchannel|cdp|lldp|wireless architectures|wireless configuration|wireless lans|"
     r"ethernet lan switching|analyzing ethernet", "D2"),
    (r"routing|static route|life of a packet|\brip\b|eigrp|ospf|first hop|hsrp|fhrp|gre tunnel", "D3"),
    (r"\bnat\b|ntp|dns|dhcp(?! snooping)|snmp|syslog|\bssh\b|ftp|qos|voice vlan", "D4"),
    (r"security|kali|dhcp snooping|arp inspection|acls?\b|\bssh\b", "D5"),
    (r"automation|machine learning|json|rest api|software-defined|ansible|terraform", "D6"),
]
MEGA_LAB_DOMAINS = ["D1", "D2", "D3", "D4", "D5"]


def clean_title(title):
    t = title.replace("Free CCNA | ", "")
    t = re.sub(r"\s*\|\s*CCNA 200-301 Complete Course$", "", t)
    t = re.sub(r"\|\s*CCNA 200-301 Day", "| Day", t)
    t = re.sub(r"\|\s*CCNA Day", "| Day", t)
    return t.strip()


def parse_entry(order, vid, title, duration):
    t = clean_title(title)
    m = re.search(r"Day (\d+)", t)
    day = int(m.group(1)) if m else None
    pm = re.search(r"Day \d+ \(part (\d+)\)", t, re.I)
    part = int(pm.group(1)) if pm else None

    if re.search(r"Day \d+ Extra", t):
        vtype = "extra"
    elif re.search(r"Day \d+ Lab|Mega Lab", t, re.I):
        vtype = "lab"
    else:
        vtype = "lecture"

    if day is None:
        key = "mega-lab" if "mega lab" in t.lower() else "video-%03d" % order
    else:
        key = "day%02d" % day
        if part:
            key += "-p%d" % part
        if vtype == "lab":
            lm = re.search(r"Lab (\d+)", t)
            key += "-lab" + (lm.group(1) if lm else "")
        elif vtype == "extra":
            key += "-extra"

    topic = t.split(" | ")[0].split(" // ")[0]
    low = t.lower()
    if "mega lab" in low:
        domains = MEGA_LAB_DOMAINS[:]
    else:
        domains = sorted({d for pat, d in DOMAIN_KEYWORDS if re.search(pat, low)})

    return {
        "order": order, "key": key, "day": day, "part": part, "title": t, "topic": topic,
        "video_id": vid, "url": "https://www.youtube.com/watch?v=%s" % vid,
        "duration": duration, "type": vtype, "domains": domains,
        "domainsNote": "[VERIFY] inferred from title", "status": "not-started", "chapters": [],
    }


def load_cache():
    return json.loads(CACHE.read_text(encoding="utf-8")) if CACHE.exists() else {}


def save_cache(cache):
    CACHE.parent.mkdir(exist_ok=True)
    CACHE.write_text(json.dumps(cache, ensure_ascii=False, indent=1), encoding="utf-8")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--flat", action="store_true", help="skip chapters")
    ap.add_argument("--refresh", action="store_true", help="ignore chapter cache")
    args = ap.parse_args()

    opts = {"quiet": True, "no_warnings": True, "skip_download": True}
    with yt_dlp.YoutubeDL(dict(opts, extract_flat="in_playlist")) as y:
        pl = y.extract_info(PLAYLIST_URL, download=False)
    entries = [parse_entry(i + 1, e["id"], e.get("title") or "", e.get("duration"))
               for i, e in enumerate(pl["entries"])]
    print("Playlist: %d videos" % len(entries))

    keys = [e["key"] for e in entries]
    dupes = sorted({k for k in keys if keys.count(k) > 1})
    if dupes:
        print("WARNING duplicate keys:", dupes)

    if not args.flat:
        cache = {} if args.refresh else load_cache()
        with yt_dlp.YoutubeDL(opts) as y:
            for n, e in enumerate(entries, 1):
                vid = e["video_id"]
                if vid not in cache:
                    try:
                        info = y.extract_info(e["url"], download=False)
                    except Exception as ex:  # chapters are optional; keep going
                        print("  ! %s %s: %s" % (e["key"], vid, ex))
                        continue
                    cache[vid] = [{"t": int(c["start_time"]), "title": c["title"]} for c in (info.get("chapters") or [])]
                    if n % 10 == 0:
                        save_cache(cache)
                    print("  [%3d/%d] %-14s %2d chapters  %s" % (n, len(entries), e["key"], len(cache[vid]), e["topic"]), flush=True)
                e["chapters"] = [dict(c, url="%s&t=%ds" % (e["url"], c["t"])) for c in cache.get(vid, [])]
        save_cache(cache)

    # Keep statuses set in an existing map.
    if OUT.exists():
        try:
            old = {o["key"]: o.get("status", "not-started") for o in json.loads(OUT.read_text(encoding="utf-8")) if "key" in o}
            for e in entries:
                e["status"] = old.get(e["key"], e["status"])
        except (ValueError, KeyError, TypeError, AttributeError):
            pass

    OUT.write_text(json.dumps(entries, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print("Wrote %s (%d videos, %d chapters)" % (OUT.relative_to(ROOT), len(entries), sum(len(e["chapters"]) for e in entries)))
    no_dom = [e["key"] for e in entries if not e["domains"]]
    if no_dom:
        print("No domain inferred for:", ", ".join(no_dom))


if __name__ == "__main__":
    main()
