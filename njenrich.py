# Website enrichment for the cold tier (natcold.py calls it): official websites
# for held employers with evidence of employees that have none, and better
# employee evidence. Free and licensed sources only; nothing is guessed into
# the catalogue: every website comes from the organisation's own filing or
# is verified on the organisation's own front page.
#
#   irs_990   IRS Form 990 e-file data (U.S. government work): the website the
#             organisation declared on its return (WebsiteAddressTxt) and the
#             employees it reported (TotalEmployeeCnt). Matched by EIN to the
#             IRS exempt-organisation records already held. Never read: officers,
#             compensation, preparers, schedules.
#   nces_ccd  NCES Common Core of Data, LEA directory (U.S. government work):
#             school districts with their website.
#   overture_other_name
#             a held Overture record of the same business under a slightly
#             different name or postal city (same ZIP3), carrying a website;
#             verified on the front page like a candidate.
#   name_candidate
#             domains formed from the business name (acmetool.com, ...): only
#             those that resolve are fetched, robots.txt first, one request per
#             host every 1.5 s at most, an honest User-Agent; kept only when the
#             front page names the business AND its city (or a ZIP in its ZIP3),
#             or carries Organization JSON-LD saying so, and is not a parked page.
#
# No search engine, no paid API, no key. Counts only are printed. A small
# sample of found websites (name, city, domain, the evidence) can be written
# to a private file for a hand check; natcold.yml seals it with a public key
# before anything leaves the runner.
import concurrent.futures, csv, html, io, json, os, re, socket, threading, time, urllib.error, urllib.parse, urllib.request, urllib.robotparser, zipfile

# Words that say what a business is, not which one: never enough on their own to match a page.
GENERIC = set("""and of the at for by in on a an to with group services service center centre company associates assoc partners inc llc corp co ltd
health care healthcare medical medicine dental clinic practice family home homes management solutions systems consulting enterprises enterprise
international global america american usa us national new jersey nj county city township borough state united first community church school
schools district board education foundation fund association society club trust capital holdings industries sales supply realty properties
construction contracting landscaping cleaning plumbing heating electric electrical roofing painting auto repair transport transportation
logistics restaurant pizza deli cafe bar grill salon spa nails beauty insurance financial agency office offices store shop market services""".split())
PARKED = re.compile(r"domain (name )?(is |may be )?for sale|buy this domain|this domain (has been|is) (registered|parked)|parked (free|domain|by)|sedoparking|hugedomains|"
                    r"dan\.com|afternic|godaddy\.com/domains|domain parking|account (has been )?suspended|this site can.t be reached|default web site page|"
                    r"welcome to nginx|apache2 (ubuntu|debian) default page|it works!|index of /|coming soon|under construction|website is currently unavailable", re.I)
TLDS_PROFIT = ("com", "net")
TLDS_NONPROFIT = ("org", "com")
LISTING = re.compile(r"(^|\.)(yelp|facebook|linkedin|bbb|manta|yellowpages|mapquest|chamberofcommerce|bizapedia|opencorporates|zoominfo|indeed|glassdoor|google|bing|"
                     r"wikipedia|instagram|twitter|x|youtube|tiktok|nextdoor|angi|houzz|thumbtack|guidestar|candid|charitynavigator|propublica|healthgrades|vitals|zocdoc|npino|npiprofile)\.[a-z.]+$")
STATS = {}


def stat(k, n=1):
    STATS[k] = STATS.get(k, 0) + n


def tokens(nn):
    return [t for t in str(nn or "").split() if t]


def distinctive(nn):
    return [t for t in tokens(nn) if t not in GENERIC and len(t) > 1]


def candidates(nn, nonprofit=False, limit=4):
    """Domains formed from a normalised name: joined, hyphenated, with 'nj'; .org first for a nonprofit. Never for a name with no distinctive word."""
    t = tokens(nn)
    if not distinctive(nn) or not t or len("".join(t)) < 4 or len(t) > 6:
        return []
    joined, hyph = "".join(t), "-".join(t)
    core = [x for x in t if x not in ("and", "of", "the")]
    tl = TLDS_NONPROFIT if nonprofit else TLDS_PROFIT
    out = [f"{joined}.{tl[0]}", f"{joined}.{tl[1]}", f"{joined}nj.{tl[0]}", f"{hyph}.{tl[0]}" if len(t) > 1 else None, f"{''.join(core)}.{tl[0]}" if core != t else None]
    seen, res = set(), []
    for d in out:
        if d and d not in seen and len(d) <= 63:
            seen.add(d)
            res.append(d)
    return res[:limit]


