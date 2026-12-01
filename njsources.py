# New Jersey sources for the catalogue's cold tier (natcold.py calls these).
#
# Each source is public, free and needs no key. Each record goes through
# natcold.py's own minimisation (PERSON_RULE, dropped columns), dedup,
# manifest, NOTICE and --verify, exactly as the Overture/FDIC/IPEDS/NCUA/CMS
# records do. Each record carries a genuine-employer signal (0-1) and the
# kind of evidence behind it, so the shortlist sorts on what is known about
# the employer, never on how many records were read.
#
#   irs_eo      IRS Exempt Organizations Business Master File extract, one
#               CSV per state (irs.gov/pub/irs-soi/eo_<st>.csv). U.S.
#               government work. Kept: organisations reporting revenue of
#               $100,000 or more (smaller ones rarely have paid staff).
#               Never read: ICO ("in care of", a person), street.
#   sba_ppp     SBA Paycheck Protection Program loan data (data.sba.gov,
#               FOIA release, 2020-21). U.S. government work. Kept: jobs
#               reported 2 or more, and not a sole proprietor, self-employed
#               individual or independent contractor. Never read: address,
#               race, ethnicity, gender, veteran status, lender, amounts.
#               Dated evidence (2020-21): a signal, not proof the business
#               still operates.
#   nppes       CMS NPPES NPI organisation records ONLY (entity type 2;
#               type 1 individuals are skipped before a field is parsed).
#               U.S. government work. Kept: facility and group taxonomies
#               (hospitals, nursing, home health, hospice, clinics, labs,
#               pharmacies, agencies, group practices); a single
#               practitioner's organisation is dropped (counted). Never
#               read: authorized official, phones, mailing address.
#   sec         SEC EDGAR submissions bulk (company facts). U.S. government
#               work. Kept: operating companies with a business address in
#               the state and a periodic or registration filing in the last
#               two years. Individuals (insider filers) never kept.
#   cms_more    CMS Provider Data Catalog: nursing homes, home health
#               agencies, dialysis facilities. U.S. government work.
#   census_gov  U.S. Census Bureau 2020 geographic codes: NJ counties and
#               municipalities (county subdivisions) as public employers,
#               and the municipality/place -> county table behind the
#               county_area field. U.S. government work.
#
# Yardstick (counted, never records): Census County Business Patterns
# (employer establishments by county and size) and Nonemployer Statistics.
#
#   python3 -I njsources.py --selftest   parsers, dedup key, signal and
#        county rules on synthetic rows (no network, no DuckDB); JSON out
import csv, io, json, os, re, sys, time, zipfile

LIC = {
    "irs_eo": ("pd", "U.S. government work", "IRS Exempt Organizations Business Master File Extract (SOI)"),
    "sba_ppp": ("pd", "U.S. government work", "U.S. Small Business Administration, PPP loan data (FOIA, 2020-21)"),
    "nppes": ("pd", "U.S. government work", "CMS NPPES NPI registry, organisation records (entity type 2)"),
    "sec": ("pd", "U.S. government work", "SEC EDGAR company submissions"),
    "cms_more": ("pd", "U.S. government work", "CMS Provider Data Catalog (nursing homes, home health, dialysis)"),
    "census_gov": ("pd", "U.S. government work", "U.S. Census Bureau, 2020 geographic codes"),
    "nces_ccd": ("pd", "U.S. government work", "NCES Common Core of Data, LEA directory"),
}
# Sources whose records may name a person (PERSON_RULE applies to them as to Overture).
PERSONISH = ("overture", "irs_eo", "sba_ppp", "nppes", "sec")
STATE_FIPS = {"NJ": "34", "NY": "36", "PA": "42", "CT": "09", "MA": "25", "RI": "44", "NH": "33", "VT": "50", "ME": "23", "DE": "10", "MD": "24", "DC": "11", "VA": "51", "WV": "54", "NC": "37", "SC": "45", "GA": "13", "FL": "12"}
DROPS = {}


def drop(source, reason, n=1):
    DROPS.setdefault(source, {})
    DROPS[source][reason] = DROPS[source].get(reason, 0) + n


# ---- dedup key: the same business named two ways ("Acme Corp." / "ACME CORPORATION") ----
LEGAL = r"(inc|incorporated|llc|l l c|llp|lp|pllc|pc|p c|pa|p a|corp|corporation|co|company|ltd|limited|the|of nj|nj|n j)"


def norm_name(name):
    t = re.sub(r"&", " and ", str(name or "").lower())
    t = re.sub(r"[^a-z0-9]+", " ", t)
    t = re.sub(rf"(^| )({LEGAL})(?= |$)", " ", t)
    t = re.sub(rf"(^| )({LEGAL})(?= |$)", " ", t)
    return re.sub(r"\s+", " ", t).strip()


# The same, as DuckDB SQL over a column (kept equal to norm_name: the selftest compares them on fixtures).
def norm_name_sql(col):
    t = f"regexp_replace(regexp_replace(lower(coalesce({col}, '')), '&', ' and ', 'g'), '[^a-z0-9]+', ' ', 'g')"
    t = f"' ' || {t} || ' '"
    for _ in range(3):
        t = f"regexp_replace({t}, ' {LEGAL} ', ' ', 'g')"
    return f"trim(regexp_replace({t}, '\\s+', ' ', 'g'))"


