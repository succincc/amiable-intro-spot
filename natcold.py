# The catalogue's COLD tier: real public records of US business locations,
# read in bulk, kept as compressed Parquet by state, each record with its
# source, licence and attribution. Cold records are CANDIDATES: nothing
# here says an employer was checked, has a careers page, or is hiring.
# That is the resolver's work (natcat.mjs hands it the most promising few
# hundred a run, then resolve.yml checks each against its hiring system).
#
# Sources (all public, free, no key, nothing private):
#   overture  Overture Maps places (GeoParquet on public S3, read with DuckDB
#             httpfs, East Coast box, US only; CDLA-Permissive-2.0, checked
#             against Overture's attribution page each run). Business
#             categories that employ people only.
#   fdic      FDIC BankFind institutions (web address, staff) and every
#             branch (U.S. government work).
#   ipeds     NCES IPEDS HD directory (U.S. government work).
#   ncua      NCUA quarterly call report: credit unions and their branches.
#   cms       CMS Hospital General Information (U.S. government work).
# OpenStreetMap is not read here: ODbL share-alike would bind a published
# derived database (release assets are published). It would go in its own
# file with attribution, never mixed in.
#
# Output (flat files, one per licence class and state, so a state can be
# replaced alone):
#   loc-<lic>-<ST>.parquet   one row a location (zstd; ordered by zip3)
#   emp-<ST>.parquet         one row an employer (domain, else name+state),
#                            many locations; by the state of most locations
#   shortlist.ndjson.gz      the most promising employers with a website,
#                            for natcat.mjs to hand to the resolver
#   delta-<ST>.parquet       records new or changed since --prev
#   manifest.json            counts by source and state, sizes, times,
#                            bytes read, licence check, per-file hashes
#
#   python3 -I natcold.py --out DIR [--prev DIR] [--states NJ,NY,PA]
#        [--sources overture,fdic,ipeds,ncua,cms] [--seconds 2400]
# Counts only are printed.
import argparse, csv, gzip, hashlib, io, json, os, re, sys, threading, time, urllib.error, urllib.request, zipfile