def page_text(raw):
    t = re.sub(r"(?is)<(script|style|noscript|svg)[^>]*>.*?</\1>", " ", raw)
    t = re.sub(r"(?s)<[^>]+>", " ", t)
    return re.sub(r"\s+", " ", html.unescape(t)).strip()


def jsonld_orgs(raw):
    out = []
    for m in re.finditer(r'(?is)<script[^>]+application/ld\+json[^>]*>(.*?)</script>', raw):
        try:
            j = json.loads(m.group(1).strip())
        except Exception:
            continue
        stack = [j]
        while stack:
            x = stack.pop()
            if isinstance(x, list):
                stack += x
            elif isinstance(x, dict):
                if "@graph" in x:
                    stack.append(x["@graph"])
                ty = x.get("@type")
                ty = " ".join(ty) if isinstance(ty, list) else str(ty or "")
                if re.search(r"Organization|LocalBusiness|Corporation|School|Hospital|MedicalOrganization|NGO|GovernmentOrganization|Store|Restaurant|Dentist|Physician|LegalService|FinancialService", ty):
                    a = x.get("address") or {}
                    a = a[0] if isinstance(a, list) and a else a
                    out.append({"name": str(x.get("name") or ""), "locality": str((a or {}).get("addressLocality") or "") if isinstance(a, dict) else "", "region": str((a or {}).get("addressRegion") or "") if isinstance(a, dict) else ""})
    return out


def phrase_in(words, text):
    """All the words in order, a few words apart at most, or joined ('acmetool')."""
    if not words:
        return False
    low = " " + re.sub(r"[^a-z0-9]+", " ", text.lower()) + " "
    if " " + " ".join(words) + " " in low or "".join(words) in low.replace(" ", ""):
        return True
    return re.search(r"\b" + r"\b(?:\W+\w+){0,3}?\W+\b".join(re.escape(w) for w in words) + r"\b", low) is not None


STATE_MARK = re.compile(r"\b(NJ|N\.J\.|New Jersey)\b")


def registrable(host):
    """The registrable part of a host name (example.com, example.nj.us): two labels, three under a known second level."""
    p = str(host or "").lower().rstrip(".").split(".")
    if len(p) >= 3 and len(p[-1]) == 2 and p[-2] in ("co", "com", "org", "net", "gov", "edu", "k12", "state", "nj", "ny", "pa"):
        return ".".join(p[-3:])
    return ".".join(p[-2:])


def verify(raw, nn, city, zip3, state="NJ"):
    """(ok, why, evidence): the page names the business AND its place, or its Organization JSON-LD does; never a parked page.
    Its place: a ZIP in its ZIP3 (NJ's ZIP3s are NJ's alone), or its city named apart from the business's own name together with NJ / New Jersey
    (a city is never taken from the name itself: "Spring Lake Golf Club" names Spring Lake; nor from another state's town of the same name)."""
    text = page_text(raw[:400000])
    title = (re.search(r"(?is)<title[^>]*>(.*?)</title>", raw) or [None, ""])[1]
    title = re.sub(r"\s+", " ", html.unescape(title or "")).strip()[:150]
    if len(text) < 80:
        return False, "empty page", {"title": title}
    if PARKED.search(text[:5000]) or PARKED.search(title):
        return False, "parked or placeholder page", {"title": title}
    words = [t for t in tokens(nn) if t not in ("and", "of", "the")]
    dist = distinctive(nn)
    cityw = tokens(re.sub(r"[^a-z0-9]+", " ", str(city or "").lower()))
    marked = STATE_MARK.search(text) is not None
    for o in jsonld_orgs(raw):
        on = re.sub(r"[^a-z0-9]+", " ", o["name"].lower())
        if dist and all(re.search(rf"\b{re.escape(w)}\b", on) for w in dist) and (o["region"].strip().upper() in (state, "NEW JERSEY", "N.J.") or (cityw and phrase_in(cityw, o["locality"]) and marked)):
            return True, "Organization JSON-LD names it and its place", {"title": title, "jsonld": o}
    named = phrase_in(words, title + " " + text)
    if not named:
        return False, "name not on the page", {"title": title}
    # The city looked for in the text with the business's own name taken out.
    rest = re.sub(r"(?i)\b" + r"\W+".join(re.escape(w) for w in words) + r"\b", " ", text) if words else text
    placed = bool(cityw) and phrase_in(cityw, rest) and marked
    zipm = re.search(rf"\b{re.escape(zip3)}\d\d(-\d{{4}})?\b", text) if zip3 else None
    if not (placed or zipm):
        return False, "name on the page, not its place", {"title": title}
    i = text.lower().find(words[0]) if words else -1
    snip = text[max(0, i - 40): i + 120] if i >= 0 else ""
    j = text.lower().find(" ".join(cityw)) if placed else (zipm.start() if zipm else -1)
    where = text[max(0, j - 60): j + 60] if j >= 0 else ""
    return True, "name and place on the front page", {"title": title, "name_snippet": snip, "place_snippet": where}