def norm_city(city):
    t = re.sub(r"[^a-z0-9]+", " ", str(city or "").lower())
    t = re.sub(r"^(the )?(township|borough|city|town|village) of ", "", t.strip())
    t = re.sub(r" (township|twp|borough|boro|city|town|village|cdp)$", "", t)
    return re.sub(r"\s+", " ", t).strip()


# ---- county_area: NJ county from city (+ ZIP3 to settle a name used in several counties) ----
# Each NJ ZIP3's counties (USPS ZIP3 areas; a ZIP3 with one county settles it alone).
NJ_Z3 = {
    "070": "Essex Union Hudson Bergen Middlesex Morris Passaic Somerset", "071": "Essex", "072": "Union", "073": "Hudson",
    "074": "Bergen Passaic Morris Sussex", "075": "Passaic", "076": "Bergen", "077": "Monmouth",
    "078": "Morris Sussex Warren Hunterdon", "079": "Union Somerset Morris Hunterdon",
    "080": "Camden Gloucester Burlington Salem Ocean Atlantic", "081": "Camden", "082": "Atlantic Cape_May Burlington Cumberland",
    "083": "Cumberland Atlantic Gloucester Salem", "084": "Atlantic", "085": "Mercer Monmouth Somerset Burlington Middlesex Ocean Hunterdon",
    "086": "Mercer", "087": "Ocean Monmouth", "088": "Middlesex Somerset Hunterdon Warren", "089": "Middlesex",
}
NJ_Z3 = {k: [c.replace("_", " ") for c in v.split()] for k, v in NJ_Z3.items()}
# The owner's NJ priority, then the counties around them (allocation order in natcat.mjs).
NJ_PRIORITY = ["Monmouth", "Middlesex", "Ocean", "Mercer", "Somerset", "Union"]
NJ_AROUND = ["Burlington", "Hunterdon", "Morris", "Essex", "Atlantic", "Hudson"]


def county_table(cousub_text, place_text):
    """Census 2020 codes (pipe-delimited): municipality and place names -> {norm city: set(county)}."""
    out = {}
    for text, col in ((cousub_text, "COUSUBNAME"), (place_text, "PLACENAME")):
        lines = [l for l in str(text or "").splitlines() if l.strip()]
        if not lines:
            continue
        head = [h.strip().upper() for h in lines[0].split("|")]
        if col not in head or "COUNTYNAME" not in head:
            continue
        ci, ni = head.index("COUNTYNAME"), head.index(col)
        for l in lines[1:]:
            p = l.split("|")
            if len(p) <= max(ci, ni):
                continue
            county = re.sub(r"\s+County$", "", p[ci].strip())
            city = norm_city(p[ni])
            if city and county:
                out.setdefault(city, set()).add(county)
    return out


def county_of(city, zip3, table):
    """The one county a city (and ZIP3) points to, else None: never a guess between two."""
    z = NJ_Z3.get(str(zip3 or "")[:3], [])
    c = table.get(norm_city(city), set())
    if len(c) == 1:
        return next(iter(c))
    both = [x for x in c if x in z] if c else []
    if len(both) == 1:
        return both[0]
    if len(z) == 1 and (not c or z[0] in c):
        return z[0]
    return None


# ---- genuine-employer signal (0-1) and the evidence it rests on ----
def signal_irs(revenue):
    r = float(revenue or 0)
    return 0.95 if r >= 10e6 else 0.85 if r >= 1e6 else 0.65 if r >= 250e3 else 0.45 if r >= 100e3 else 0.0


def signal_ppp(jobs):
    j = float(jobs or 0)
    return 0.9 if j >= 50 else 0.8 if j >= 10 else 0.7 if j >= 5 else 0.6 if j >= 2 else 0.0


# NPPES taxonomy: facilities and groups (employers), else a single practitioner's organisation.
NPPES_FACILITY = [
    (r"^(282N|282E|283Q|283X|284300000X|286500000X|281P|273R|273Y|276400000X)", "hospital", 0.9),
    (r"^(314000000X|3140N|313M|311500000X|311Z|310400000X|310500000X|315D|315P|3104)", "nursing_care_facility", 0.85),
    (r"^(251E|251G|251J|251S|251K|251B|251C|251F|251T|251V|251X|253J|253Z)", "home_health_or_agency", 0.8),
    (r"^(261Q|193200000X|193400000X)", "clinic_or_group_practice", 0.65),
    (r"^(291U|292200000X|293D)", "laboratory", 0.65),
    (r"^(3336|332B|332H|332S|333600000X|335E|335G)", "pharmacy_or_supplier", 0.6),
    (r"^(3416|3418)", "ambulance_service", 0.7),
    (r"^(32|33|34)", "residential_or_support_facility", 0.6),
    (r"^(27|28|29)", "health_facility", 0.7),
]


def nppes_class(taxonomy):
    t = str(taxonomy or "").strip().upper()
    for p, c, s in NPPES_FACILITY:
        if re.match(p, t):
            return c, s
    return None, 0.0


