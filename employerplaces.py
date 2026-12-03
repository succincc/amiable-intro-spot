#!/usr/bin/env python3
# Overture Maps places for named employers (employerprep.mjs, owner's decision 3).
#
# Read at runtime on a runner: Overture's places theme (GeoParquet on its
# public S3, read with DuckDB httpfs, as natcold.py does), the latest release,
# CDLA-Permissive-2.0 (checked against Overture's attribution page each run,
# as natcold.py does; nothing is read if the page no longer says so).
#
# In:  JSON on stdin, [{"key": "<employer key>", "name": "<employer name>", "states": ["NJ", ...]}]
# Out: JSON on stdout, {"release": ..., "licence": ..., "attribution": ..., "places": {"<key>": [ {street, city, state, zip, name, overture_id, website, confidence} ]}}
#
# Only places whose name, made into a key the way employerhistory.mjs makes
# one, is the employer's key; US addresses with a street only. Nothing is
# printed but the JSON (no address ever reaches a public log; the caller
# prints counts only). Employer facts only: no person's data goes in or out.
import json
import os
import re
import sys
import threading

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from natcold import BOX, US48, overture_licence, overture_release  # noqa: E402

LICENCE = "CDLA-Permissive-2.0"
ATTRIBUTION = "Contains data from the Overture Maps Foundation (overturemaps.org), places theme, CDLA-Permissive-2.0"
LEGAL = re.compile(r"\b(inc|incorporated|llc|l\.l\.c|llp|lp|ltd|limited|corp|corporation|co|company|plc|pc|pllc|the|holdings?|group)\b\.?")


GENERIC = {"pharmacy", "store", "stores", "supermarket", "market", "restaurant", "cafe", "shop", "office", "branch", "center", "centre", "location", "inc", "llc", "co", "company", "corp", "corporation", "usa", "us"}


def key_of(name):
    """employerhistory.mjs employerKey, the same way."""
    s = str(name or "").lower().replace("&", " and ").replace("’", "").replace("'", "")
    s = LEGAL.sub(" ", s)
    s = re.sub(r"[^a-z0-9]+", " ", s).strip()
    return re.sub(r"\s+", " ", s)[:120]


def street_of(freeform):
    """The street line of Overture's freeform address, where it is one (a number and a name)."""
    line = str(freeform or "").split(",")[0].strip()
    return line if re.match(r"^\d+[A-Za-z]?(-\d+)?\s+\S+", line) and not re.search(r"\bp\.?\s*o\.?\s*box\b", line, re.I) else ""