class Fetcher:
    """Robots-first, one request per host every `gap` seconds at most, bounded bodies, an honest User-Agent."""

    def __init__(self, ua, gap=1.5, timeout=10, max_bytes=400000):
        self.ua, self.gap, self.timeout, self.max_bytes = ua, gap, timeout, max_bytes
        self.last, self.robots, self.lock = {}, {}, threading.Lock()

    def _wait(self, host):
        with self.lock:
            t = self.last.get(host, 0)
            now = time.time()
            at = max(now, t + self.gap)
            self.last[host] = at
        if at > now:
            time.sleep(at - now)

    def _get(self, url):
        host = urllib.parse.urlsplit(url).hostname or ""
        self._wait(host)
        stat("requests")
        req = urllib.request.Request(url, headers={"User-Agent": self.ua, "Accept": "text/html,application/xhtml+xml;q=0.9,*/*;q=0.5", "Accept-Language": "en"})

        class NoRedirect(urllib.request.HTTPRedirectHandler):
            def redirect_request(self, *a, **k):
                return None
        op = urllib.request.build_opener(NoRedirect)
        try:
            with op.open(req, timeout=self.timeout) as r:
                return r.status, dict(r.headers), r.read(self.max_bytes)
        except urllib.error.HTTPError as e:
            return e.code, dict(e.headers or {}), b""

    def allowed(self, scheme, host):
        if host in self.robots:
            return self.robots[host]
        ok = True
        try:
            st, _, body = self._get(f"{scheme}://{host}/robots.txt")
            if st == 200 and body:
                rp = urllib.robotparser.RobotFileParser()
                rp.parse(body.decode("utf-8", "replace").splitlines())
                ok = rp.can_fetch(self.ua, f"{scheme}://{host}/") and rp.can_fetch("ApplyNow", f"{scheme}://{host}/")
            elif st in (401, 403):
                ok = False
        except Exception:
            ok = True
        self.robots[host] = ok
        return ok

    def front(self, domain):
        """The front page (https, else http), redirects followed by hand (robots and pacing for each host). (final_domain, html) or (None, why)."""
        for scheme in ("https", "http"):
            url, hops = f"{scheme}://{domain}/", 0
            try:
                while hops < 4:
                    p = urllib.parse.urlsplit(url)
                    if not self.allowed(p.scheme, p.hostname):
                        stat("robots refused")
                        return None, "robots.txt refuses"
                    st, hd, body = self._get(url)
                    loc = hd.get("Location") or hd.get("location")
                    if st in (301, 302, 303, 307, 308) and loc:
                        url = urllib.parse.urljoin(url, loc)
                        hops += 1
                        continue
                    if st == 200:
                        host = urllib.parse.urlsplit(url).hostname or domain
                        return host, body.decode("utf-8", "replace")
                    if st in (401, 403, 429):
                        stat(f"refused {st}")
                        return None, f"HTTP {st}"
                    break
            except Exception:
                continue
        return None, "no page"


def resolves(domain):
    try:
        socket.getaddrinfo(domain, 443, proto=socket.IPPROTO_TCP)
        return True
    except Exception:
        return False


def own_domain(host):
    h = re.sub(r"^(www\d?|m)\.", "", str(host or "").lower().rstrip("."))
    return None if (not re.match(r"^[a-z0-9.-]+\.[a-z]{2,}$", h) or LISTING.search(h)) else h