SEC_FORMS = {"10-K", "10-Q", "20-F", "40-F", "S-1", "S-4", "10-K405", "N-CSR", "8-K", "DEF 14A"}
NAICS2 = {"11": "agriculture", "21": "mining_energy", "22": "utility", "23": "construction", "31": "manufacturing", "32": "manufacturing", "33": "manufacturing",
          "42": "wholesale", "44": "retail_store", "45": "retail_store", "48": "logistics_transportation", "49": "logistics_warehouse", "51": "information_tech",
          "52": "finance_insurance", "53": "real_estate", "54": "professional_services", "55": "management_business", "56": "staffing_business_services",
          "61": "education", "62": "health_care", "71": "arts_recreation", "72": "food_hotel_restaurant", "81": "other_services", "92": "government"}
NTEE = {"A": "nonprofit_arts", "B": "nonprofit_education", "C": "nonprofit_environment", "D": "nonprofit_animal", "E": "nonprofit_health", "F": "nonprofit_mental_health",
        "G": "nonprofit_health_disease", "H": "nonprofit_medical_research", "I": "nonprofit_legal_public_service", "J": "nonprofit_employment", "K": "nonprofit_food",
        "L": "nonprofit_housing", "M": "nonprofit_public_safety", "N": "nonprofit_recreation", "O": "nonprofit_youth", "P": "nonprofit_human_services",
        "Q": "nonprofit_international", "R": "nonprofit_civil_rights", "S": "nonprofit_community_business", "T": "nonprofit_philanthropy", "U": "nonprofit_science_tech",
        "V": "nonprofit_social_science", "W": "nonprofit_public_benefit", "X": "nonprofit_religion_related", "Y": "nonprofit_mutual_benefit", "Z": "nonprofit"}


# ---- parsers (pure: rows in, records out; the readers below only fetch) ----
def parse_irs(rows, states, rec):
    out = []
    for r in rows:
        st = r.get("STATE")
        if st not in states:
            continue
        rev = r.get("REVENUE_AMT") or r.get("INCOME_AMT") or "0"
        s = signal_irs(rev if re.match(r"^-?\d+(\.\d+)?$", str(rev)) else 0)
        if s <= 0:
            drop("irs_eo", "revenue under $100,000 or not reported (likely no paid staff)")
            continue
        if r.get("STATUS") not in (None, "", "01", "02", "12"):
            drop("irs_eo", "status not exempt-active")
            continue
        cat = NTEE.get(str(r.get("NTEE_CD") or "Z")[:1].upper(), "nonprofit")
        out.append(dict(rec("irs_eo", r.get("EIN"), r.get("NAME"), None, cat, st, r.get("ZIP"), r.get("CITY"), None, size=0, dataset="eo_bmf"), emp_signal=s, signal_kind="nonprofit filer, revenue reported"))
    return out


PPP_SOLE = re.compile(r"sole proprietor|self-employed|independent contractor", re.I)


def parse_ppp(rows, states, rec):
    """PPP rows (dicts with the columns named below only) -> records; one per business (name, ZIP3, city), the larger jobs count kept."""
    best = {}
    for r in rows:
        st = str(r.get("BorrowerState") or "").upper()
        if st not in states:
            continue
        if PPP_SOLE.search(str(r.get("BusinessType") or "")):
            drop("sba_ppp", "sole proprietor, self-employed or independent contractor")
            continue
        try:
            jobs = int(float(r.get("JobsReported") or 0))
        except ValueError:
            jobs = 0
        s = signal_ppp(jobs)
        if s <= 0:
            drop("sba_ppp", "jobs reported 0-1 (no employees beyond the owner)")
            continue
        z = re.sub(r"[^0-9]", "", str(r.get("BorrowerZip") or ""))[:5]
        k = (norm_name(r.get("BorrowerName")), z[:3], norm_city(r.get("BorrowerCity")))
        if k in best:
            drop("sba_ppp", "same business, another loan (first/second draw)")
            if jobs <= best[k][0]:
                continue
        cat = NAICS2.get(str(r.get("NAICSCode") or "")[:2], "business")
        best[k] = (jobs, dict(rec("sba_ppp", r.get("LoanNumber"), r.get("BorrowerName"), None, cat, st, z, r.get("BorrowerCity"), None, size=jobs, dataset="ppp_foia"), emp_signal=s, signal_kind="PPP 2020-21, jobs reported"))
    return [v[1] for v in best.values()]