EAST = "NJ NY PA CT MA RI NH VT ME DE MD DC VA WV NC SC GA FL".split()
UA = "ApplyNow/1.0 (job search tool; reads public employer lists)"
LIC = {
    "overture": ("cdla", "CDLA-Permissive-2.0", "Overture Maps Foundation, places theme (overturemaps.org)"),
    "fdic": ("pd", "U.S. government work", "FDIC BankFind Suite"),
    "ipeds": ("pd", "U.S. government work", "NCES IPEDS"),
    "ncua": ("pd", "U.S. government work", "NCUA call report data"),
    "cms": ("pd", "U.S. government work", "CMS Provider Data Catalog"),
}
# ZIP3 to state, for a record whose region is missing or spelled out.
Z3 = [(5, 5, "NY"), (10, 27, "MA"), (28, 29, "RI"), (30, 38, "NH"), (39, 49, "ME"), (50, 54, "VT"), (55, 55, "MA"), (56, 59, "VT"), (60, 69, "CT"), (70, 89, "NJ"), (100, 149, "NY"), (150, 196, "PA"), (197, 199, "DE"), (200, 200, "DC"), (201, 201, "VA"), (202, 205, "DC"), (206, 219, "MD"), (220, 246, "VA"), (247, 268, "WV"), (270, 289, "NC"), (290, 299, "SC"), (300, 319, "GA"), (320, 339, "FL"), (341, 349, "FL"), (350, 369, "AL"), (370, 385, "TN"), (386, 397, "MS"), (398, 399, "GA"), (400, 427, "KY"), (430, 458, "OH"), (460, 479, "IN"), (480, 499, "MI"), (500, 528, "IA"), (530, 549, "WI"), (550, 567, "MN"), (569, 569, "DC"), (570, 577, "SD"), (580, 588, "ND"), (590, 599, "MT"), (600, 629, "IL"), (630, 658, "MO"), (660, 679, "KS"), (680, 693, "NE"), (700, 714, "LA"), (716, 729, "AR"), (730, 749, "OK"), (750, 799, "TX"), (800, 816, "CO"), (820, 831, "WY"), (832, 838, "ID"), (840, 847, "UT"), (850, 865, "AZ"), (870, 884, "NM"), (885, 885, "TX"), (889, 898, "NV"), (900, 961, "CA"), (967, 968, "HI"), (970, 979, "OR"), (980, 994, "WA"), (995, 999, "AK")]
# Each East Coast state's box (lon/lat, rounded outward): a run for a few states reads only their row groups.
BOX = {"NJ": (-75.6, 38.9, -73.9, 41.4), "NY": (-79.8, 40.5, -71.8, 45.1), "PA": (-80.6, 39.7, -74.7, 42.3), "CT": (-73.8, 40.9, -71.8, 42.1), "MA": (-73.6, 41.2, -69.9, 42.9), "RI": (-71.9, 41.1, -71.1, 42.1), "NH": (-72.6, 42.7, -70.6, 45.4), "VT": (-73.5, 42.7, -71.4, 45.1), "ME": (-71.1, 43.0, -66.9, 47.5), "DE": (-75.8, 38.4, -75.0, 39.9), "MD": (-79.5, 37.9, -75.0, 39.8), "DC": (-77.2, 38.8, -76.9, 39.0), "VA": (-83.7, 36.5, -75.2, 39.5), "WV": (-82.7, 37.2, -77.7, 40.7), "NC": (-84.4, 33.8, -75.4, 36.6), "SC": (-83.4, 32.0, -78.5, 35.3), "GA": (-85.7, 30.3, -80.8, 35.1), "FL": (-87.7, 24.4, -79.9, 31.1)}
US48 = (-125.0, 24.3, -66.8, 49.5)
NAMES = {"new jersey": "NJ", "new york": "NY", "pennsylvania": "PA", "connecticut": "CT", "massachusetts": "MA", "rhode island": "RI", "new hampshire": "NH", "vermont": "VT", "maine": "ME", "delaware": "DE", "maryland": "MD", "district of columbia": "DC", "virginia": "VA", "west virginia": "WV", "north carolina": "NC", "south carolina": "SC", "georgia": "GA", "florida": "FL"}
# Places that are not employers (nature, transport stops, homes, people's pages).
NOT_EMPLOYER = r"(^|_)(park|parks|beach|lake|river|mountain|forest|trail|campground|playground|monument|statue|fountain|bridge|structure_and_geography|natural|scenic|lookout|island|waterfall|cemetery|bus_stop|parking|atm|atms|ev_charging|charging_station|public_toilet|post_box|mailbox|residential|apartments?|condominium|neighborhood|city|town|village|street|road|highway|public_figure|musician|band|artist|actor|writer|blog|fan|politician|topic|interest|event|festival|landmark|historical|place_of_worship|church|mosque|synagogue|temple|religious|garden|dog_park|picnic|swimming_pool|hiking|nature|island|bay|harbor|marina|lighthouse|ski_area|golf_course|sports_field|field|stadium_arena|home|house|personal|community_group|club|organization)($|_)"
# Category weight for who hires through a careers page (an order, never a judgment of an industry).
CLASS = [
    (r"hospital|medical_center|health_system|nursing|clinic|urgent_care|rehab|home_health|pharmac|laborator|dentist|doctor|physician|health", "health", 0.9),
    (r"college|universit|school|education|academ|daycare|child_care|tutor", "education", 0.8),
    (r"bank|credit_union|insurance|financ|accountant|investment|mortgage|tax", "finance", 0.9),
    (r"government|municipal|courthouse|police|fire_station|library|post_office|public_service", "public", 0.7),
    (r"manufactur|factory|industrial|warehouse|logistic|distribution|freight|shipping|trucking|wholesale|engineering|construction|contractor|utility|energy|telecom", "industry", 0.8),
    (r"software|it_service|information_technology|computer|tech|internet|data|consult|marketing|advertising|law|legal|attorney|architect|professional_services|staffing|employment_agenc|business", "professional", 0.8),
    (r"hotel|resort|casino|restaurant|cafe|coffee|bar|fast_food|food|bakery|catering", "hospitality", 0.5),
    (r"store|shop|retail|supermarket|grocery|pharmacy|department|mall|dealer|automotive|car_", "retail", 0.6),
]

NOT_OWN_SQL = r"(^|\.)(facebook|instagram|twitter|x|linkedin|yelp|google|youtube|wixsite|squarespace|weebly|godaddysites|blogspot|wordpress|wikipedia|linktr|tiktok)\.[a-z.]+$"

BYTES = {"http": 0, "requests": 0, "limited": 0}


def rx_bytes():
    try:
        with open("/proc/net/dev") as f:
            return sum(int(l.split(":")[1].split()[0]) for l in f.readlines()[2:] if ":" in l and not l.strip().startswith("lo:"))
    except Exception:
        return 0