def find_sites(rows, ua, seconds=1800, concurrency=48, sample=0):
    """rows: [{key, nn, city, zip3, nonprofit, hints: [(domain, source)]}] in priority order.
    Returns ({key: (domain, source, why)}, sample list). Stops starting new rows at the time budget."""
    socket.setdefaulttimeout(8)
    t0 = time.time()
    f = Fetcher(ua)
    found, samp, tried_keys = {}, [], []
    lock = threading.Lock()

    def one(r):
        if time.time() - t0 > seconds:
            stat("not tried: time budget")
            return
        stat("employers tried")
        with lock:
            tried_keys.append(r["key"])
        tried = []
        for d, src in [(h, s) for h, s in r.get("hints", [])] + [(c, "name_candidate") for c in candidates(r["nn"], r.get("nonprofit"))]:
            if d in tried:
                continue
            tried.append(d)
            stat("candidate domains")
            if not resolves(d):
                stat("candidate domains not resolving")
                continue
            stat("candidate domains resolving")
            host, page = f.front(d)
            if not host:
                continue
            if registrable(host) != registrable(d):
                # Sent on to another site (a parent system, a payment or donation platform, a new name): not this employer's own site.
                stat("verdict: redirected to another site")
                continue
            fin = own_domain(registrable(host)) or d
            ok, why, ev = verify(page, r["nn"], r.get("city"), r.get("zip3"))
            stat(f"verdict: {why}")
            if ok:
                with lock:
                    found[r["key"]] = (fin, src, why)
                    if len(samp) < sample:
                        samp.append({"name": r.get("name"), "city": r.get("city"), "domain": fin, "source": src, "why": why, **{k: v for k, v in ev.items()}})
                stat(f"found by {src}")
                return
    with concurrent.futures.ThreadPoolExecutor(concurrency) as ex:
        list(ex.map(one, rows))
    stat("seconds", int(time.time() - t0))
    return found, samp, tried_keys


# ---- IRS Form 990 e-file: declared website and employees, by EIN ----
def parse_990(b):
    s = b.decode("utf-8", "replace") if isinstance(b, (bytes, bytearray)) else str(b)
    g = lambda tag: (re.search(rf"<(?:\w+:)?{tag}>([^<]*)</", s) or [None, None])[1]
    emp = g("TotalEmployeeCnt") or g("EmployeeCnt")
    return {"ein": g("EIN"), "website": (g("WebsiteAddressTxt") or "").strip() or None, "employees": int(emp) if emp and emp.strip().isdigit() else None,
            "state": g("StateAbbreviationCd"), "return_type": g("ReturnTypeCd"), "tax_year": g("TaxYr")}


def domain_from_site(site):
    t = str(site or "").strip().lower()
    if not t or t in ("n/a", "na", "none", "0") or "@" in t:
        return None
    t = re.sub(r"^https?://", "", t).split("/")[0].split("?")[0].split(":")[0]
    return own_domain(t)


def read_990(get, eins, work, ua, seconds=1500, years=2):
    """{ein: {website, employees, tax_year}} for the EINs given, from the latest e-file years on irs.gov (index first, then only the batches that hold them)."""
    t0 = time.time()
    page = get("https://www.irs.gov/charities-non-profits/form-990-series-downloads").decode("utf-8", "replace")
    links = sorted(set(re.findall(r'https://apps\.irs\.gov/pub/epostcard/990/xml/(\d{4})/([A-Za-z0-9_.-]+\.(?:zip|csv))', page)))
    by_year = {}
    for y, f in links:
        by_year.setdefault(int(y), []).append(f)
    out, info = {}, {"years": [], "zips_read": 0, "returns_read": 0}
    for y in sorted(by_year, reverse=True)[:years + 1]:
        if len(info["years"]) >= years:
            break
        base = f"https://apps.irs.gov/pub/epostcard/990/xml/{y}/"
        idx = next((f for f in by_year[y] if f.lower().startswith("index") and f.endswith(".csv")), f"index_{y}.csv")
        try:
            rows = list(csv.DictReader(io.StringIO(get(base + idx).decode("latin1"))))
        except Exception as e:
            info.setdefault("errors", []).append(f"{y} index: {str(e)[:40]}")
            continue
        info["years"].append(y)
        want, batches = {}, set()
        for r in rows:
            r = {str(k).strip().upper(): (v or "").strip() for k, v in r.items()}
            ein = r.get("EIN", "").zfill(9)
            if ein in eins and ein not in out and r.get("RETURN_TYPE", "").upper() in ("990", "990EZ", "990PF"):
                prev = want.get(r.get("OBJECT_ID"))
                want[r.get("OBJECT_ID")] = ein
                if r.get("XML_BATCH_ID"):
                    batches.add(r["XML_BATCH_ID"])
        zips = [f for f in by_year[y] if f.endswith(".zip") and (not batches or any(b in f for b in batches))]
        info[f"wanted_{y}"] = len(want)
        for zf in zips:
            if time.time() - t0 > seconds:
                info["stopped"] = "time budget"
                break
            path = os.path.join(work, "990.zip")
            try:
                download(base + zf, path, ua)
                with zipfile.ZipFile(path) as z:
                    for n in z.namelist():
                        oid = os.path.basename(n).split("_")[0]
                        ein = want.get(oid)
                        if not ein or ein in out:
                            continue
                        r = parse_990(z.read(n))
                        info["returns_read"] += 1
                        out[ein] = {"website": r["website"], "employees": r["employees"], "tax_year": r["tax_year"]}
                info["zips_read"] += 1
            except Exception as e:
                info.setdefault("errors", []).append(f"{zf}: {str(e)[:40]}")
            finally:
                if os.path.exists(path):
                    os.remove(path)
    info["seconds"] = round(time.time() - t0, 1)
    return out, info