def parse_nppes(lines, header, states, rec, practices=False):
    """NPPES CSV lines (bytes): entity type 1 (individuals) skipped on the raw line, before any field is parsed."""
    col = {h: i for i, h in enumerate(header)}
    need = ["NPI", "Entity Type Code", "Provider Organization Name (Legal Business Name)", "Provider Business Practice Location Address City Name",
            "Provider Business Practice Location Address State Name", "Provider Business Practice Location Address Postal Code", "Healthcare Provider Taxonomy Code_1", "NPI Deactivation Date", "NPI Reactivation Date"]
    if any(n not in col for n in need[:7]):
        raise RuntimeError("NPPES header changed")
    out = []
    for raw in lines:
        # '"1234567890","2",...': the entity type is the second field; an individual's line is never parsed.
        if raw[12:17] != b',"2",' and raw[11:16] != b',"2",':
            continue
        r = next(csv.reader([raw.decode("utf-8", "replace")]))
        if len(r) < len(header) - 5 or r[col["Entity Type Code"]] != "2":
            continue
        st = r[col["Provider Business Practice Location Address State Name"]].strip().upper()
        if st not in states:
            continue
        deact = r[col["NPI Deactivation Date"]].strip() if "NPI Deactivation Date" in col else ""
        react = r[col["NPI Reactivation Date"]].strip() if "NPI Reactivation Date" in col else ""
        if deact and not react:
            drop("nppes", "deactivated NPI")
            continue
        cls, s = nppes_class(r[col["Healthcare Provider Taxonomy Code_1"]])
        if not cls:
            if not practices:
                drop("nppes", "single practitioner's organisation (individual specialty taxonomy)")
                continue
            cls, s = "practice", 0.45
        out.append(dict(rec("nppes", r[col["NPI"]], r[col["Provider Organization Name (Legal Business Name)"]], None, cls, st, r[col["Provider Business Practice Location Address Postal Code"]], r[col["Provider Business Practice Location Address City Name"]], None, dataset="nppes_type2"), emp_signal=s, signal_kind="licensed health provider organisation"))
    return out


def parse_sec(obj, states, rec, since):
    """One EDGAR submissions JSON (a company) -> a record, or None (an individual, not operating, no recent filing, another state)."""
    if str(obj.get("entityType") or "").lower() != "operating":
        drop("sec", "not an operating company (individual, fund or other)")
        return None
    a = (obj.get("addresses") or {}).get("business") or {}
    st = str(a.get("stateOrCountry") or "").upper()
    if st not in states:
        return None
    rec_f = (obj.get("filings") or {}).get("recent") or {}
    forms, dates = rec_f.get("form") or [], rec_f.get("filingDate") or []
    if not any(f in SEC_FORMS and d >= since for f, d in zip(forms, dates)):
        drop("sec", "no periodic or registration filing in two years")
        return None
    sic = str(obj.get("sic") or "")
    if sic in ("6770",):
        drop("sec", "blank-check shell company")
        return None
    cat = re.sub(r"[^a-z]+", "_", str(obj.get("sicDescription") or "public_company").lower()).strip("_")[:60] or "public_company"
    return dict(rec("sec", obj.get("cik"), obj.get("name"), obj.get("website") or None, cat, st, a.get("zipCode"), a.get("city"), None, size=0, dataset="edgar_submissions"), emp_signal=0.9, signal_kind="SEC filer, operating company")


def cms_pick(r, *names):
    for n in names:
        if r.get(n):
            return r[n]
    return None


def parse_cms_more(rows, states, rec, kind):
    out = []
    for r in rows:
        st = cms_pick(r, "STATE", "PROVIDER STATE")
        if st not in states:
            continue
        name = cms_pick(r, "PROVIDER NAME", "FACILITY NAME", "PROVIDER_NAME")
        out.append(dict(rec("cms_more", f"{kind}-{cms_pick(r, 'CMS CERTIFICATION NUMBER (CCN)', 'CCN', 'PROVIDER ID', 'FEDERAL PROVIDER NUMBER')}", name, None, kind, st, cms_pick(r, "ZIP CODE", "ZIP", "PROVIDER ZIP CODE"), cms_pick(r, "CITY/TOWN", "CITY", "PROVIDER CITY"), None, size=int(float(cms_pick(r, "NUMBER OF CERTIFIED BEDS") or 0) or 0), dataset=kind), emp_signal=0.85, signal_kind="Medicare-certified facility"))
    return out


def parse_census_gov(cousub_text, rec):
    """NJ counties and municipalities (county subdivisions, active) as public employers."""
    out, seen = [], set()
    lines = [l for l in str(cousub_text or "").splitlines() if l.strip()]
    if not lines:
        return out
    head = [h.strip().upper() for h in lines[0].split("|")]
    ix = {h: i for i, h in enumerate(head)}
    for l in lines[1:]:
        p = l.split("|")
        if len(p) < len(head):
            continue
        st, county, sub, fs = p[ix["STATE"]], p[ix["COUNTYNAME"]], p[ix["COUSUBNAME"]], p[ix.get("FUNCSTAT", 0)]
        if fs and fs not in ("A", "B", "C"):
            continue
        if county not in seen:
            seen.add(county)
            out.append(dict(rec("census_gov", f"county-{p[ix['STATEFP']]}{p[ix['COUNTYFP']]}", f"{county} government", None, "county_government", st, None, None, None, size=0, dataset="codes2020_county"), emp_signal=0.95, signal_kind="local government", county_area=re.sub(r"\s+County$", "", county)))
        if re.search(r"(township|borough|city|town|village)$", sub, re.I):
            out.append(dict(rec("census_gov", f"cousub-{p[ix['STATEFP']]}{p[ix['COUNTYFP']]}{p[ix['COUSUBFP']]}", f"{sub} (municipal government)", None, "municipal_government", st, None, norm_city(sub).title(), None, size=0, dataset="codes2020_cousub"), emp_signal=0.9, signal_kind="local government", county_area=re.sub(r"\s+County$", "", county)))
    return out


# ---- the yardstick: Census County Business Patterns and Nonemployer Statistics, county totals ----
def _int(v):
    """A count, or 0 where the file shows a flag instead (CBP/NES mark withheld or noisy cells with letters)."""
    v = str(v or "").strip()
    return int(float(v)) if re.match(r"^-?\d+(\.\d+)?$", v) else 0