def main():
    want = json.load(sys.stdin)
    seconds = int(os.environ.get("OVERTURE_SECONDS", "200"))
    out = {"release": None, "licence": LICENCE, "attribution": ATTRIBUTION, "places": {}}
    if not want:
        print(json.dumps(out))
        return
    try:
        import duckdb
    except ImportError:
        # The reader is optional (apply.yml installs it from wheels): said as that, never as a failure (exit 1).
        out["error"] = "not read: Overture's reader (duckdb) is not installed here"
        print(json.dumps(out))
        return
    con = duckdb.connect()
    # A local file stands in for Overture in the self-test (OVERTURE_SRC); otherwise the latest release, its licence checked first.
    src = os.environ.get("OVERTURE_SRC", "")
    if not src:
        if overture_licence() is False:
            out["error"] = "Overture's attribution page no longer names CDLA-Permissive: nothing read"
            print(json.dumps(out))
            return
        con.execute("install httpfs; load httpfs; set s3_region='us-west-2';")
        release = overture_release()
        out["release"] = release
        src = f"s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*.parquet"
    # One path or pattern, or a JSON list of files (a release's files by their https addresses, where s3:// is not reachable).
    if src.lstrip().startswith("["):
        src_sql = "[" + ", ".join("'" + str(x).replace("'", "") + "'" for x in json.loads(src)) + "]"
    else:
        src_sql = "'" + src.replace("'", "") + "'"
    states = sorted({s for w in want for s in (w.get("states") or []) if re.match(r"^[A-Z]{2}$", s)}) or ["NJ", "NY", "PA"]
    boxes = [BOX.get(s, US48) for s in states]
    xs = (min(b[0] for b in boxes), max(b[2] for b in boxes))
    ys = (min(b[1] for b in boxes), max(b[3] for b in boxes))
    keys = {w["key"]: w for w in want if w.get("key")}
    # Every way an employer's key may be written (employerresearch.mjs aliasKeys: "st" and "saint"), each to its own key.
    alias = {}
    for k, w in keys.items():
        for a in [k] + [str(x) for x in (w.get("aliases") or [])]:
            if a:
                alias[a] = k
    # A first cut in SQL by the first word of each (a bound parameter, never text put into the query), the name after.
    firsts = sorted({a.split(" ")[0] for a in alias if a})
    pattern = "|".join(re.escape(f) for f in firsts)
    cols = {r[0] for r in con.execute(f"describe select * from read_parquet({src_sql}) limit 0").fetchall()}
    status = "operating_status" if "operating_status" in cols else "null"
    q = f"""
      select id, names.primary as name, addresses[1].freeform as address, addresses[1].locality as city,
        addresses[1].region as region, addresses[1].postcode as postcode, websites[1] as website, confidence, {status} as operating_status
      from read_parquet({src_sql})
      where bbox.xmin between {xs[0]} and {xs[1]} and bbox.ymin between {ys[0]} and {ys[1]}
        and addresses[1].country = 'US' and names.primary is not null
        and regexp_matches(lower(names.primary), ?)
    """
    timer = threading.Timer(seconds, con.interrupt)
    timer.start()
    try:
        rows = con.execute(q, [f"\\b({pattern})\\b"]).fetchall()
    except Exception as e:  # interrupted or refused: what was read is nothing
        out["error"] = f"not read ({type(e).__name__})"
        rows = []
    finally:
        timer.cancel()
    for (oid, name, address, city, region, postcode, website, confidence, operating) in rows:
        k = key_of(name)
        # The employer's own name, or its name with words after it or left off it ("rite aid pharmacy"): the caller
        # decides which of these is the employer (employerresearch.mjs sameEmployer); another name is never kept.
        own = alias.get(k)
        if own is None:
            # Words added after the name, or left off it: only the generic ones a record adds to a brand
            # (employerresearch.mjs GENERIC, the same list), so another business that starts with the name
            # ("... Mill Elementary") is never kept, and never counts against the limit below.
            for a in alias:
                longer, shorter = (k, a) if len(k) >= len(a) else (a, k)
                if longer.startswith(shorter + " ") and all(w in GENERIC for w in longer[len(shorter):].split()):
                    own = alias[a]
                    break
        if own is None:
            continue
        street = street_of(address)
        # Overture writes a region as "US-NJ" (ISO 3166-2) since 2026; "NJ" before.
        st = re.sub(r"^US[-_ ]", "", str(region or "").upper())
        if not street or not city or not re.match(r"^[A-Z]{2}$", st):
            continue
        z = re.match(r"^\d{5}(-\d{4})?", str(postcode or ""))
        # Only the states the person's roles are in (the box read is wider than a state), so a neighbouring state's
        # branches never crowd out the one looked for; and a limit no brand reaches in one state.
        mine = keys[own].get("states") or []
        if mine and st not in mine:
            continue
        got = out["places"].setdefault(own, [])
        if len(got) >= 3000:
            continue
        got.append({
            "street": street[:120], "city": str(city)[:60], "state": st, "zip": z.group(0) if z else "",
            "name": str(name)[:80], "overture_id": str(oid)[:64], "website": str(website or "")[:300], "confidence": float(confidence) if confidence is not None else None,
            "operating_status": str(operating)[:20] if operating else None,
        })
    print(json.dumps(out))


if __name__ == "__main__":
    main()