def signal_990(employees):
    e = employees or 0
    return 0.95 if e >= 50 else 0.85 if e >= 10 else 0.75 if e >= 1 else 0.0


# ---- NCES CCD LEA directory: school districts with their website ----
# The LEA directory files NCES has published (school year 2023-24, 2022-23, 2021-22), newest first. files.asp builds its
# list in the browser, so a plain request finds no name there; these are tried in turn and the first that answers is read.
CCD_LEA_FILES = ["ccd_lea_029_2324_w_1a_073124.zip", "ccd_lea_029_2223_w_1a_083023.zip", "ccd_lea_029_2122_w_1a_071722.zip"]


def read_ccd(get, states, work, ua):
    try:
        page = get("https://nces.ed.gov/ccd/files.asp").decode("utf-8", "replace")
    except Exception:
        page = ""
    listed = sorted(set(re.findall(r'(ccd_lea_029_\d{4}_w_[0-9a-z]+_\d{6}\.zip)', page)), reverse=True)
    names = listed + [n for n in CCD_LEA_FILES if n not in listed]
    path = os.path.join(work, "ccd.zip")
    tried, got = [], None
    for n in names:
        try:
            download("https://nces.ed.gov/ccd/Data/zip/" + n, path, ua)
            if zipfile.is_zipfile(path):
                got = n
                break
            tried.append(f"{n[12:16]}: not a zip")
        except urllib.error.HTTPError as e:
            tried.append(f"{n[12:16]}: HTTP {e.code}")
    if not got:
        raise RuntimeError("no LEA directory file answered: " + ", ".join(tried))
    out = []
    with zipfile.ZipFile(path) as z:
        member = next(n for n in z.namelist() if n.lower().endswith((".csv", ".txt")))
        text = z.read(member).decode("latin1")
    os.remove(path)
    for r in csv.DictReader(io.StringIO(text), delimiter="\t" if text[:2000].count("\t") > text[:2000].count(",") else ","):
        r = {str(k).strip().upper(): (v or "").strip() for k, v in r.items()}
        st = r.get("ST") or r.get("LSTATE") or r.get("STATE")
        if st not in states or (r.get("SY_STATUS_TEXT") or "Open").lower() not in ("open", "added", "new", "changed boundary/agency", "reopened"):
            continue
        out.append({"id": r.get("LEAID"), "name": r.get("LEA_NAME"), "website": r.get("WEBSITE"), "city": r.get("LCITY"), "state": st, "zip": r.get("LZIP"), "type": r.get("LEA_TYPE_TEXT")})
    return out, {"file": got, "listed_on_page": len(listed), "tried": tried}