def parse_cbp(text, fips="34"):
    """cbpYYco.txt -> {county fips: {establishments, employees, size classes}} for one state (all-industry rows)."""
    out = {}
    rd = csv.DictReader(io.StringIO(text))
    for r in rd:
        r = {str(k).strip().lower(): (v or "").strip() for k, v in r.items()}
        if r.get("fipstate") != fips or r.get("naics") not in ("------", "------ "):
            continue
        sz = {k: _int(r.get(k)) for k in ("n<5", "n5_9", "n10_19", "n20_49", "n50_99", "n100_249", "n250_499", "n500_999", "n1000") if k in r}
        out[r.get("fipscty")] = {"establishments": _int(r.get("est")), "employees": _int(r.get("emp")), "by_size": sz}
    return out


def parse_nes(text, fips="34"):
    out = {}
    rd = csv.DictReader(io.StringIO(text))
    for r in rd:
        r = {str(k).strip().lower(): (v or "").strip() for k, v in r.items()}
        if r.get("st") != fips and r.get("fipstate") != fips:
            continue
        if r.get("naics") not in ("00", "------"):
            continue
        if r.get("lfo", "-") not in ("-", "", "00"):
            continue
        out[r.get("cty") or r.get("fipscty")] = {"nonemployer_firms": _int(r.get("estab"))}
    return out


# ---- readers (network: on the runner only) ----
def read(source, states, get, rec, con=None, seconds=1200, work="/tmp", ua=None, practices=False):
    st = set(states)
    if source == "irs_eo":
        out = []
        for s in sorted(st):
            from_csv = csv.DictReader(io.StringIO(get(f"https://www.irs.gov/pub/irs-soi/eo_{s.lower()}.csv").decode("latin1")))
            # ICO (a person "in care of") and STREET are never kept: only the columns below leave this line.
            rows = ({k: r.get(k) for k in ("EIN", "NAME", "CITY", "STATE", "ZIP", "STATUS", "REVENUE_AMT", "INCOME_AMT", "NTEE_CD")} for r in from_csv)
            out += parse_irs(rows, st, rec)
        return out, {}
    if source == "sba_ppp":
        res, lic, tried = [], None, []
        for u in ("https://data.sba.gov/api/3/action/package_show?id=ppp-foia", "https://data.sba.gov/api/3/action/package_show?id=8aa276e2-6cab-4f86-aca4-a7dde42adf24", "https://data.sba.gov/en/api/3/action/package_show?id=ppp-foia"):
            try:
                meta = json.loads(get(u, tries=2))
                res = [x for x in meta.get("result", {}).get("resources", []) if str(x.get("url", "")).lower().endswith(".csv") and "public" in str(x.get("url", "")).lower()]
                lic = meta.get("result", {}).get("license_title")
                if res:
                    break
            except Exception as e:
                tried.append(str(e)[:30])
        if not res:
            # The dataset's public page lists the same files.
            for u in ("https://data.sba.gov/dataset/ppp-foia", "https://data.sba.gov/en/dataset/ppp-foia"):
                try:
                    page = get(u, tries=2).decode("utf-8", "replace")
                except Exception as e:
                    tried.append(str(e)[:30])
                    continue
                links = sorted(set(re.findall(r'https?://[^"\'\s<>]+/public_[a-z0-9_]+\.csv', page, re.I)))
                res = [{"url": l} for l in links]
                m = re.search(r'(?is)licen[cs]e[^<]{0,40}</[^>]+>\s*(?:<[^>]+>\s*)*([^<]{3,80})<', page)
                lic = lic or (m.group(1).strip() if m else None)
                if res:
                    break
        if not res:
            raise RuntimeError("no PPP CSV listed (" + "; ".join(tried[:4]) + ")")
        import threading
        cols = "LoanNumber, BorrowerName, BorrowerCity, BorrowerState, BorrowerZip, JobsReported, NAICSCode, BusinessType"
        sts = ",".join(f"'{s}'" for s in sorted(st))
        rows, errors, done = [], [], 0
        t = threading.Timer(seconds, con.interrupt)
        t.start()
        try:
            for x in res:
                if any("interrupt" in e.lower() for e in errors):
                    break
                u = x["url"].replace("'", "")
                # Only the named columns are read: demographic, address and lender columns are never touched.
                q = f"select {cols} from read_csv('{u}', header=true, all_varchar=true, ignore_errors=true, sample_size=-1) where upper(BorrowerState) in ({sts})"
                for attempt in (0, 1):
                    try:
                        if attempt:
                            # A server without range requests: the whole file fetched first.
                            con.execute("set force_download=true")
                        cur = con.execute(q)
                        names = [d[0] for d in cur.description]
                        rows += [dict(zip(names, r)) for r in cur.fetchall()]
                        done += 1
                        break
                    except Exception as e:
                        if attempt or "interrupt" in str(e).lower():
                            errors.append(f"{type(e).__name__}: {str(e)[:80]}")
                        if "interrupt" in str(e).lower():
                            break
                    finally:
                        if attempt:
                            con.execute("set force_download=false")
        finally:
            t.cancel()
        if not done:
            raise RuntimeError("no PPP file read: " + "; ".join(errors[:2]))
        return parse_ppp(rows, st, rec), {"files": len(res), "files_read": done, "errors": errors[:3], "licence_on_catalogue": lic}
    if source == "nppes":
        page = get("https://download.cms.gov/nppes/NPI_Files.html").decode("utf-8", "replace")
        names = re.findall(r"NPPES_Data_Dissemination_[A-Za-z]+_\d{4}(?:_V2)?\.zip", page)
        if not names:
            raise RuntimeError("no monthly file listed")
        url = "https://download.cms.gov/nppes/" + names[0]
        path = f"{work}/nppes.zip"
        download(url, path, ua)
        z = zipfile.ZipFile(path)
        member = next(n for n in z.namelist() if re.match(r"^npidata_pfile_\d+-\d+\.csv$", n.split("/")[-1], re.I))
        with z.open(member) as f:
            header = next(csv.reader([f.readline().decode("utf-8", "replace")]))
            out = parse_nppes(f, header, st, rec, practices)
        z.close()
        os.remove(path)
        return out, {"file": names[0]}
    if source == "sec":
        path = f"{work}/submissions.zip"
        download("https://www.sec.gov/Archives/edgar/daily-index/bulkdata/submissions.zip", path, ua)
        since = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 730 * 86400))
        z = zipfile.ZipFile(path)
        out, t0 = [], time.time()
        keys = [f'"stateOrCountry":"{s}"'.encode() for s in st]
        for n in z.namelist():
            if time.time() - t0 > seconds:
                drop("sec", "not read: time budget")
                break
            if "-submissions-" in n:
                continue
            b = z.read(n)
            if b'"entityType":"operating"' not in b or not any(k in b for k in keys):
                continue
            r = parse_sec(json.loads(b), st, rec, since)
            if r:
                out.append(r)
        z.close()
        os.remove(path)
        return out, {}
    if source == "cms_more":
        out, info = [], {}
        for kind, ds in (("nursing_home", "4pq5-n9py"), ("home_health_agency", "6jpm-sxkc"), ("dialysis_facility", "23ew-n7w9")):
            try:
                meta = json.loads(get(f"https://data.cms.gov/provider-data/api/1/metastore/schemas/dataset/items/{ds}"))
                url = next((d.get("downloadURL") for d in meta.get("distribution", []) if str(d.get("downloadURL", "")).endswith(".csv")), None)
                text = get(url).decode("utf-8", "replace").replace("﻿", "")
                rows = ({str(k or "").strip().upper(): (v or "").strip() for k, v in r.items()} for r in csv.DictReader(io.StringIO(text)))
                got = parse_cms_more(rows, st, rec, kind)
                info[kind] = len(got)
                out += got
            except Exception as e:
                info[kind] = f"not read ({str(e)[:60]})"
        return out, info
    if source == "census_gov":
        out = []
        for s in sorted(st):
            if s != "NJ":
                continue
            out += parse_census_gov(get("https://www2.census.gov/geo/docs/reference/codes2020/cousub/st34_nj_cousub2020.txt").decode("latin1"), rec)
        return out, {}
    raise RuntimeError("unknown source")