def get(url, tries=4, max_bytes=400 << 20):
    """One public file: 429/5xx waited for as asked (Retry-After), never past a refusal."""
    last = ""
    for attempt in range(tries):
        BYTES["requests"] += 1
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept": "*/*"})
            with urllib.request.urlopen(req, timeout=120) as r:
                body = r.read(max_bytes + 1)
                if len(body) > max_bytes:
                    raise RuntimeError("over the byte budget")
                BYTES["http"] += len(body)
                return body
        except urllib.error.HTTPError as e:
            last = f"HTTP {e.code}"
            if e.code == 429:
                BYTES["limited"] += 1
            if e.code != 429 and e.code < 500:
                break
            asked = e.headers.get("Retry-After") if e.headers else None
            wait = int(asked) if asked and asked.isdigit() else 5 * 2 ** attempt
            time.sleep(min(60, wait))
        except Exception as e:
            last = type(e).__name__
            time.sleep(3)
    raise RuntimeError(last or "no answer")


def domain_of(raw):
    t = str(raw or "").strip().split()[0] if str(raw or "").strip() else ""
    if not t:
        return None
    t = re.sub(r"^https?://", "", t, flags=re.I).split("/")[0].split("?")[0].lower().rstrip(".")
    t = t.split(":")[0]
    if not re.match(r"^[a-z0-9.-]+\.[a-z]{2,}$", t):
        return None
    if re.search(r"(^|\.)(facebook|instagram|twitter|x|linkedin|yelp|google|youtube|wixsite|squarespace|weebly|godaddysites|blogspot|wordpress|wikipedia|linktr|tiktok)\.[a-z.]+$", t):
        return None
    return re.sub(r"^(www\d?|careers?|jobs?|employment|hr|recruiting|apply|talent|work)\.", "", t)


def state_of(region, postcode):
    r = str(region or "").strip()
    r = re.sub(r"^US-", "", r, flags=re.I)
    if re.match(r"^[A-Za-z]{2}$", r):
        return r.upper()
    if r.lower() in NAMES:
        return NAMES[r.lower()]
    z = re.match(r"^(\d{3})", str(postcode or "").strip())
    if z:
        n = int(z.group(1))
        for a, b, s in Z3:
            if a <= n <= b:
                return s
    return None


def rows_from_csv(text):
    # A byte-order mark (read as latin1 it is three characters) would hide the first column's name.
    rd = csv.DictReader(io.StringIO(text.replace("\ufeff", "").replace("\u00ef\u00bb\u00bf", "")))
    for r in rd:
        yield {str(k or "").strip().strip('"').upper(): (v or "").strip() for k, v in r.items()}


def from_zip(buf, pattern):
    z = zipfile.ZipFile(io.BytesIO(buf))
    for n in z.namelist():
        if re.search(pattern, n, re.I):
            return z.read(n).decode("latin1")
    return None


def num(v):
    try:
        x = float(v)
        return x if x == x else None
    except (TypeError, ValueError):
        return None


def rec(source, sid, name, website, category, state, zipc, city, address, lat=None, lon=None, county=None, size=0, brand=None, confidence=None, dataset=None):
    lic, licence, attribution = LIC[source]
    d = domain_of(website)
    if sid in (None, "", "None"):
        # No id in the record: one from what it is, so two records never fold into one.
        sid = "h" + hashlib.md5(f"{name}|{address}|{zipc}|{city}".encode()).hexdigest()[:16]
    zipc = re.sub(r"[^0-9]", "", str(zipc or ""))[:5] or None
    return {
        "location_id": f"{source}:{sid}", "source": source, "source_id": str(sid), "lic": lic, "licence": licence, "attribution": attribution, "dataset": dataset,
        "name": (name or "").strip()[:200], "website": (website or None) and str(website)[:300], "domain": d, "category": category, "state": state,
        "zip": zipc, "zip3": zipc[:3] if zipc else None, "county": county, "city": city, "address": (address or None) and str(address)[:200],
        "lat": num(lat), "lon": num(lon), "size_hint": int(num(size) or 0), "brand": brand, "confidence": confidence,
    }


def read_fdic(states):
    inst = json.loads(get("https://api.fdic.gov/banks/institutions?filters=ACTIVE%3A1&fields=NAME%2CWEBADDR%2CSTALP%2CCITY%2CCERT%2CASSET%2CNUMEMP%2CZIP%2CADDRESS&limit=10000&offset=0&format=json"))
    by = {}
    out = []
    for r in inst.get("data", []):
        d = r.get("data", r)
        by[str(d.get("CERT"))] = d
    for st in states:
        off = 0
        while True:
            try:
                j = json.loads(get(f"https://api.fdic.gov/banks/locations?filters=STALP%3A{st}&fields=NAME%2COFFNAME%2CADDRESS%2CCITY%2CSTALP%2CZIP%2CCERT%2CUNINUM%2CCOUNTY%2CLATITUDE%2CLONGITUDE&limit=10000&offset={off}&format=json"))
            except RuntimeError:
                j = json.loads(get(f"https://api.fdic.gov/banks/locations?filters=STALP%3A{st}&limit=10000&offset={off}&format=json"))
            data = j.get("data", [])
            for r in data:
                d = r.get("data", r)
                i = by.get(str(d.get("CERT")), {})
                emp = i.get("NUMEMP")
                out.append(rec("fdic", d.get("UNINUM") or f"{d.get('CERT')}-{d.get('ZIP')}", d.get("NAME"), i.get("WEBADDR"), "bank", (d.get("STALP") or st), d.get("ZIP"), d.get("CITY"), d.get("ADDRESS"), d.get("LATITUDE"), d.get("LONGITUDE"), d.get("COUNTY"), emp if isinstance(emp, (int, float)) else 0, dataset="locations"))
            off += len(data)
            if len(data) < 10000 or off >= int(j.get("meta", {}).get("total", off)):
                break
    return out


def read_ipeds(states):
    buf = None
    for y in (2024, 2023, 2022):
        try:
            buf = get(f"https://nces.ed.gov/ipeds/datacenter/data/HD{y}.zip")
            break
        except Exception:
            continue
    text = from_zip(buf, r"^hd\d{4}\.csv$") if buf else None
    out = []
    staff = {"1": 60, "2": 300, "3": 900, "4": 2000, "5": 6000}
    for r in rows_from_csv(text or ""):
        if r.get("STABBR") not in states:
            continue
        if r.get("CYACTIVE") not in (None, "", "1") or r.get("SECTOR") in ("0", "99"):
            continue
        out.append(rec("ipeds", r.get("UNITID"), r.get("INSTNM"), r.get("WEBADDR"), "college_university", r.get("STABBR"), r.get("ZIP"), r.get("CITY"), r.get("ADDR"), r.get("LATITUDE") or None, r.get("LONGITUD") or None, r.get("COUNTYNM"), staff.get(r.get("INSTSIZE"), 0)))
    return out


def read_ncua(states):
    buf, used = None, None
    y = time.gmtime().tm_year
    for yy in (y, y - 1):
        for qm in ("12", "09", "06", "03"):
            if buf:
                break
            try:
                buf = get(f"https://ncua.gov/files/publications/analysis/call-report-data-{yy}-{qm}.zip")
                used = f"{yy}-{qm}"
            except Exception:
                continue
    if not buf:
        raise RuntimeError("no quarterly file answered")
    out = []
    text = from_zip(buf, r"branch.*information.*\.txt$")
    if text:
        for r in rows_from_csv(text):
            st = r.get("PHYSICALADDRESSSTATECODE")
            if st not in states:
                continue
            out.append(rec("ncua", f"{r.get('CU_NUMBER')}-{r.get('SITEID')}", r.get("CU_NAME"), None, "credit_union", st, r.get("PHYSICALADDRESSPOSTALCODE"), r.get("PHYSICALADDRESSCITY"), r.get("PHYSICALADDRESSLINE1"), county=r.get("PHYSICALADDRESSCOUNTYNAME"), dataset=used))
    else:
        for r in rows_from_csv(from_zip(buf, r"foicu\.txt$") or ""):
            if r.get("STATE") not in states:
                continue
            out.append(rec("ncua", r.get("CU_NUMBER"), r.get("CU_NAME"), None, "credit_union", r.get("STATE"), r.get("ZIP_CODE"), r.get("CITY"), r.get("STREET"), dataset=used))
    return out


def read_cms(states):
    meta = json.loads(get("https://data.cms.gov/provider-data/api/1/metastore/schemas/dataset/items/xubh-q36u"))
    url = next((d.get("downloadURL") for d in meta.get("distribution", []) if str(d.get("downloadURL", "")).endswith(".csv")), None)
    if not url:
        raise RuntimeError("no CSV in the catalogue entry")
    out = []
    for r in rows_from_csv(get(url).decode("utf-8", "replace")):
        st = r.get("STATE")
        if st not in states:
            continue
        out.append(rec("cms", r.get("FACILITY ID"), r.get("FACILITY NAME"), None, "hospital", st, r.get("ZIP CODE"), r.get("CITY/TOWN"), r.get("ADDRESS"), county=r.get("COUNTY/PARISH"), size=300))
    return out


def overture_release():
    xml = get("https://overturemaps-us-west-2.s3.us-west-2.amazonaws.com/?list-type=2&prefix=release/&delimiter=/").decode()
    rels = sorted(re.findall(r"<Prefix>release/([0-9][0-9A-Za-z.-]*)/</Prefix>", xml))
    return rels[-1]


def overture_licence():
    try:
        page = get("https://docs.overturemaps.org/attribution/").decode("utf-8", "replace")
        return "CDLA Permissive" in page or "CDLA-Permissive" in page
    except Exception:
        return None


def read_overture(con, states, seconds, out_path):
    release = overture_release()
    src = f"s3://overturemaps-us-west-2/release/{release}/theme=places/type=place/*.parquet"
    cols = {r[0]: str(r[1]) for r in con.execute(f"describe select * from read_parquet('{src}') limit 0").fetchall()}
    cat = []
    if "basic_category" in cols:
        cat.append("basic_category")
    if "taxonomy" in cols:
        cat.append("taxonomy.primary")
    if "categories" in cols:
        cat.append("categories.primary")
    cat_expr = f"coalesce({', '.join(cat)})" if cat else "null"
    op = "and coalesce(operating_status, 'open') = 'open'" if "operating_status" in cols else ""
    brand = "brand.names.primary" if "brand" in cols else "null"
    ds = "sources[1].dataset" if "sources" in cols else "null"
    st_list = ",".join(f"'{s}'" for s in states)
    # The states' box (the lower 48's for a state with none listed), US addresses only; the state from the address, else ZIP3.
    boxes = [BOX.get(s, US48) for s in states]
    xs = (min(b[0] for b in boxes), max(b[2] for b in boxes))
    ys = (min(b[1] for b in boxes), max(b[3] for b in boxes))
    q = f"""
      copy (
        select id, names.primary as name, websites[1] as website, {cat_expr} as category,
          addresses[1].region as region, addresses[1].postcode as postcode, addresses[1].locality as city, addresses[1].freeform as address,
          (bbox.ymin + bbox.ymax) / 2 as lat, (bbox.xmin + bbox.xmax) / 2 as lon, {brand} as brand, confidence, {ds} as dataset
        from read_parquet('{src}')
        where bbox.xmin between {xs[0]} and {xs[1]} and bbox.ymin between {ys[0]} and {ys[1]}
          and addresses[1].country = 'US' and names.primary is not null {op}
          and not regexp_matches(lower(coalesce({cat_expr}, '')), '{NOT_EMPLOYER}')
          and coalesce({cat_expr}, '') <> ''
      ) to '{out_path}' (format parquet, compression zstd)
    """
    timer = threading.Timer(seconds, con.interrupt)
    timer.start()
    try:
        con.execute(q)
    finally:
        timer.cancel()
    return release


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", required=True)
    ap.add_argument("--prev", default="")
    ap.add_argument("--states", default=",".join(EAST))
    ap.add_argument("--sources", default="overture,fdic,ipeds,ncua,cms")
    ap.add_argument("--seconds", type=int, default=2400)
    ap.add_argument("--shortlist", type=int, default=25000)
    a = ap.parse_args()
    import duckdb
    states = [s.strip().upper() for s in a.states.split(",") if re.match(r"^\s*[A-Za-z]{2}\s*$", s)]
    want = [s.strip() for s in a.sources.split(",") if s.strip() in LIC]
    os.makedirs(a.out, exist_ok=True)
    work = os.path.join(a.out, ".work")
    os.makedirs(work, exist_ok=True)
    # On disk, spilling to disk past the memory limit: the East Coast is millions of rows on a 16 GB runner.
    con = duckdb.connect(os.path.join(work, "cold.duckdb"))
    con.execute("set threads=4")
    con.execute("set memory_limit='8GB'")
    con.execute(f"set temp_directory='{os.path.join(work, 'spill')}'")
    con.execute("set preserve_insertion_order=false")
    man = {"started": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "states": states, "sources": {}, "licences": {k: {"licence": v[1], "attribution": v[2]} for k, v in LIC.items() if k in want}}
    small = []
    for s in want:
        t0, b0, r0 = time.time(), rx_bytes(), BYTES["requests"]
        info = {}
        try:
            if s == "overture":
                con.execute("install httpfs; load httpfs; set s3_region='us-west-2'")
                path = os.path.join(work, "overture.parquet")
                rel = read_overture(con, states, a.seconds, path)
                lic_ok = overture_licence()
                info.update(release=rel, licence_confirmed=lic_ok)
                man["licences"]["overture"]["release"] = rel
                man["licences"]["overture"]["confirmed_on_attribution_page"] = lic_ok
            elif s == "fdic":
                small += read_fdic(states)
            elif s == "ipeds":
                small += read_ipeds(set(states))
            elif s == "ncua":
                small += read_ncua(set(states))
            elif s == "cms":
                small += read_cms(set(states))
            info["ok"] = True
        except Exception as e:
            info.update(ok=False, error=str(e)[:120])
        info.update(seconds=round(time.time() - t0, 1), bytes_in=rx_bytes() - b0, requests=BYTES["requests"] - r0)
        man["sources"][s] = info
        print(f"{s}: {'read' if info.get('ok') else 'not read (' + info.get('error', '') + ')'} in {info['seconds']} s, {round(info['bytes_in'] / 1048576, 1)} MB in, {info['requests']} request(s)", flush=True)
    t1 = time.time()
    # Every record in one table, the same columns whatever the source.
    small_path = os.path.join(work, "small.ndjson")
    with open(small_path, "w") as f:
        for r in small:
            f.write(json.dumps(r) + "\n")
    parts = []
    if small:
        parts.append(f"select * from read_json('{small_path}', columns={{location_id:'varchar',source:'varchar',source_id:'varchar',lic:'varchar',licence:'varchar',attribution:'varchar',dataset:'varchar',name:'varchar',website:'varchar',domain:'varchar',category:'varchar',state:'varchar',zip:'varchar',zip3:'varchar',county:'varchar',city:'varchar',address:'varchar',lat:'double',lon:'double',size_hint:'bigint',brand:'varchar',confidence:'double'}})")
    ov = os.path.join(work, "overture.parquet")
    if os.path.exists(ov) and not man["sources"].get("overture", {}).get("ok"):
        # Stopped at the time budget or failed part-way: a half-written file is never read.
        os.remove(ov)
    if os.path.exists(ov):
        con.execute("create table z3 (a int, b int, st varchar)")
        con.executemany("insert into z3 values (?, ?, ?)", Z3)
        con.execute("create table stn (n varchar, st varchar)")
        con.executemany("insert into stn values (?, ?)", list(NAMES.items()))
        lic = LIC["overture"]
        host = r"regexp_replace(lower(regexp_extract(coalesce(website, ''), '^(?:[a-zA-Z]+://)?([^/?#:]+)', 1)), '\.$', '')"
        dom = f"regexp_replace({host}, '^(www[0-9]?|careers?|jobs?|employment|hr|recruiting|apply|talent|work)\\.', '')"
        own = f"case when regexp_matches({host}, '^[a-z0-9.-]+\\.[a-z]{{2,}}$') and not regexp_matches({host}, '{NOT_OWN_SQL}') then {dom} end"
        z = "regexp_replace(coalesce(postcode, ''), '[^0-9]', '', 'g')"
        parts.append(f"""select 'overture:' || o.id, 'overture', o.id, '{lic[0]}', '{lic[1]}', '{lic[2]}', o.dataset, o.name, o.website, {own}, o.category,
          coalesce(case when regexp_matches(upper(coalesce(o.region, '')), '^(US-)?[A-Z]{{2}}$') then right(upper(o.region), 2) end, (select st from stn where stn.n = lower(o.region)), (select st from z3 where try_cast(substr({z}, 1, 3) as int) between z3.a and z3.b)),
          nullif(substr({z}, 1, 5), ''), nullif(substr({z}, 1, 3), ''), null, o.city, o.address, o.lat, o.lon, 0, o.brand, o.confidence from read_parquet('{ov}') o""")
    if not parts:
        print("nothing read")
        sys.exit(1)
    st_list = ",".join(f"'{s}'" for s in states)
    con.execute(f"create table loc as select * from ({' union all '.join(parts)}) t(location_id, source, source_id, lic, licence, attribution, dataset, name, website, domain, category, state, zip, zip3, county, city, address, lat, lon, size_hint, brand, confidence) where state in ({st_list}) and coalesce(name, '') <> ''")
    con.execute("update loc set zip = nullif(zip, ''), zip3 = nullif(zip3, '')")
    con.execute("alter table loc add column rec_hash varchar")
    con.execute("update loc set rec_hash = md5(concat_ws('|', name, website, category, zip, address, city, size_hint::varchar))")
    # A source's id held once (a place read twice where boxes or files overlap): the same row chosen every run.
    dup_ids = con.execute("select count(*) - count(distinct location_id) from loc").fetchone()[0]
    if dup_ids:
        con.execute("create or replace table loc as select * from loc qualify row_number() over (partition by location_id order by rec_hash) = 1")
    man["duplicate_ids_dropped"] = dup_ids
    # One employer, many locations: its own domain, else its name in its state.
    con.execute(r"""alter table loc add column employer_key varchar""")
    con.execute(r"""update loc set employer_key = case when domain is not null then 'd:' || domain else 'n:' || regexp_replace(lower(name), '[^a-z0-9]+', ' ', 'g') || '|' || state end""")
    classes = " ".join(f"when regexp_matches(lower(coalesce(category,'')), '{p}') then '{c}'" for p, c, _ in CLASS)
    weights = " ".join(f"when regexp_matches(lower(coalesce(category,'')), '{p}') then {w}" for p, _, w in CLASS)
    # The employer's state: where most of its locations are (two small steps, not a mode per employer: memory stays flat).
    con.execute("create table es as select employer_key, state, count(*) as n from loc group by 1, 2")
    con.execute("create table est as select employer_key, arg_max(state, n) as state, list(state order by n desc) as states from es group by 1")
    con.execute(f"""create table emp as
      select g.*, est.state, est.states from (
        select employer_key, min(name) as name, min(domain) as domain, min(website) as website,
          count(*) as locations, list(distinct source) as sources, list(distinct lic) as lics,
          min(category) as category, arg_max(case {classes} else 'other' end, case {weights} else 0.4 end) as class, max(case {weights} else 0.4 end) as class_weight,
          max(size_hint) as size_hint, max(confidence) as confidence, min(brand) as brand
        from loc group by employer_key) g join est using (employer_key)""")
    con.execute("drop table es")
    con.execute("drop table est")
    # The careers-page check is tried first where it is most likely to find one: a website,
    # the owner's regions (NJ, then NY/PA, then the rest of the East Coast), size and kind.
    con.execute("""alter table emp add column promise double""")
    con.execute("""update emp set promise = round(100 * (case when domain is null then 0 else 1 end) * (
        0.35 * case when state = 'NJ' then 1 when state in ('NY','PA') then 0.8 else 0.5 end
      + 0.25 * least(1, ln(1 + locations) / ln(50))
      + 0.15 * least(1, ln(1 + coalesce(size_hint, 0)) / ln(5000))
      + 0.15 * class_weight
      + 0.10 * coalesce(confidence, 0.5)), 1)""")
    ingest_s = round(time.time() - t1, 1)
    # Files: one per licence class and state (only what changed is replaced when published).
    t2 = time.time()
    files = {}
    for (lic, st) in con.execute("select distinct lic, state from loc order by 1, 2").fetchall():
        p = os.path.join(a.out, f"loc-{lic}-{st}.parquet")
        con.execute(f"copy (select * exclude (lic) from loc where lic = '{lic}' and state = '{st}' order by zip3, employer_key) to '{p}' (format parquet, compression zstd, row_group_size 20000)")
        files[os.path.basename(p)] = con.execute(f"select md5(string_agg(rec_hash, '' order by location_id)) from loc where lic = '{lic}' and state = '{st}'").fetchone()[0]
    for (st,) in con.execute("select distinct state from emp order by 1").fetchall():
        p = os.path.join(a.out, f"emp-{st}.parquet")
        con.execute(f"copy (select * from emp where state = '{st}' order by promise desc) to '{p}' (format parquet, compression zstd, row_group_size 20000)")
        files[os.path.basename(p)] = con.execute(f"select md5(string_agg(employer_key || ':' || locations::varchar || ':' || coalesce(domain, ''), '' order by employer_key)) from emp where state = '{st}'").fetchone()[0]
    sl = con.execute(f"select name, domain, state, sources[1] as source, category, class, locations, size_hint, promise from emp where domain is not null order by promise desc limit {int(a.shortlist)}").fetchall()
    with gzip.open(os.path.join(a.out, "shortlist.ndjson.gz"), "wt") as f:
        for n, d, st, so, ca, cl, lo, sz, pr in sl:
            f.write(json.dumps({"name": n, "domain": d, "state": st, "source": so, "category": ca, "class": cl, "locations": lo, "size": sz, "promise": pr}) + "\n")
    short_by = {}
    for st, so, n in con.execute(f"select state, sources[1], count(*) from (select * from emp where domain is not null order by promise desc limit {int(a.shortlist)}) group by 1, 2 order by 1, 2").fetchall():
        short_by.setdefault(st, {})[so] = n
    classes_by = {}
    for st, cl, n in con.execute("select state, class, count(*) from emp group by 1, 2 order by 1, 3 desc").fetchall():
        classes_by.setdefault(st, {})[cl] = n
    man["shortlist_by_state"] = short_by
    man["classes_by_state"] = classes_by
    write_s = round(time.time() - t2, 1)
    # What changed since the last snapshot (incremental: only new or changed records go out as a delta).
    changes = None
    prev = [os.path.join(a.prev, f) for f in os.listdir(a.prev)] if a.prev and os.path.isdir(a.prev) else []
    prev = [p for p in prev if os.path.basename(p).startswith("loc-") and p.endswith(".parquet")]
    if prev:
        prev_list = ", ".join("'" + p.replace("'", "''") + "'" for p in prev)
        con.execute(f"create table prev as select location_id, min(rec_hash) as rec_hash, any_value(state) as state from read_parquet([{prev_list}], union_by_name=true) where state in ({st_list}) group by 1")
        changes = {}
        for st, new, changed, same in con.execute("select l.state, count(*) filter (where p.location_id is null), count(*) filter (where p.rec_hash <> l.rec_hash), count(*) filter (where p.rec_hash = l.rec_hash) from loc l left join prev p using (location_id) group by 1 order by 1").fetchall():
            changes[st] = {"new": new, "changed": changed, "unchanged": same}
        for st, gone in con.execute("select p.state, count(*) from prev p anti join loc l using (location_id) group by 1").fetchall():
            changes.setdefault(st, {})["gone"] = gone
        for (st,) in con.execute("select distinct l.state from loc l left join prev p using (location_id) where p.location_id is null or p.rec_hash <> l.rec_hash").fetchall():
            con.execute(f"copy (select l.* from loc l left join prev p using (location_id) where l.state = '{st}' and (p.location_id is null or p.rec_hash <> l.rec_hash)) to '{os.path.join(a.out, f'delta-{st}.parquet')}' (format parquet, compression zstd)")
    # Counted apart, per state: business locations, unique employers, with a website.
    by_state = {}
    for st, locs, emps, web in con.execute("select l.state, count(*), count(distinct l.employer_key), count(distinct l.employer_key) filter (where l.domain is not null) from loc l group by 1 order by 1").fetchall():
        by_state[st] = {"locations": locs, "employers": emps, "employers_with_website": web}
    by_src = {}
    for so, st, n in con.execute("select source, state, count(*) from loc group by 1, 2 order by 1, 2").fetchall():
        by_src.setdefault(so, {})[st] = n
    tot = con.execute("select count(*), count(distinct employer_key), count(distinct employer_key) filter (where domain is not null) from loc").fetchone()
    region = {}
    for name, sts in (("NJ", ["NJ"]), ("NY", ["NY"]), ("PA", ["PA"]), ("east_coast", states)):
        r = con.execute(f"select count(*), count(distinct employer_key), count(distinct employer_key) filter (where domain is not null) from loc where state in ({','.join(repr(s) for s in sts)})").fetchone()
        region[name] = {"locations": r[0], "employers": r[1], "employers_with_website": r[2]}
    # Query speed on the files as written.
    glob = os.path.join(a.out, "loc-*.parquet")
    eglob = os.path.join(a.out, "emp-*.parquet")
    qs = {
        "count by state": f"select state, count(*) from read_parquet('{glob}') group by 1",
        "NJ zip3 070 locations": f"select count(*) from read_parquet('{glob}') where state = 'NJ' and zip3 = '070'",
        "NJ top 500 by promise": f"select name, domain from read_parquet('{eglob}') where state = 'NJ' and domain is not null order by promise desc limit 500",
        "one domain (dedup)": f"select count(*) from read_parquet('{eglob}') where domain = 'example.com'",
        "east coast employers with website": f"select count(*) from read_parquet('{eglob}') where domain is not null",
    }
    qms = {}
    for k, sql in qs.items():
        t = time.time()
        duckdb.connect().execute(sql).fetchall()
        qms[k] = round((time.time() - t) * 1000)
    size = {f: os.path.getsize(os.path.join(a.out, f)) for f in os.listdir(a.out) if os.path.isfile(os.path.join(a.out, f))}
    man.update(
        finished=time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), totals={"locations": tot[0], "employers": tot[1], "employers_with_website": tot[2], "shortlist": len(sl)},
        regions=region, by_state=by_state, by_source=by_src, changes=changes, files=files, bytes={k: v for k, v in size.items()},
        size_mb={"locations": round(sum(v for k, v in size.items() if k.startswith("loc-")) / 1048576, 1), "employers": round(sum(v for k, v in size.items() if k.startswith("emp-")) / 1048576, 1), "shortlist": round(size.get("shortlist.ndjson.gz", 0) / 1048576, 2)},
        seconds={"combine": ingest_s, "write": write_s}, query_ms=qms, http={"bytes": BYTES["http"], "requests": BYTES["requests"], "limited_429": BYTES["limited"]},
        note="Cold records are candidates: not verified employers, not actively hiring.",
    )
    con.close()
    import shutil
    shutil.rmtree(work, ignore_errors=True)
    with open(os.path.join(a.out, "manifest.json"), "w") as f:
        json.dump(man, f, indent=1)
    print(f"licences: {json.dumps(man['licences'])}")
    print(json.dumps({k: man[k] for k in ("totals", "regions", "size_mb", "seconds", "query_ms", "http", "changes", "duplicate_ids_dropped")}), flush=True)
    for so, sts in by_src.items():
        print(f"by source {so}: {sum(sts.values())} location(s); NJ {sts.get('NJ', 0)}, NY {sts.get('NY', 0)}, PA {sts.get('PA', 0)}")
    for st, r in by_state.items():
        print(f"state {st}: locations {r['locations']}, employers {r['employers']}, with website {r['employers_with_website']}; shortlist {sum(short_by.get(st, {}).values())}; kinds {json.dumps(classes_by.get(st, {}))}")


if __name__ == "__main__":
    main()