def download(url, path, ua, chunk=1 << 22):
    req = urllib.request.Request(url, headers={"User-Agent": ua, "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=300) as r, open(path, "wb") as f:
        while True:
            b = r.read(chunk)
            if not b:
                break
            f.write(b)


def _ccd_selftest():
    """read_ccd with no network: files.asp refuses, the newest pinned file is missing, the next one is read."""
    import tempfile
    global download
    csv_text = ("SCHOOL_YEAR,ST,LEA_NAME,LEAID,LCITY,LZIP,PHONE,WEBSITE,SY_STATUS_TEXT,LEA_TYPE_TEXT\n"
                "2022-2023,NJ,Red Bank Borough School District,3413500,RED BANK,07701,(732) 555-0100,http://www.rbb.k12.nj.us,Open,Regular local school district\n"
                "2022-2023,NJ,Old Closed District,3400001,TRENTON,08608,,,Closed,Regular local school district\n"
                "2022-2023,NY,Albany City School District,3600001,ALBANY,12207,,http://www.albanyschools.org,Open,Regular local school district\n")

    def fake(url, path, ua):
        if "_2324_" in url:
            raise urllib.error.HTTPError(url, 404, "Not Found", None, None)
        with zipfile.ZipFile(path, "w") as z:
            z.writestr("ccd_lea_029_2223_w_1a_083023.csv", csv_text)

    def no_page(url):
        raise urllib.error.HTTPError(url, 403, "Forbidden", None, None)
    real, download = download, fake
    try:
        with tempfile.TemporaryDirectory() as d:
            rows, info = read_ccd(no_page, {"NJ"}, d, "test")
    finally:
        download = real
    return [[[r["name"], r["website"], r["city"], r["zip"], sorted(r)] for r in rows], info["file"], info["tried"]]


def selftest():
    shore = '<html><head><title>Shore Health | Red Bank, NJ</title></head><body><p>Shore Health serves families at 1 Main St, Red Bank, NJ 07701.</p>' + "x " * 50 + '</body></html>'
    other_place = '<html><head><title>Shore Health</title></head><body><p>Shore Health, Portland, Oregon 97201.</p>' + "x " * 50 + '</body></html>'
    parked = '<html><head><title>shorehealth.com</title></head><body>This domain is for sale! Buy this domain today. Shore Health Red Bank' + "x " * 50 + '</body></html>'
    ld = ('<html><head><title>Welcome</title><script type="application/ld+json">{"@context":"https://schema.org","@type":"MedicalOrganization","name":"Acme Tool Works",'
          '"address":{"@type":"PostalAddress","addressLocality":"Edison","addressRegion":"NJ"}}</script></head><body>' + "y " * 60 + '</body></html>')
    z = '<html><title>Acme Tool</title><body>Acme Tool, 12 Oak Ave, Suite 3, 08817 ' + "y " * 60 + '</body></html>'
    golf = '<html><title>Spring Lake Golf Club</title><body>Spring Lake Golf Club, Middle Island, NY 11953. ' + "y " * 60 + '</body></html>'
    denver = '<html><title>Beacon Property Management</title><body>Beacon Property Management serves Denver, Lakewood, Aurora, Colorado. ' + "y " * 60 + '</body></html>'
    return {
        "candidates": [candidates("acme tool"), candidates("shore health", nonprofit=True), candidates("family dental"), candidates("smith and jones")],
        "verify": [verify(shore, "shore health", "Red Bank", "077")[:2], verify(other_place, "shore health", "Red Bank", "077")[:2], verify(parked, "shore health", "Red Bank", "077")[:2],
                   verify(ld, "acme tool works", "Edison", "088")[:2], verify(z, "acme tool", "Edison", "088")[:2],
                   verify(golf, "spring lake golf club", "Spring Lake", "077")[:2], verify(denver, "beacon property management", "Lakewood", "087")[:2]],
        "registrable": [registrable("getcare.hackensackmeridianhealth.org"), registrable("www.acmetool.com"), registrable("twp.middletown.nj.us")],
        "own": [own_domain("www.acmetool.com"), own_domain("acme.yelp.com"), domain_from_site("HTTP://WWW.SHOREHEALTH.ORG/about"), domain_from_site("N/A")],
        "p990": parse_990(b'<Return><ReturnHeader><ReturnTypeCd>990</ReturnTypeCd><TaxYr>2024</TaxYr><Filer><EIN>221234567</EIN><USAddress><StateAbbreviationCd>NJ</StateAbbreviationCd></USAddress></Filer></ReturnHeader>'
                          b'<ReturnData><IRS990><WebsiteAddressTxt>www.shorehealth.org</WebsiteAddressTxt><TotalEmployeeCnt>312</TotalEmployeeCnt></IRS990></ReturnData></Return>'),
        "signal990": [signal_990(312), signal_990(12), signal_990(1), signal_990(0)],
        "ccd": _ccd_selftest(),
    }


if __name__ == "__main__":
    import sys
    if "--selftest" in sys.argv:
        print(json.dumps(selftest()))