def probe(get):
    """Research only (counts and licences, no records kept): data.nj.gov's catalogue for business, licence and employer
    datasets with each one's licence, and whether the state's health-facility and business-search pages allow robots."""
    out = {"data_nj_gov": [], "robots": {}}
    seen = set()
    for q in ("business", "license", "licensed", "employer", "registration", "health facilities", "insurance", "bank", "manufactur", "school"):
        try:
            j = json.loads(get(f"https://api.us.socrata.com/api/catalog/v1?domains=data.nj.gov&q={q.replace(' ', '%20')}&limit=40", tries=2))
        except Exception as e:
            out["data_nj_gov"].append({"query": q, "error": str(e)[:60]})
            continue
        for x in j.get("results", []):
            r, m = x.get("resource", {}), x.get("metadata", {})
            if r.get("id") in seen:
                continue
            seen.add(r.get("id"))
            out["data_nj_gov"].append({"query": q, "id": r.get("id"), "name": str(r.get("name"))[:90], "type": r.get("type"), "updated": str(r.get("data_updated_at") or r.get("updatedAt"))[:10],
                                       "licence": m.get("license"), "columns": len(r.get("columns_name") or []), "personal_columns": [c for c in (r.get("columns_name") or []) if re.search(r"owner|officer|agent|first|last|phone|email|contact|person", str(c), re.I)][:6]})
    # CMS answers 403 to this tool: is it the User-Agent (an honest one in the common "compatible" form) or the runner's address?
    import urllib.request, urllib.error
    out["cms_user_agent"] = {}
    for label, agent in (("plain", "ApplyNow/1.0 (job search tool; reads public employer lists)"), ("short", "ApplyNow/1.0"), ("python first", "Python-urllib/3.12 ApplyNow/1.0"),
                         ("python then comment", "Python-urllib/3.12 (ApplyNow catalogue; public employer lists)"), ("no comment words", "ApplyNow-catalogue/1.0"), ("none (Python-urllib)", None)):
        for url in ("https://data.cms.gov/provider-data/api/1/metastore/schemas/dataset/items/xubh-q36u",):
            try:
                h = {"Accept": "application/json,text/html;q=0.9,*/*;q=0.5"}
                if agent:
                    h["User-Agent"] = agent
                with urllib.request.urlopen(urllib.request.Request(url, headers=h), timeout=30) as r:
                    code = r.status
            except urllib.error.HTTPError as e:
                code = e.code
            except Exception as e:
                code = type(e).__name__
            out["cms_user_agent"][f"{label} {url.split('/')[-1] or 'provider-data'}"] = code
    for host in ("https://healthapps.nj.gov/robots.txt", "https://www.njportal.com/robots.txt", "https://data.nj.gov/robots.txt"):
        try:
            t = get(host, tries=1, max_bytes=1 << 16).decode("utf-8", "replace")
            out["robots"][host] = [l.strip() for l in t.splitlines() if re.match(r"^(user-agent|disallow|allow)", l.strip(), re.I)][:12]
        except Exception as e:
            out["robots"][host] = f"not read ({str(e)[:40]})"
    return out


def download(url, path, ua, chunk=1 << 22):
    import urllib.request
    req = urllib.request.Request(url, headers={"User-Agent": ua or "ApplyNow/1.0", "Accept": "*/*"})
    with urllib.request.urlopen(req, timeout=300) as r, open(path, "wb") as f:
        while True:
            b = r.read(chunk)
            if not b:
                break
            f.write(b)


def nj_county_map(get):
    """The municipality/place -> county table for NJ (Census 2020 codes), and the yardstick."""
    cs = get("https://www2.census.gov/geo/docs/reference/codes2020/cousub/st34_nj_cousub2020.txt").decode("latin1")
    pl = get("https://www2.census.gov/geo/docs/reference/codes2020/place_by_cou/st34_nj_place_by_county2020.txt").decode("latin1")
    names = {}
    for l in cs.splitlines()[1:]:
        p = l.split("|")
        if len(p) > 3:
            names[p[2]] = re.sub(r"\s+County$", "", p[3])
    return county_table(cs, pl), names


def yardstick(get, names):
    out = {"source": "U.S. Census Bureau, County Business Patterns and Nonemployer Statistics (public domain)"}
    y = time.gmtime().tm_year
    for yy in range(y - 2, y - 5, -1):
        try:
            buf = get(f"https://www2.census.gov/programs-surveys/cbp/datasets/{yy}/cbp{str(yy)[2:]}co.zip")
            z = zipfile.ZipFile(io.BytesIO(buf))
            cbp = parse_cbp(z.read(z.namelist()[0]).decode("latin1"))
            out["cbp_year"] = yy
            out["cbp_nj_by_county"] = {names.get(k, k): v for k, v in sorted(cbp.items()) if k != "999"}
            out["cbp_nj_statewide_unallocated"] = cbp.get("999")
            break
        except Exception as e:
            out.setdefault("cbp_tried", []).append(f"{yy}: {str(e)[:50]}")
    for yy in range(y - 2, y - 6, -1):
        got = None
        for u in (f"https://www2.census.gov/programs-surveys/nonemployer-statistics/datasets/{yy}/historical-datasets/nonemp{str(yy)[2:]}co.zip",
                  f"https://www2.census.gov/programs-surveys/nonemployer-statistics/datasets/{yy}/nonemp{str(yy)[2:]}co.zip"):
            try:
                buf = get(u)
                z = zipfile.ZipFile(io.BytesIO(buf))
                got = parse_nes(z.read(z.namelist()[0]).decode("latin1"))
                break
            except Exception as e:
                out.setdefault("nes_tried", []).append(f"{yy}: {str(e)[:50]}")
        if got:
            out["nes_year"] = yy
            out["nes_nj_by_county"] = {names.get(k, k): v for k, v in sorted(got.items())}
            break
    return out


def selftest():
    def rec(source, sid, name, website, category, state, zipc, city, address, size=0, dataset=None, **k):
        return {"source": source, "source_id": str(sid), "name": name, "website": website, "category": category, "state": state, "zip3": re.sub(r"[^0-9]", "", str(zipc or ""))[:3] or None, "city": city, "size_hint": size}
    DROPS.clear()
    irs = parse_irs([{"EIN": "1", "NAME": "SHORE HEALTH INC", "CITY": "RED BANK", "STATE": "NJ", "ZIP": "07701", "STATUS": "01", "REVENUE_AMT": "25000000", "NTEE_CD": "E22"},
                     {"EIN": "2", "NAME": "TINY GARDEN CLUB", "CITY": "TRENTON", "STATE": "NJ", "ZIP": "08601", "STATUS": "01", "REVENUE_AMT": "0", "NTEE_CD": "C"},
                     {"EIN": "3", "NAME": "NY THING", "CITY": "X", "STATE": "NY", "ZIP": "10001", "REVENUE_AMT": "9000000"}], {"NJ"}, rec)
    ppp = parse_ppp([{"LoanNumber": "a", "BorrowerName": "Acme Tool Corp", "BorrowerCity": "Edison", "BorrowerState": "NJ", "BorrowerZip": "08817-1234", "JobsReported": "40", "NAICSCode": "332710", "BusinessType": "Corporation"},
                     {"LoanNumber": "b", "BorrowerName": "ACME TOOL CORPORATION", "BorrowerCity": "EDISON", "BorrowerState": "NJ", "BorrowerZip": "08817", "JobsReported": "45", "NAICSCode": "332710", "BusinessType": "Corporation"},
                     {"LoanNumber": "c", "BorrowerName": "Jane Roe", "BorrowerCity": "Howell", "BorrowerState": "NJ", "BorrowerZip": "07731", "JobsReported": "1", "NAICSCode": "812111", "BusinessType": "Sole Proprietorship"},
                     {"LoanNumber": "d", "BorrowerName": "Roe Consulting LLC", "BorrowerCity": "Howell", "BorrowerState": "NJ", "BorrowerZip": "07731", "JobsReported": "1", "NAICSCode": "541611", "BusinessType": "Limited  Liability Company(LLC)"}], {"NJ"}, rec)
    header = ["NPI", "Entity Type Code", "Replacement NPI", "Employer Identification Number (EIN)", "Provider Organization Name (Legal Business Name)", "Provider Business Practice Location Address City Name",
              "Provider Business Practice Location Address State Name", "Provider Business Practice Location Address Postal Code", "Healthcare Provider Taxonomy Code_1", "NPI Deactivation Date", "NPI Reactivation Date"]
    lines = [b'"1000000001","1","","","","FREEHOLD","NJ","07728","207Q00000X","",""\n',
             b'"1000000002","2","","","SHORE HEALTH INC","RED BANK","NJ","077011234","282N00000X","",""\n',
             b'"1000000003","2","","","JOHN ROE DDS PC","TOMS RIVER","NJ","08753","1223G0001X","",""\n',
             b'"1000000004","2","","","GONE HOME CARE LLC","TRENTON","NJ","08601","251E00000X","01/01/2020",""\n']
    npi = parse_nppes(lines, header, {"NJ"}, rec)
    sec = [parse_sec({"cik": "1", "name": "Big Pharma Co", "entityType": "operating", "website": "", "sic": "2834", "sicDescription": "Pharmaceutical Preparations", "addresses": {"business": {"city": "RAHWAY", "stateOrCountry": "NJ", "zipCode": "07065"}}, "filings": {"recent": {"form": ["10-K"], "filingDate": ["2026-02-01"]}}}, {"NJ"}, rec, "2024-12-01"),
           parse_sec({"cik": "2", "name": "Doe John", "entityType": "other", "addresses": {"business": {"stateOrCountry": "NJ"}}}, {"NJ"}, rec, "2024-12-01")]
    table = county_table("STATE|STATEFP|COUNTYFP|COUNTYNAME|COUSUBFP|COUSUBNS|COUSUBNAME|CLASSFP|FUNCSTAT\nNJ|34|025|Monmouth County|00000|1|Middletown township|T1|A\nNJ|34|015|Gloucester County|1|1|Washington township|T1|A\nNJ|34|003|Bergen County|1|1|Washington township|T1|A\nNJ|34|029|Ocean County|1|1|Toms River township|T1|A",
                         "STATE|STATEFP|COUNTYFP|COUNTYNAME|PLACEFP|PLACENS|PLACENAME|TYPE|CLASSFP|FUNCSTAT\nNJ|34|023|Middlesex County|1|1|Iselin CDP|CDP|U1|S")
    gov = parse_census_gov("STATE|STATEFP|COUNTYFP|COUNTYNAME|COUSUBFP|COUSUBNS|COUSUBNAME|CLASSFP|FUNCSTAT\nNJ|34|025|Monmouth County|45990|1|Middletown township|T1|A\nNJ|34|025|Monmouth County|62430|1|Red Bank borough|T1|A", rec)
    res = {
        "irs": [(r["name"], r["category"], r["emp_signal"]) for r in irs],
        "ppp": [(r["name"], r["size_hint"], r["emp_signal"], r["zip3"]) for r in ppp],
        "nppes": [(r["name"], r["category"], r["emp_signal"]) for r in npi],
        "sec": [r and (r["name"], r["category"], r["emp_signal"]) for r in sec],
        "drops": DROPS,
        "norm": [norm_name("Acme Tool Corp."), norm_name("ACME TOOL CORPORATION"), norm_name("The Smith & Jones Co., Inc."), norm_city("Township of Toms River"), norm_city("Red Bank Borough")],
        "county": [county_of("Middletown", "077", table), county_of("Washington", "080", table), county_of("Washington", "074", table), county_of("Iselin", "088", table), county_of("Newark", "071", {}), county_of("Somewhere", "070", {}), county_of("Toms River", "087", table)],
        "gov": [(r["name"], r["category"], r["county_area"]) for r in gov],
        "signal": [signal_irs(5e6), signal_irs(50e3), signal_ppp(12), signal_ppp(1), nppes_class("314000000X"), nppes_class("207Q00000X")],
        "cbp": parse_cbp("fipstate,fipscty,naics,emp_nf,emp,est,n<5,n5_9\n34,025,------,G,251000,21000,12000,N\n34,025,23----,G,1,2,3,4\n36,061,------,G,9,9,9,9\n"),
    }
    return res


if __name__ == "__main__":
    if "--selftest" in sys.argv:
        print(json.dumps(selftest()))
