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
#   NJ sources (njsources.py, --nj-sources; --nj-states, NJ by default):
#             irs_eo (IRS exempt organisations with revenue), sba_ppp (PPP
#             borrowers reporting 2+ jobs), nppes (NPI organisation records,
#             type 2 only, facilities and groups), sec (EDGAR operating
#             companies), cms_more (nursing homes, home health, dialysis),
#             census_gov (NJ counties and municipalities), nces_ccd (school
#             districts and their websites). All U.S. government work. Each record carries a genuine-employer
#             signal (emp_signal, signal_kind); records that name the same
#             business in the same city as one already held are folded into
#             it (counted as corroboration, never as a new employer).
#             county_area: an NJ record's county, from its city and ZIP3
#             (Census 2020 codes), never from a street address.
#   --enrich  websites for NJ employers with evidence of employees and none
#             (njenrich.py): declared on the organisation's Form 990, or its
#             own front page checked; a website already held by another
#             employer merges the two. Employees reported on Form 990 as
#             evidence. emp-NJ.parquet carries website_source/website_how,
#             read back by the next run (found kept; tried skipped 30 days).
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
#                            bytes read, licence check, per-file hashes,
#                            what minimisation dropped
#   NOTICE.txt, LICENSE-CDLA-Permissive-2.0.txt   attribution and licences
#   SHA256SUMS               every file's checksum (the restore test)
#
# MINIMISED before anything is written (the files are published): only what
# employer discovery needs is kept: business name, own website DOMAIN (never
# the full address of a page), city, state, ZIP3, category, size/brand/
# confidence (business attributes), source, licence, attribution, record id
# and hash. Never kept: street address, 5-digit ZIP, coordinates, county,
# phone numbers, emails, social handles (Overture's phones/emails/socials are
# never read). Records that look like an individual rather than a business
# are dropped (PERSON_RULE below), counted by state and reason.
#
#   python3 -I natcold.py --out DIR [--prev DIR] [--states NJ,NY,PA]
#        [--sources overture,fdic,ipeds,ncua,cms] [--seconds 2400]
#   python3 -I natcold.py --verify DIR     the restore test: every file's
#        checksum and record hash against the manifest, counts, no personal column
# Counts only are printed.
import argparse, csv, gzip, hashlib, importlib.util, io, json, os, re, sys, threading, time, urllib.error, urllib.request, zipfile

# njsources.py beside this file (loaded by path: python3 -I does not add the script's folder to the path).
_spec = importlib.util.spec_from_file_location("njsources", os.path.join(os.path.dirname(os.path.abspath(__file__)), "njsources.py"))
NJS = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(NJS)
_spec = importlib.util.spec_from_file_location("njenrich", os.path.join(os.path.dirname(os.path.abspath(__file__)), "njenrich.py"))
NJE = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(NJE)

EAST = "NJ NY PA CT MA RI NH VT ME DE MD DC VA WV NC SC GA FL".split()
UA = "ApplyNow/1.0 (job search tool; reads public employer lists)"
# data.cms.gov refuses (403) any User-Agent not starting with a known client; this one is just as honest: the Python client it is, and this tool named
# (measured on a runner, natcold probe run 46557464859: plain 403, "Python-urllib/3.12 (ApplyNow catalogue; ...)" 200).
UA_CMS = f"Python-urllib/{sys.version_info.major}.{sys.version_info.minor} (ApplyNow catalogue; public employer lists)"
LIC = {
    "overture": ("cdla", "CDLA-Permissive-2.0", "Overture Maps Foundation, places theme (overturemaps.org)"),
    "fdic": ("pd", "U.S. government work", "FDIC BankFind Suite"),
    "ipeds": ("pd", "U.S. government work", "NCES IPEDS"),
    "ncua": ("pd", "U.S. government work", "NCUA call report data"),
    "cms": ("pd", "U.S. government work", "CMS Provider Data Catalog"),
    **NJS.LIC,
}
BASE_SOURCES = ("overture", "fdic", "ipeds", "ncua", "cms")
NEW_SOURCES = tuple(NJS.LIC)
# What each base source says about being an employer (a regulated institution with staff; a listing alone says less).
BASE_SIGNAL = {"fdic": (0.9, "FDIC-insured bank office"), "ipeds": (0.9, "college or university"), "ncua": (0.85, "credit union office"), "cms": (0.9, "Medicare-certified hospital")}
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

# PERSON_RULE: a record is dropped as an individual rather than a business when
# it has NO own business domain (no website, or only a social/listing page),
# its name holds no digit, '&', '@', '+', '/' or '#', and, after honorifics
# (Dr, Mr, Mrs, Ms, Prof, Rev) and professional credentials (MD, DDS, CPA,
# Esq, LCSW, ... and Jr/Sr/II/III) are taken off, it is 2-4 words of letters
# only with no business word (inc, llc, services, salon, insurance, ...), AND
# either (a) an honorific or credential was there ("Jane Doe DDS") or (b) its
# first word is a common given name ("Mary Smith"). Overture records only (the
# FDIC/IPEDS/NCUA/CMS lists hold institutions). A record without its own
# domain never reaches the resolver's shortlist, so a business wrongly taken
# for a person costs the discovery nothing it could have checked.
CREDS = "md|do|dds|dmd|dpm|dc|od|phd|psyd|edd|lcsw|lpc|lmft|lmhc|lcpc|cpa|cfp|chfc|clu|ea|esq|rn|np|pa-c|aprn|fnp|fnp-c|dnp|dpt|pt|ot|otr|lac|lmt|cmt|rd|ld|slp|ccc-slp|aud|faap|facs|jd|mba|ms|ma|msw|crna|cnm|ibclc|jr|sr|ii|iii|iv"
HONOR = "dr|mr|mrs|ms|miss|prof|rev"
BIZ = ("inc|incorporated|llc|llp|pllc|lp|ltd|pc|pa|corp|corporation|co|company|companies|group|grp|associates|assoc|partners|partnership|services|service|svc|solutions|center|centre|centers|clinic|clinics|office|offices|practice|agency|studio|studios|shop|shoppe|store|stores|market|mart|salon|spa|nails|nail|bar|grill|cafe|deli|pizza|pizzeria|restaurant|kitchen|bakery|diner|tavern|pub|inn|hotel|motel|lodge|suites|"
       "auto|automotive|motors|motor|repair|repairs|collision|tire|tires|construction|contractors|contractor|contracting|builders|building|homes|realty|realtors|real|estate|properties|property|insurance|financial|finance|investments|wealth|tax|taxes|accounting|bookkeeping|law|legal|lawyers|attorneys|firm|dental|dentistry|orthodontics|medical|medicine|health|healthcare|care|wellness|family|home|house|hall|"
       "school|academy|institute|university|college|foundation|church|ministries|ministry|bank|credit|union|trust|capital|holdings|enterprises|enterprise|industries|international|global|america|american|usa|us|national|county|city|state|of|the|and|at|for|by|in|on|management|consulting|consultants|design|designs|media|productions|photography|photo|events|event|travel|transport|transportation|"
       "logistics|supply|supplies|systems|technologies|technology|tech|labs|lab|works|plaza|mall|square|place|landscaping|lawn|plumbing|roofing|painting|painters|cleaning|cleaners|heating|cooling|air|electric|electrical|hvac|towing|moving|movers|storage|rentals|rental|sales|wholesale|distributors|distribution|imports|farm|farms|gardens|garden|nursery|kennel|kennels|vet|veterinary|animal|pet|pets|"
       "hospital|pharmacy|drugs|optical|eye|vision|therapy|rehab|fitness|gym|yoga|pilates|dance|music|art|arts|gallery|books|boutique|collection|fashion|beauty|barber|barbershop|tattoo|liquor|wine|wines|spirits|brewery|brewing|club|team|crew|brothers|bros|sons|daughters|kids|childcare|daycare|learning|tutoring|staffing|"
       "printing|signs|graphics|marketing|advertising|computer|computers|software|web|digital|wireless|mobile|cellular|communications|security|alarm|locksmith|glass|windows|doors|floors|flooring|carpet|kitchens|baths|cabinets|furniture|appliance|appliances|mattress|jewelers|jewelry|florist|flowers|catering|foods|food|meats|seafood|produce|grocery|"
       "funeral|chapel|cemetery|memorial|apartments|village|station|express|depot|outlet|warehouse|factory|mill|plant|energy|oil|gas|fuel|solar|water|waste|environmental|engineering|engineers|architects|architecture|surveying|labs|research|testing|diagnostics|imaging|radiology|pediatrics|orthopedics|cardiology|dermatology|associates")
# Common U.S. given names (Social Security Administration popular names, decades 1940s-2000s, abridged).
GIVEN = set("""james john robert michael william david richard joseph thomas charles christopher daniel matthew anthony mark donald steven paul andrew joshua kenneth kevin brian george timothy ronald edward jason jeffrey ryan jacob gary nicholas eric jonathan stephen larry justin scott brandon benjamin samuel gregory alexander frank patrick raymond jack dennis jerry tyler aaron jose adam nathan henry douglas zachary peter kyle ethan walter noah jeremy christian keith roger terry gerald harold sean austin carl arthur lawrence dylan jesse jordan bryan billy joe bruce gabriel logan albert willie alan juan wayne elijah randy roy vincent ralph eugene russell bobby mason philip louis
mary patricia jennifer linda elizabeth barbara susan jessica sarah karen lisa nancy betty margaret sandra ashley kimberly emily donna michelle carol amanda dorothy melissa deborah stephanie rebecca sharon laura cynthia kathleen amy angela shirley anna brenda pamela emma nicole helen samantha katherine christine debra rachel carolyn janet catherine maria heather diane ruth julie olivia joyce virginia victoria kelly lauren christina joan evelyn judith megan andrea cheryl hannah jacqueline martha gloria teresa ann sara madison frances kathryn janice jean abigail alice judy sophia grace denise amber doris marilyn danielle beverly isabella theresa diana natalie brittany charlotte marie kayla alexis lori
jane jon jim tom bill bob mike dave dan steve chris matt tony joe ken greg rick ron ed jeff pat ray jerry carl al fred ted sam ben nick alex max tim kim pam sue liz beth jen jenny jess katie kate kathy cathy debbie deb barb peggy patty nan meg molly holly kelly tracy stacy wendy dawn tina gina lynn ann anne annie ellen eileen carla rosa ana luis carlos jorge miguel pedro manuel ricardo fernando francisco javier sergio eduardo roberto alejandro raul mario hector oscar ruben angel rafael julio cesar marco antonio diego andres lucia carmen elena sofia isabel gabriela adriana veronica claudia monica patricia yolanda guadalupe rosa
priya raj amit sanjay ravi anil vijay sunil rahul deepak suresh ramesh ajay arjun vikram neha pooja anita sunita kavita rekha meena divya shreya wei li ming jun hui yan lei chen min jin hyun soo young sung kenji yuki hiroshi akira mohammed muhammad ahmed ali hassan omar fatima aisha yusuf ibrahim mustafa khalid tariq samir nadia leila yasmin
""".split())


def drop_people(con, table="loc"):
    """PERSON_RULE on `table` (location_id, source, name, domain, state): drops the
    person-like records, returns {state: {reason: n}}."""
    n0 = "regexp_replace(lower(name), '[.]', '', 'g')"
    cred_any = f"(regexp_matches({n0}, '(^|[\\s,])({CREDS})([\\s,]|$)') or regexp_matches({n0}, '^({HONOR})\\s'))"
    n1 = f"regexp_replace({n0}, '^({HONOR})\\s+', '')"
    n2 = f"regexp_replace(regexp_replace({n1}, '(^|[\\s,])({CREDS})([\\s,]|$)', ' ', 'g'), '(^|[\\s,])({CREDS})([\\s,]|$)', ' ', 'g')"
    n3 = f"trim(regexp_replace({n2}, '[\\s,]+', ' ', 'g'))"
    con.execute("create or replace temp table given_names (n varchar)")
    con.executemany("insert into given_names values (?)", [(g,) for g in sorted(GIVEN)])
    con.execute(f"""create or replace temp table person_like as
      select location_id, state, case when has_cred then 'credential or honorific' else 'given name' end as reason from (
        select location_id, state, {cred_any} as has_cred, {n3} as n3
        from {table}
        where source in ({','.join(repr(x) for x in NJS.PERSONISH)}) and domain is null and not regexp_matches(coalesce(name, ''), '[0-9&@+/#]')) t
      where regexp_matches(n3, '^[a-z''-]+( [a-z''-]+){{1,3}}$')
        and not regexp_matches(' ' || n3 || ' ', ' ({BIZ}) ')
        and (has_cred or split_part(n3, ' ', 1) in (select n from given_names))""")
    out = {}
    for st, reason, n in con.execute("select state, reason, count(*) from person_like group by 1, 2 order by 1, 2").fetchall():
        out.setdefault(st, {})[reason] = n
    con.execute(f"delete from {table} where location_id in (select location_id from person_like)")
    con.execute("drop table person_like")
    return out


# Never written: what would say where a person is or how to reach them.
PERSONAL_COLUMNS = ["website", "address", "zip", "lat", "lon", "county", "phones", "phone", "emails", "email", "socials", "social", "ico", "street", "authorized_official", "officer", "agent", "race", "ethnicity", "gender", "veteran", "borroweraddress"]
CDLA_URL = "https://cdla.dev/permissive-2-0/"


def notices(out, man):
    """NOTICE.txt (attribution for every source) and the CDLA-Permissive-2.0 text (fetched; else its address)."""
    rel = man.get("licences", {}).get("overture", {}).get("release", "?")
    lines = [
        "Employer catalogue, cold tier: public business records (candidates only: not verified employers, not actively hiring).",
        "",
        "Overture Maps places (files loc-cdla-*.parquet and the Overture records in emp-*.parquet, shortlist.ndjson.gz):",
        f"  Contains data from the Overture Maps Foundation (https://overturemaps.org), places theme, release {rel},",
        f"  made available under the Community Data License Agreement - Permissive, Version 2.0 (CDLA-Permissive-2.0, {CDLA_URL}).",
        "  The licence text is in LICENSE-CDLA-Permissive-2.0.txt. Each record names its upstream dataset in the column 'dataset'",
        "  and carries its licence and attribution in the columns 'licence' and 'attribution'. See https://docs.overturemaps.org/attribution/.",
        "  This derived data is provided AS IS, without warranties, as the licence provides; changes made: fields reduced (minimised),",
        "  records filtered to business categories and East Coast states, person-like listings removed, employers grouped by domain.",
        "",
        "FDIC BankFind Suite (institutions and branches), NCES IPEDS directory (HD), NCUA call report data, CMS Provider Data Catalog:",
        "  works of the U.S. federal government, not subject to copyright in the United States (17 U.S.C. 105); public domain.",
        "  Source and dataset recorded on each record. No endorsement by these agencies is implied.",
        "",
        "IRS Exempt Organizations Business Master File (irs_eo), SBA Paycheck Protection Program loan data (sba_ppp, FOIA, 2020-21),",
        "CMS NPPES NPI registry organisation records (nppes, entity type 2 only), SEC EDGAR submissions (sec), CMS Provider Data",
        "Catalog nursing homes, home health and dialysis (cms_more), U.S. Census Bureau 2020 geographic codes (census_gov; also the",
        "county_area field) and County Business Patterns / Nonemployer Statistics (counts in manifest.json 'yardstick' only):",
        "  works of the U.S. federal government, public domain (17 U.S.C. 105). No endorsement by these agencies is implied.",
        "  Kept from them: business name, city, state, ZIP3, category, size where given, an employer signal. Never kept: persons",
        "  'in care of', authorized officials, NPI individuals (type 1), demographic or loan fields, addresses, phones.",
        "",
        "NCES Common Core of Data, LEA directory (nces_ccd: school districts and their websites) and IRS Form 990 e-file data",
        "(irs_990: the website an organisation declared on its own return, and the employees it reported): works of the U.S.",
        "  federal government, public domain (17 U.S.C. 105). No endorsement by these agencies is implied.",
        "Websites found for NJ employers that had none (emp-NJ.parquet columns website_source and website_how): declared by the",
        "  organisation itself (irs_990, nces_ccd), or the employer's own front page read once (robots.txt honoured, one request",
        "  per host every 1.5 s at most) and found to name the business and its place (name_candidate, overture_other_name).",
        "  Only the domain is kept; no page content. 'tried' marks an employer checked with nothing found (not checked again for 30 days).",
        "",
        "No OpenStreetMap-derived data is included (its ODbL share-alike terms would bind this database).",
        "",
        "Personal data minimisation: only business name, own website domain, city, state, ZIP3, category, size/brand/confidence,",
        "source, licence, attribution, record id and hash are kept. No street address, 5-digit ZIP, coordinates, phone, email",
        "or social handle. Listings that look like an individual rather than a business (no own website; a person's name with a",
        "credential/honorific or a common given name, no business word) are removed; counts in manifest.json 'minimised'.",
    ]
    with open(os.path.join(out, "NOTICE.txt"), "w") as f:
        f.write("\n".join(lines) + "\n")
    text = None
    try:
        page = get(CDLA_URL, tries=2, max_bytes=2 << 20).decode("utf-8", "replace")
        body = re.sub(r"(?is)<(script|style|nav|header|footer)[^>]*>.*?</\1>", " ", page)
        body = re.sub(r"(?i)<br\s*/?>|</(p|h[1-6]|li|div)>", "\n", body)
        body = re.sub(r"<[^>]+>", " ", body)
        body = re.sub(r"&nbsp;", " ", body).replace("&amp;", "&").replace("&quot;", '"').replace("&#39;", "'").replace("&rsquo;", "'")
        body = "\n".join(re.sub(r"[ \t]+", " ", l).strip() for l in body.splitlines())
        body = re.sub(r"\n{3,}", "\n\n", body).strip()
        if "Permissive" in body and len(body) > 2000:
            text = body
    except Exception:
        text = None
    with open(os.path.join(out, "LICENSE-CDLA-Permissive-2.0.txt"), "w") as f:
        f.write((text or f"Community Data License Agreement - Permissive, Version 2.0\nThe full text: {CDLA_URL}") + f"\n\n(Retrieved from {CDLA_URL})\n")
    man["licence_text_fetched"] = bool(text)


def sha256sums(out):
    names = sorted(f for f in os.listdir(out) if os.path.isfile(os.path.join(out, f)) and f != "SHA256SUMS")
    with open(os.path.join(out, "SHA256SUMS"), "w") as f:
        for n in names:
            h = hashlib.sha256()
            with open(os.path.join(out, n), "rb") as g:
                for b in iter(lambda: g.read(1 << 20), b""):
                    h.update(b)
            f.write(f"{h.hexdigest()}  {n}\n")


def verify(d):
    """The restore test: the files in d (downloaded from the release or an artifact)
    checked against their checksums and the manifest's record hashes and counts,
    and for any personal column. Returns (ok, report)."""
    import duckdb
    man = json.load(open(os.path.join(d, "manifest.json")))
    rep = {"files": 0, "checksum_ok": 0, "checksum_bad": [], "hash_ok": 0, "hash_bad": [], "missing": [], "personal_columns": [], "locations": 0, "employers": 0}
    sums = {}
    if os.path.exists(os.path.join(d, "SHA256SUMS")):
        for l in open(os.path.join(d, "SHA256SUMS")):
            h, _, n = l.strip().partition("  ")
            sums[n] = h
    for n, h in sums.items():
        p = os.path.join(d, n)
        if not os.path.exists(p):
            if not n.startswith("delta-"):
                rep["missing"].append(n)
            continue
        x = hashlib.sha256()
        with open(p, "rb") as g:
            for b in iter(lambda: g.read(1 << 20), b""):
                x.update(b)
        rep["files"] += 1
        (rep.__setitem__("checksum_ok", rep["checksum_ok"] + 1) if x.hexdigest() == h else rep["checksum_bad"].append(n))
    con = duckdb.connect()
    for b, want in (man.get("files") or {}).items():
        p = os.path.join(d, b).replace("'", "''")
        if not os.path.exists(os.path.join(d, b)):
            if b not in rep["missing"]:
                rep["missing"].append(b)
            continue
        try:
            cols = [r[0] for r in con.execute(f"describe select * from read_parquet('{p}')").fetchall()]
            rep["personal_columns"] += [f"{b}:{c}" for c in cols if c in PERSONAL_COLUMNS]
            if b.startswith("loc-"):
                got = con.execute(f"select md5(string_agg(rec_hash, '' order by location_id)), count(*) from read_parquet('{p}')").fetchone()
                rep["locations"] += got[1]
            else:
                got = con.execute(f"select md5(string_agg(employer_key || ':' || locations::varchar || ':' || coalesce(domain, ''), '' order by employer_key)), count(*) from read_parquet('{p}')").fetchone()
                rep["employers"] += got[1]
        except Exception:
            got = (None, 0)
        (rep.__setitem__("hash_ok", rep["hash_ok"] + 1) if got[0] == want else rep["hash_bad"].append(b))
    lg = os.path.join(d, "loc-*.parquet").replace("'", "''")
    if rep["locations"] and not rep["hash_bad"]:
        # Rebuilt from the files alone: per region, as natcat reads them.
        for g, sts in (("NJ", ["NJ"]), ("NY", ["NY"]), ("PA", ["PA"]), ("east_coast", EAST)):
            r = con.execute(f"select count(*), count(distinct employer_key) from read_parquet('{lg}', union_by_name=true) where state in ({','.join(repr(x) for x in sts)})").fetchone()
            rep.setdefault("regions", {})[g] = {"locations": r[0], "employers": r[1]}
    tot = man.get("totals", {})
    rep["counts_match"] = rep["locations"] == tot.get("locations") and rep["employers"] == tot.get("employers")
    ok = not rep["checksum_bad"] and not rep["hash_bad"] and not rep["missing"] and not rep["personal_columns"] and rep["counts_match"] and rep["hash_ok"] > 0
    return ok, rep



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
            req = urllib.request.Request(url, headers={"User-Agent": UA_CMS if "//data.cms.gov/" in url else UA, "Accept": "*/*"})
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


def enrich(con, a, man, work, prev_dir=""):
    """Websites for NJ employers with evidence of employees and none (njenrich.py), and employee evidence from Form 990.
    Every website is the organisation's own declaration (Form 990, NCES) or verified on its own front page; a domain already
    held by another employer is never given twice (counted as a duplicate). Counts only are printed."""
    con.execute("alter table emp add column website_source varchar")
    con.execute("alter table emp add column website_how varchar")
    con.execute("update emp set website_source = 'source record' where domain is not null")
    # Every merge is kept reversible: the merged employer's key goes on the employer it joined (merged_from), and the
    # merge itself (both names, cities, states, the website) into mglog for the audit below. Counts only are printed.
    con.execute("alter table emp add column merged_from varchar[]")
    con.execute("""create or replace table mglog (src varchar, dst varchar, source varchar, domain varchar, src_name varchar, src_city varchar, src_state varchar,
      dst_name varchar, dst_city varchar, dst_state varchar)""")
    spec = [x.strip() for x in str(a.enrich or "").split(";") if x.strip()]
    if not spec or "NJ" not in [r[0] for r in con.execute("select distinct state from emp").fetchall()]:
        return
    kinds = set(spec[0].split(","))
    opts = dict(x.split("=", 1) for x in spec[1:] if "=" in x and not x.startswith("key="))
    mx, secs, s990 = int(opts.get("max", 6000)), int(opts.get("seconds", 1500)), int(opts.get("s990", 1200))
    t0 = time.time()
    rep = {"kinds": sorted(kinds), "max": mx, "seconds_budget": secs, "found": {}, "merged": {}}
    nn = NJS.norm_name_sql("e.name")

    def apply(rows, source):
        if not rows:
            rep["found"].setdefault(source, 0)
            return 0
        path = os.path.join(work, f"en-{source}.ndjson")
        with open(path, "w") as f:
            for k, d, h in rows:
                f.write(json.dumps({"k": k, "d": d, "h": h}) + "\n")
        con.execute(f"create or replace table en as select * from read_json('{path}', columns={{k:'varchar',d:'varchar',h:'varchar'}}) qualify row_number() over (partition by d order by k) = 1")
        # A website already held by another employer: the same business. Merged into that employer, its evidence kept.
        con.execute("""create or replace table mg as select en.k as src, min(h.employer_key) as dst from en join emp h on h.domain = en.d and h.employer_key <> en.k
          join emp t on t.employer_key = en.k and t.domain is null group by 1""")
        merged = con.execute("select count(*) from mg").fetchone()[0]
        # merge=off (the website merge policy is the owner's open decision): a website already held by another employer
        # is not given to this one and nothing is merged; counted. The employer keeps no website.
        if merged and opts.get("merge", "on") == "off":
            rep.setdefault("held_not_merged", {})[source] = rep.get("held_not_merged", {}).get(source, 0) + merged
            merged = 0
        if merged:
            con.execute("""insert into mglog select mg.src, mg.dst, ?, d.domain, s.name, (select min(city) from loc where employer_key = mg.src), s.state,
                d.name, (select min(city) from loc where employer_key = mg.dst), d.state from mg join emp s on s.employer_key = mg.src join emp d on d.employer_key = mg.dst""", [source])
            con.execute("update emp set merged_from = list_distinct(list_concat(coalesce(emp.merged_from, []), m.srcs)) from (select dst, list(src) as srcs from mg group by 1) m where emp.employer_key = m.dst")
            con.execute("""update emp set locations = emp.locations + s.locations, emp_signal = round(least(1, greatest(emp.emp_signal, s.emp_signal) + 0.1), 3),
                corroborated_by = list_distinct(list_concat(coalesce(emp.corroborated_by, []), s.sources)), signal_kinds = list_distinct(list_concat(emp.signal_kinds, s.signal_kinds)),
                size_hint = greatest(emp.size_hint, s.size_hint)
              from (select mg.dst, sum(e.locations) as locations, max(e.emp_signal) as emp_signal, flatten(list(e.sources)) as sources, flatten(list(e.signal_kinds)) as signal_kinds,
                max(e.size_hint) as size_hint from mg join emp e on e.employer_key = mg.src group by 1) s where emp.employer_key = s.dst""")
            con.execute("update loc set employer_key = mg.dst from mg where loc.employer_key = mg.src")
            con.execute("delete from emp where employer_key in (select src from mg)")
        rep["merged"][source] = rep["merged"].get(source, 0) + merged
        con.execute("create or replace table en_held as select distinct domain as d from emp where domain is not null")
        before = con.execute(f"select count(*) from emp where website_source = '{source}'").fetchone()[0]
        con.execute(f"update emp set domain = en.d, website_source = '{source}', website_how = en.h from en where emp.employer_key = en.k and emp.domain is null and en.d not in (select d from en_held)")
        n = con.execute(f"select count(*) from emp where website_source = '{source}'").fetchone()[0] - before
        rep["found"][source] = rep["found"].get(source, 0) + n
        return n + merged

    sample990 = []
    # The employers this is for: NJ, evidence of employees, no website.
    con.execute(f"""create or replace table tgt as select e.employer_key as k, e.name, {nn} as nn, e.emp_signal, e.county_area, e.signal_kinds, l.city, l.zip3
      from emp e join (select employer_key, min(city) as city, min(zip3) as zip3 from loc where state = 'NJ' group by 1) l using (employer_key)
      where e.state = 'NJ' and e.domain is null and e.emp_signal >= 0.6""")
    rep["employers_without_website_with_evidence"] = con.execute("select count(*) from tgt").fetchone()[0]
    # 1. Form 990: the website the organisation declared, and the employees it reported (by EIN).
    if "irs_990" in kinds:
        by_ein = {}
        for e, k in con.execute("select source_id, employer_key from loc where source = 'irs_eo' and state = 'NJ' union select source_id, employer_key from corrob where source = 'irs_eo' and state = 'NJ' and source_id is not null").fetchall():
            by_ein.setdefault(str(e).zfill(9), set()).add(k)
        try:
            res, info = NJE.read_990(get, set(by_ein), work, UA, seconds=s990)
        except Exception as e:
            res, info = {}, {"error": str(e)[:120]}
        rep["irs_990"] = info
        sites, ev = [], []
        for ein, r in res.items():
            d = NJE.domain_from_site(r.get("website"))
            for k in by_ein.get(ein, ()):
                if d:
                    sites.append((k, d, f"declared on Form 990 ({r.get('tax_year') or '?'})"))
                if r.get("employees"):
                    ev.append((k, r["employees"]))
        # A declared website kept only when its name resolves (a typo on the return, a lapsed domain: dropped, counted). DNS only: nothing is fetched.
        import concurrent.futures as _cf
        names = sorted({d for _, d, _ in sites})
        with _cf.ThreadPoolExecutor(48) as ex:
            live = {d for d, ok in zip(names, ex.map(NJE.resolves, names)) if ok}
        rep["irs_990"]["declared_not_resolving"] = sum(1 for d in names if d not in live)
        sites = [x for x in sites if x[1] in live]
        rep["irs_990"].update(eins=len(by_ein), returns_matched=len(res), with_website=len(sites), with_employees=len(ev), employees_zero=sum(1 for r in res.values() if r.get("employees") == 0))
        # A few declared websites for the hand check (name, city, domain; sealed by the workflow).
        for k, d, h in sorted(sites, key=lambda x: hashlib.md5(x[0].encode()).hexdigest())[:40]:
            r = con.execute("select e.name, (select min(city) from loc where employer_key = e.employer_key) from emp e where e.employer_key = ?", [k]).fetchone()
            if r:
                sample990.append({"name": r[0], "city": r[1], "domain": d, "source": "irs_990", "why": h})
        apply(sites, "irs_990")
        # Form 990 reporting no employees at all: evidence against an employer whose only evidence was the IRS revenue.
        zero = [k for ein, r in res.items() if r.get("employees") == 0 for k in by_ein.get(ein, ())]
        if zero:
            path = os.path.join(work, "zero990.ndjson")
            with open(path, "w") as f:
                for k in zero:
                    f.write(json.dumps({"k": k}) + "\n")
            con.execute(f"create or replace table z0 as select distinct k from read_json('{path}', columns={{k:'varchar'}})")
            con.execute("update emp set emp_signal = 0.3, signal_kinds = list_distinct(list_append(emp.signal_kinds, 'Form 990: no employees')) from z0 where emp.employer_key = z0.k and emp.sources = ['irs_eo'] and emp.corroborated_by is null")
            rep["irs_990"]["no_employees_signal_lowered"] = con.execute("select count(*) from emp where list_contains(signal_kinds, 'Form 990: no employees') and emp_signal = 0.3").fetchone()[0]
        if ev:
            path = os.path.join(work, "ev990.ndjson")
            with open(path, "w") as f:
                for k, n in ev:
                    f.write(json.dumps({"k": k, "n": n, "s": NJE.signal_990(n)}) + "\n")
            con.execute(f"create or replace table ev as select k, max(n) as n, max(s) as s from read_json('{path}', columns={{k:'varchar',n:'bigint',s:'double'}}) group by 1")
            con.execute("update emp set size_hint = greatest(coalesce(emp.size_hint, 0), ev.n), emp_signal = round(least(1, greatest(emp.emp_signal, ev.s)), 3), signal_kinds = list_distinct(list_append(emp.signal_kinds, 'Form 990, employees reported')) from ev where emp.employer_key = ev.k")
            rep["irs_990"]["employee_evidence_applied"] = con.execute("select count(*) from ev").fetchone()[0]
    # 2. What an earlier run found or tried (the last snapshot's employer files): not fetched again.
    cached, tried_recently = 0, set()
    pe = os.path.join(prev_dir or "", "emp-NJ.parquet")
    if prev_dir and os.path.exists(pe):
        try:
            q = pe.replace("'", "''")
            rows = con.execute(f"select employer_key, domain, website_source, website_how from read_parquet('{q}', union_by_name=true) where website_source in ('name_candidate', 'overture_other_name', 'tried')").fetchall()
            cut = time.strftime("%Y-%m-%d", time.gmtime(time.time() - 30 * 86400))
            for src in ("name_candidate", "overture_other_name"):
                cached += apply([(k, d, h) for k, d, s_, h in rows if s_ == src and d], src)
            tried_recently = {k for k, d, s_, h in rows if s_ == "tried" and str(h or "")[-10:] >= cut}
        except Exception as e:
            rep["cache_error"] = str(e)[:80]
    rep["cached"] = cached
    # 3. The same business under another name or postal city in Overture (same ZIP3), with a website; then names as domains. Verified on the front page.
    if kinds & {"overture_other_name", "name_candidate"}:
        onn = NJS.norm_name_sql("name")
        con.execute(f"create or replace table ov as select {onn} as onn, lower(trim(city)) as city, zip3, domain from loc where source = 'overture' and state = 'NJ' and domain is not null")
        hints = {}
        if "overture_other_name" in kinds:
            for k, d in con.execute("""select t.k, o.domain from tgt t join ov o on o.zip3 = t.zip3 and (o.onn = t.nn
                  or (o.city = lower(trim(t.city)) and length(t.nn) >= 6 and o.onn like '% %' and (starts_with(o.onn, t.nn || ' ') or starts_with(t.nn, o.onn || ' '))))
                where t.k in (select k from tgt where k in (select employer_key from emp where domain is null))""").fetchall():
                if len(hints.setdefault(k, [])) < 3 and d not in hints[k]:
                    hints[k].append(d)
        rep["overture_other_name_hints"] = sum(len(v) for v in hints.values())
        prio = {c: 0 for c in NJS.NJ_PRIORITY} | {c: 1 for c in NJS.NJ_AROUND}
        rows = []
        for k, name, n_, sig, cty, kinds_, city, z3 in con.execute("select t.k, t.name, t.nn, t.emp_signal, t.county_area, t.signal_kinds, t.city, t.zip3 from tgt t join emp e on e.employer_key = t.k where e.domain is null").fetchall():
            if k in tried_recently:
                continue
            rows.append({"key": k, "name": name, "nn": n_, "city": city, "zip3": z3, "nonprofit": any("nonprofit" in str(x) for x in (kinds_ or [])),
                         "hints": [(d, "overture_other_name") for d in hints.get(k, [])] if "overture_other_name" in kinds else [], "rank": (prio.get(cty, 2 if cty else 3), -(sig or 0), name or "")})
        if "name_candidate" not in kinds:
            rows = [r for r in rows if r["hints"]]
        rows.sort(key=lambda r: r["rank"])
        rows = rows[:mx]
        rep["rows_tried_limit"] = len(rows)
        if True:
            NJE.STATS.clear()
            found, samp, tried = NJE.find_sites(rows, UA, seconds=secs, sample=120 if a.enrich_sample else 0)
            rep["fetch"] = dict(NJE.STATS)
            for src in ("overture_other_name", "name_candidate"):
                apply([(k, d, why) for k, (d, s_, why) in found.items() if s_ == src], src)
            today = time.strftime("%Y-%m-%d", time.gmtime())
            if tried:
                path = os.path.join(work, "tried.ndjson")
                with open(path, "w") as f:
                    for k in tried:
                        f.write(json.dumps({"k": k}) + "\n")
                con.execute(f"create or replace table tr as select * from read_json('{path}', columns={{k:'varchar'}})")
                con.execute(f"update emp set website_source = 'tried', website_how = 'none found {today}' from tr where emp.employer_key = tr.k and emp.domain is null")
            if a.enrich_sample and (samp or sample990):
                os.makedirs(os.path.dirname(os.path.abspath(a.enrich_sample)), exist_ok=True)
                with open(a.enrich_sample, "w") as f:
                    json.dump(samp + sample990, f, indent=0)
            rep["sample_written"] = len(samp) + len(sample990)
    audit_merges(con, rep)
    if a.enrich_sample and (int(opts.get("audit", 0)) or int(opts.get("merges", 0))):
        extra = audit_sample(con, int(opts.get("audit", 0)), int(opts.get("merges", 0)), opts.get("seed", "audit"))
        os.makedirs(os.path.dirname(os.path.abspath(a.enrich_sample)), exist_ok=True)
        old_ = json.load(open(a.enrich_sample)) if os.path.exists(a.enrich_sample) else []
        with open(a.enrich_sample, "w") as f:
            json.dump(old_ + extra, f, indent=0)
        rep["sample_written"] = len(old_) + len(extra)
        rep["audit_sample"] = {"finds": sum(1 for x in extra if x.get("kind") == "find"), "merges": sum(1 for x in extra if x.get("kind") == "merge")}
    for src, cty, n in con.execute("select website_source, coalesce(county_area, '(county not settled)'), count(*) from emp where state = 'NJ' and website_source not in ('source record', 'tried') group by 1, 2 order by 1, 2").fetchall():
        rep.setdefault("by_source_county", {}).setdefault(src, {})[cty] = n
    rep["seconds"] = round(time.time() - t0, 1)
    man["enrich"] = rep
    print(f"enrich: NJ employers with evidence and no website {rep['employers_without_website_with_evidence']}; website found {json.dumps(rep['found'])}; the same website already held, merged into that employer {json.dumps(rep['merged'])}; held by another employer, not merged (merge=off) {json.dumps(rep.get('held_not_merged', {}))}; from the last snapshot {cached}; {rep['seconds']} s", flush=True)
    if rep.get("irs_990"):
        print(f"enrich irs_990: {json.dumps({k: v for k, v in rep['irs_990'].items() if k != 'errors'})}; errors {len(rep['irs_990'].get('errors', []))}", flush=True)
    if rep.get("fetch"):
        print(f"enrich fetch: {json.dumps(rep['fetch'])}", flush=True)
    if rep.get("merge_audit"):
        print(f"enrich merge audit: {json.dumps(rep['merge_audit'])}", flush=True)
    if rep.get("audit_sample"):
        print(f"enrich audit sample (sealed): {json.dumps(rep['audit_sample'])}", flush=True)
    for src, by in (rep.get("by_source_county") or {}).items():
        print(f"enrich {src} by county: {json.dumps(by)}", flush=True)


# Hosts that serve many unrelated customers' sites: a website on one of them is never a reason to merge two employers.
SHARED_HOSTS = re.compile(r"(^|\.)(wixsite|squarespace|wordpress|weebly|godaddysites|blogspot|business\.site|square\.site|ueniweb|jimdosite|webflow|carrd|"
                          r"site123|yolasite|webs|tripod|angelfire|myshopify|sites\.google|google|facebook|edan\.io|wix)\.[a-z.]+$|^(wix|squarespace|wordpress|weebly)\.com$")


def _words(name):
    t = NJS.norm_name(name) if hasattr(NJS, "norm_name") else re.sub(r"[^a-z0-9]+", " ", str(name or "").lower())
    return set(NJE.distinctive(t))


def audit_merges(con, rep):
    """Counts that would show a false merge: a merge into an employer in another state, into a hub (many merged into one),
    on a shared host, or between names with no distinctive word in common. Counts only; the merges stay reversible (merged_from)."""
    rows = con.execute("select src, dst, source, domain, src_name, src_state, dst_name, dst_state from mglog").fetchall()
    if not rows:
        rep["merge_audit"] = {"merges": 0}
        return
    by_dst = {}
    for r in rows:
        by_dst[r[1]] = by_dst.get(r[1], 0) + 1
    disagree = sum(1 for r in rows if not (_words(r[4]) & _words(r[6])) and not (NJS.norm_name(r[4]) in NJS.norm_name(r[6]) or NJS.norm_name(r[6]) in NJS.norm_name(r[4])))
    m = {"merges": len(rows), "by_source": {}, "into_other_state": sum(1 for r in rows if r[7] != r[5]), "names_share_no_distinctive_word": disagree,
         "on_shared_host": sum(1 for r in rows if SHARED_HOSTS.search(str(r[3] or ""))), "employers_merged_into": len(by_dst),
         "hubs_5_or_more": sum(1 for v in by_dst.values() if v >= 5), "most_into_one": max(by_dst.values())}
    for r in rows:
        m["by_source"][r[2]] = m["by_source"].get(r[2], 0) + 1
    rep["merge_audit"] = m


def audit_sample(con, n_finds, n_merges, seed):
    """An independent hand-check sample, drawn at random (not in priority order) from every website enrichment set for NJ
    (this run's and the carried ones) and from every merge; each front page fetched again now (robots.txt first, paced),
    with its title and the text around the business's name and its place. Private: sealed by the workflow, never in --out."""
    out = []
    f = NJE.Fetcher(UA)

    def look(domain, name, city, city2=None):
        try:
            host, page = f.front(domain)
        except Exception:
            host, page = None, "error"
        if not host:
            return {"fetched": False, "fetch_why": page}
        title = (re.search(r"(?is)<title[^>]*>(.*?)</title>", page) or [None, ""])[1]
        text = NJE.page_text(page[:400000])
        low = text.lower()
        w = sorted(_words(name), key=len, reverse=True)
        i = low.find(w[0]) if w else -1
        c = low.find(str(city or "").lower()) if city else -1
        c2 = low.find(str(city2 or "").lower()) if city2 else -1
        z = re.search(r"\b(NJ|New Jersey)\b", text)
        return {"fetched": True, "host": host, "title": re.sub(r"\s+", " ", title).strip()[:150], "start": text[:200],
                "name_snippet": text[max(0, i - 60): i + 140] if i >= 0 else "", "city_snippet": text[max(0, c - 80): c + 80] if c >= 0 else "",
                "city2_snippet": text[max(0, c2 - 80): c2 + 80] if c2 >= 0 else "",
                "nj_snippet": text[max(0, z.start() - 80): z.start() + 40] if z else ""}

    finds = con.execute("""select e.employer_key, e.name, (select min(city) from loc where employer_key = e.employer_key) as city, e.domain, e.website_source, e.website_how
      from emp e where e.state = 'NJ' and e.website_source in ('irs_990', 'name_candidate', 'overture_other_name', 'nces_ccd')
      order by md5(e.employer_key || ?) limit ?""", [seed, n_finds]).fetchall() if n_finds else []
    merges = con.execute("select src, dst, source, domain, src_name, src_city, src_state, dst_name, dst_city, dst_state from mglog order by md5(src || ?) limit ?", [seed, n_merges]).fetchall() if n_merges else []
    jobs = [("find", r) for r in finds] + [("merge", r) for r in merges]

    def one(j):
        kind, r = j
        if kind == "find":
            return {"kind": "find", "name": r[1], "city": r[2], "domain": r[3], "source": r[4], "why": r[5], **look(r[3], r[1], r[2])}
        return {"kind": "merge", "source": r[2], "domain": r[3], "src_name": r[4], "src_city": r[5], "src_state": r[6], "dst_name": r[7], "dst_city": r[8], "dst_state": r[9],
                **look(r[3], r[7], r[8], r[5])}
    import concurrent.futures as _cf
    with _cf.ThreadPoolExecutor(24) as ex:
        out = list(ex.map(one, jobs))
    return out


def synthetic(ov_path, con):
    """The selftest's rows (no network): Overture-like listings and NJ-source records through the whole pipeline.
    Returns (small records, NJ county table)."""
    rows = [
        ("o1", "Shore Health", "https://www.shorehealth.test/about", "hospital", "NJ", "07701", "Red Bank"),
        ("o2", "Mary Smith", None, "beauty_salon", "NJ", "07728", "Freehold"),
        ("o3", "Dr. John Roe DDS", "https://facebook.com/x", "dentist", "NJ", "08753", "Toms River"),
        ("o4", "Acme Tool Corp", "https://acmetool.test", "manufacturing", "NJ", "08817", "Edison"),
        ("o5", "Corner Deli", None, "deli", "NJ", "08901", "New Brunswick"),
        ("o6", "Empire Widgets", "https://empirewidgets.test", "manufacturing", "NY", "10001", "New York"),
        ("o7", "Keystone Freight", "https://keystonefreight.test", "trucking", "PA", "19103", "Philadelphia"),
        ("o8", "Peach Logistics", "https://peachlog.test", "logistics", "GA", "30301", "Atlanta"),
        ("o9", "Edison Machine Works", "https://edisonmachine.test", "manufacturing", "NJ", "08830", "Iselin"),
    ]
    import duckdb as _d
    t = _d.connect()
    t.execute("create table o (id varchar, name varchar, website varchar, category varchar, region varchar, postcode varchar, city varchar, address varchar, lat double, lon double, brand varchar, confidence double, dataset varchar)")
    t.executemany("insert into o values (?, ?, ?, ?, ?, ?, ?, '1 Main St', 40.0, -74.0, null, 0.9, 'meta')", rows)
    t.execute(f"copy o to '{ov_path}' (format parquet)")
    t.close()
    NJS.DROPS.clear()
    small = []
    small += NJS.parse_irs([{"EIN": "1", "NAME": "SHORE HEALTH INC", "CITY": "RED BANK", "STATE": "NJ", "ZIP": "07701", "STATUS": "01", "REVENUE_AMT": "25000000", "NTEE_CD": "E22"},
                            {"EIN": "2", "NAME": "TINY GARDEN CLUB", "CITY": "TRENTON", "STATE": "NJ", "ZIP": "08601", "STATUS": "01", "REVENUE_AMT": "0", "NTEE_CD": "C"},
                            {"EIN": "3", "NAME": "MERCER FOOD BANK", "CITY": "HAMILTON", "STATE": "NJ", "ZIP": "08610", "STATUS": "01", "REVENUE_AMT": "3000000", "NTEE_CD": "K31"}], {"NJ"}, rec)
    small += NJS.parse_ppp([{"LoanNumber": "a", "BorrowerName": "ACME TOOL CORPORATION", "BorrowerCity": "EDISON", "BorrowerState": "NJ", "BorrowerZip": "08817", "JobsReported": "45", "NAICSCode": "332710", "BusinessType": "Corporation"},
                            {"LoanNumber": "b", "BorrowerName": "Jane Roe", "BorrowerCity": "Howell", "BorrowerState": "NJ", "BorrowerZip": "07731", "JobsReported": "1", "NAICSCode": "812111", "BusinessType": "Sole Proprietorship"},
                            {"LoanNumber": "c", "BorrowerName": "Michael Brown", "BorrowerCity": "Howell", "BorrowerState": "NJ", "BorrowerZip": "07731", "JobsReported": "3", "NAICSCode": "238220", "BusinessType": "Corporation"},
                            {"LoanNumber": "d", "BorrowerName": "Union Plumbing Supply Inc", "BorrowerCity": "Union", "BorrowerState": "NJ", "BorrowerZip": "07083", "JobsReported": "12", "NAICSCode": "423720", "BusinessType": "Corporation"}], {"NJ"}, rec)
    header = ["NPI", "Entity Type Code", "Provider Organization Name (Legal Business Name)", "Provider Business Practice Location Address City Name", "Provider Business Practice Location Address State Name",
              "Provider Business Practice Location Address Postal Code", "Healthcare Provider Taxonomy Code_1", "NPI Deactivation Date", "NPI Reactivation Date"]
    small += NJS.parse_nppes([b'"1000000001","1","","FREEHOLD","NJ","07728","207Q00000X","",""\n', b'"1000000002","2","SHORE HEALTH INC","RED BANK","NJ","077011234","282N00000X","",""\n',
                              b'"1000000003","2","JOHN ROE DDS PC","TOMS RIVER","NJ","08753","1223G0001X","",""\n', b'"1000000005","2","OCEAN HOME CARE LLC","TOMS RIVER","NJ","08753","251E00000X","",""\n'], header, {"NJ"}, rec)
    cs = "STATE|STATEFP|COUNTYFP|COUNTYNAME|COUSUBFP|COUSUBNS|COUSUBNAME|CLASSFP|FUNCSTAT\nNJ|34|015|Gloucester County|77210|1|Washington township|T1|A\nNJ|34|003|Bergen County|77180|1|Washington township|T1|A\nNJ|34|025|Monmouth County|62430|1|Red Bank borough|T1|A\nNJ|34|029|Ocean County|73125|1|Toms River township|T1|A\nNJ|34|023|Middlesex County|20230|1|Edison township|T1|A\nNJ|34|021|Mercer County|29310|1|Hamilton township|T1|A\nNJ|34|039|Union County|74630|1|Union township|T1|A"
    small += NJS.parse_census_gov(cs, rec)
    small += NJS.parse_ppp([{"LoanNumber": "e", "BorrowerName": "Edison Machine Works LLC", "BorrowerCity": "Edison", "BorrowerState": "NJ", "BorrowerZip": "08817", "JobsReported": "20", "NAICSCode": "333", "BusinessType": "Corporation"},
                            {"LoanNumber": "f", "BorrowerName": "Raritan Valley Bakery Inc", "BorrowerCity": "Somerville", "BorrowerState": "NJ", "BorrowerZip": "08876", "JobsReported": "9", "NAICSCode": "311", "BusinessType": "Corporation"}], {"NJ"}, rec)
    for r in small:
        r.setdefault("county_area", None)
    # Enrichment without the network: Form 990 for one EIN, front pages from a fixed table (one found, one other-name match, one parked, one elsewhere).
    pages = {
        "unionplumbingsupply.com": "<html><title>Union Plumbing Supply</title><body>Union Plumbing Supply, 5 Morris Ave, Union, NJ 07083. Pipes, valves and fittings since 1950. " + "z " * 60 + "</body></html>",
        "oceanhomecare.org": "<html><title>oceanhomecare.org</title><body>This domain is for sale. Buy this domain. " + "z " * 60 + "</body></html>",
        "edisonmachine.test": "<html><title>Edison Machine Works</title><body>Edison Machine Works, Route 1, Edison, NJ 08817. " + "z " * 60 + "</body></html>",
        "raritanvalleybakery.com": "<html><title>Raritan Valley Bakery</title><body>Raritan Valley Bakery, Portland, Oregon. " + "z " * 60 + "</body></html>",
    }
    NJE.resolves = lambda d: d in pages or d == "mercerfoodbank.org"
    NJE.Fetcher.front = lambda self, d: (d, pages[d]) if d in pages else (None, "no page")
    NJE.read_990 = lambda get, eins, work, ua, seconds=0, years=2: ({e: {"website": "https://www.mercerfoodbank.org/", "employees": 25, "tax_year": "2024"} for e in eins if e.endswith("3")}, {"synthetic": True})
    return small, NJS.county_table(cs, "")


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="")
    ap.add_argument("--verify", default="", help="the restore test on a downloaded directory")
    ap.add_argument("--prev", default="")
    ap.add_argument("--states", default=",".join(EAST))
    ap.add_argument("--sources", default="overture,fdic,ipeds,ncua,cms")
    ap.add_argument("--seconds", type=int, default=2400)
    ap.add_argument("--shortlist", type=int, default=25000)
    ap.add_argument("--nj-sources", default="", help="njsources.py sources: irs_eo,sba_ppp,nppes,sec,cms_more,census_gov")
    ap.add_argument("--nj-states", default="NJ", help="states the NJ sources are read for")
    ap.add_argument("--nj-seconds", type=int, default=1500, help="time budget for each large NJ source")
    ap.add_argument("--nppes-practices", action="store_true", help="also keep single practitioners' organisations (off: dropped, counted)")
    ap.add_argument("--synthetic", action="store_true", help="no network: synthetic rows through the whole pipeline (the selftest)")
    ap.add_argument("--enrich", default="", help="website enrichment for NJ employers with evidence and no website: 'irs_990,overture_other_name,name_candidate;max=N;seconds=S'")
    ap.add_argument("--enrich-sample", default="", help="a private file for a sample of found websites (for a hand check; sealed by the workflow, never in --out)")
    a = ap.parse_args()
    if a.verify:
        ok, r = verify(a.verify)
        print(f"restore test: {'PASS' if ok else 'FAIL'}; files {r['files']}, checksums ok {r['checksum_ok']}, bad {len(r['checksum_bad'])}; record hashes ok {r['hash_ok']}, bad {len(r['hash_bad'])}; missing {len(r['missing'])}; locations {r['locations']}, employers {r['employers']}, counts match {r['counts_match']}; personal columns {len(r['personal_columns'])}")
        print(f"rebuilt from the files, by region: {json.dumps(r.get('regions', {}))}")
        sys.exit(0 if ok else 1)
    if not a.out:
        ap.error("--out is required")
    import duckdb
    states = [s.strip().upper() for s in a.states.split(",") if re.match(r"^\s*[A-Za-z]{2}\s*$", s)]
    want = [s.strip() for s in a.sources.split(",") if s.strip() in BASE_SOURCES]
    nj_want = [s.strip() for s in a.nj_sources.split(",") if s.strip() in NEW_SOURCES]
    if "probe" in a.nj_sources.split(","):
        # Research only: data.nj.gov's catalogue and robots.txt answers, into the manifest and the log (counts and names of datasets).
        try:
            pr = NJS.probe(get)
        except Exception as e:
            pr = {"error": str(e)[:120]}
        print("probe: " + json.dumps(pr), flush=True)
        os.makedirs(a.out, exist_ok=True)
        with open(os.path.join(a.out, "probe.json"), "w") as f:
            json.dump(pr, f, indent=1)
    nj_states = [s.strip().upper() for s in a.nj_states.split(",") if s.strip().upper() in states]
    if a.synthetic:
        want, nj_want = [], []
    os.makedirs(a.out, exist_ok=True)
    work = os.path.join(a.out, ".work")
    os.makedirs(work, exist_ok=True)
    # On disk, spilling to disk past the memory limit: the East Coast is millions of rows on a 16 GB runner.
    con = duckdb.connect(os.path.join(work, "cold.duckdb"))
    con.execute("set threads=4")
    con.execute("set memory_limit='8GB'")
    con.execute(f"set temp_directory='{os.path.join(work, 'spill')}'")
    con.execute("set preserve_insertion_order=false")
    man = {"started": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "states": states, "sources": {}, "licences": {k: {"licence": v[1], "attribution": v[2]} for k, v in LIC.items() if k in want or k in nj_want}}
    small = []
    county_tab, county_names = {}, {}
    if a.synthetic:
        small, county_tab = synthetic(os.path.join(work, "overture.parquet"), con)
        man["sources"]["overture"] = {"ok": True, "synthetic": True}
        man["licences"] = {k: {"licence": v[1], "attribution": v[2]} for k, v in LIC.items()}
    elif "NJ" in states:
        try:
            county_tab, county_names = NJS.nj_county_map(get)
            man["county_area"] = {"source": "Census 2020 codes (county subdivisions, places by county)", "names": len(county_tab)}
            man["yardstick"] = NJS.yardstick(get, county_names)
            print(f"yardstick read: CBP {man['yardstick'].get('cbp_year', 'not read')} ({len(man['yardstick'].get('cbp_nj_by_county') or {})} counties), NES {man['yardstick'].get('nes_year', 'not read')}; tried {json.dumps((man['yardstick'].get('cbp_tried') or []) + (man['yardstick'].get('nes_tried') or []))}", flush=True)
        except Exception as e:
            man["county_area"] = {"error": str(e)[:120]}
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
    for r in small:
        if r.get("emp_signal") is None and r["source"] in BASE_SIGNAL:
            r["emp_signal"], r["signal_kind"] = BASE_SIGNAL[r["source"]]
    # The NJ sources: each read alone, a failure reported and the rest kept.
    for s in nj_want:
        t0, b0, n0 = time.time(), rx_bytes(), len(small)
        info = {}
        try:
            if s == "sba_ppp":
                con.execute("install httpfs; load httpfs")
            if s == "nces_ccd":
                # School districts with their own website (NCES CCD LEA directory).
                rows, extra = NJE.read_ccd(get, set(nj_states), work, UA)
                got = [dict(rec("nces_ccd", r["id"], r["name"], r["website"], "school_district", r["state"], r["zip"], (r["city"] or "").title() or None, None, dataset=extra.get("file")), emp_signal=0.95, signal_kind="public school district") for r in rows if r.get("name")]
            else:
                got, extra = NJS.read(s, nj_states, get, rec, con=con, seconds=a.nj_seconds, work=work, ua=UA, practices=a.nppes_practices)
            small += got
            info.update(ok=True, records=len(got), **{k: v for k, v in (extra or {}).items()})
        except Exception as e:
            info.update(ok=False, error=f"{type(e).__name__}: {str(e)[:120]}")
        info.update(seconds=round(time.time() - t0, 1), bytes_in=rx_bytes() - b0, dropped=NJS.DROPS.get(s, {}))
        man["sources"][s] = info
        print(f"{s}: {'read ' + str(len(small) - n0) + ' record(s)' if info.get('ok') else 'not read (' + info.get('error', '') + ')'} in {info['seconds']} s, {round(info['bytes_in'] / 1048576, 1)} MB in; not kept {json.dumps(NJS.DROPS.get(s, {}))}; {json.dumps({k: v for k, v in info.items() if k not in ('ok', 'error', 'records', 'seconds', 'bytes_in', 'dropped')})}", flush=True)
    t1 = time.time()
    # Every record in one table, the same columns whatever the source.
    small_path = os.path.join(work, "small.ndjson")
    with open(small_path, "w") as f:
        for r in small:
            f.write(json.dumps(r) + "\n")
    parts = []
    if small:
        parts.append(f"select * from read_json('{small_path}', columns={{location_id:'varchar',source:'varchar',source_id:'varchar',lic:'varchar',licence:'varchar',attribution:'varchar',dataset:'varchar',name:'varchar',website:'varchar',domain:'varchar',category:'varchar',state:'varchar',zip:'varchar',zip3:'varchar',county:'varchar',city:'varchar',address:'varchar',lat:'double',lon:'double',size_hint:'bigint',brand:'varchar',confidence:'double',emp_signal:'double',signal_kind:'varchar',county_area:'varchar'}})")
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
          nullif(substr({z}, 1, 5), ''), nullif(substr({z}, 1, 3), ''), null, o.city, o.address, o.lat, o.lon, 0, o.brand, o.confidence,
          round(0.25 + case when {own} is not null then 0.15 else 0 end + case when o.brand is not null then 0.1 else 0 end + 0.1 * coalesce(o.confidence, 0.5), 3), 'business listing', null::varchar from read_parquet('{ov}') o""")
    if not parts:
        print("nothing read")
        sys.exit(1)
    st_list = ",".join(f"'{s}'" for s in states)
    con.execute(f"create table loc as select * from ({' union all '.join(parts)}) t(location_id, source, source_id, lic, licence, attribution, dataset, name, website, domain, category, state, zip, zip3, county, city, address, lat, lon, size_hint, brand, confidence, emp_signal, signal_kind, county_area) where state in ({st_list}) and coalesce(name, '') <> ''")
    con.execute("update loc set zip = nullif(zip, ''), zip3 = nullif(zip3, '')")
    # Minimised before anything is written: person-like listings dropped, then
    # every column that would say where a person is or how to reach them.
    t_min = time.time()
    before = dict(con.execute("select state, count(*) from loc group by 1").fetchall())
    people = drop_people(con, "loc")
    for c in ("website", "address", "zip", "lat", "lon", "county"):
        con.execute(f"alter table loc drop column {c}")
    dropped = sum(sum(v.values()) for v in people.values())
    man["minimised"] = {
        "rule": "PERSON_RULE in natcold.py: no own business domain; name of 2-4 words of letters only, no business word, no digit or '&'; with a credential/honorific or a common given name first. Overture records and the NJ sources that can name a person (irs_eo, sba_ppp, nppes, sec).",
        "kept_columns": "name, domain, category, state, zip3, city, size_hint, brand, confidence, source, source_id, location_id, licence, attribution, dataset, rec_hash, employer_key, emp_signal, signal_kind, county_area (NJ county from city and ZIP3)",
        "dropped_columns": "website (full address; the domain is kept), address, zip (5-digit; ZIP3 kept), lat, lon, county; phones, emails and socials are never read",
        "person_like_dropped": dropped, "person_like_by_state": people, "records_before": sum(before.values()),
        "share_dropped": round(dropped / max(1, sum(before.values())), 5), "seconds": round(time.time() - t_min, 1),
    }
    print(f"minimised: {dropped} person-like record(s) dropped of {sum(before.values())} ({round(100 * dropped / max(1, sum(before.values())), 2)}%); NJ {sum(people.get('NJ', {}).values())}, NY {sum(people.get('NY', {}).values())}, PA {sum(people.get('PA', {}).values())}; street address, 5-digit ZIP, coordinates, county and full web address not kept", flush=True)
    # county_area (NJ): the one county a record's city and ZIP3 point to (Census 2020 codes), else none; never from an address.
    if county_tab:
        cpath = os.path.join(work, "cty.ndjson")
        with open(cpath, "w") as f:
            for c, z in con.execute("select distinct city, zip3 from loc where state = 'NJ' and county_area is null").fetchall():
                f.write(json.dumps({"city": c, "zip3": z, "county": NJS.county_of(c, z, county_tab)}) + "\n")
        con.execute(f"create table cty as select * from read_json('{cpath}', columns={{city:'varchar',zip3:'varchar',county:'varchar'}})")
        con.execute("update loc set county_area = cty.county from cty where loc.state = 'NJ' and loc.county_area is null and loc.city is not distinct from cty.city and loc.zip3 is not distinct from cty.zip3")
        r = con.execute("select count(*), count(county_area) from loc where state = 'NJ'").fetchone()
        man.setdefault("county_area", {}).update(nj_records=r[0], nj_with_county=r[1])
        man["nj_city_county"] = {c: next(iter(v)) for c, v in sorted(county_tab.items()) if len(v) == 1}
    con.execute("alter table loc add column rec_hash varchar")
    con.execute("update loc set rec_hash = md5(concat_ws('|', name, domain, category, zip3, city, size_hint::varchar, brand, emp_signal::varchar, county_area))")
    # A source's id held once (a place read twice where boxes or files overlap): the same row chosen every run.
    dup_ids = con.execute("select count(*) - count(distinct location_id) from loc").fetchone()[0]
    if dup_ids:
        con.execute("create or replace table loc as select * from loc qualify row_number() over (partition by location_id order by rec_hash) = 1")
    man["duplicate_ids_dropped"] = dup_ids
    # One employer, many locations: its own domain, else its name in its state.
    con.execute(r"""alter table loc add column employer_key varchar""")
    newl = ",".join(repr(x) for x in NEW_SOURCES)
    basel = ",".join(repr(x) for x in BASE_SOURCES)
    con.execute(f"""update loc set employer_key = case when domain is not null then 'd:' || domain
      when source = 'census_gov' then 'g:' || source_id
      when source in ({newl}) then 'n:' || {NJS.norm_name_sql('name')} || '|' || state
      else 'n:' || regexp_replace(lower(name), '[^a-z0-9]+', ' ', 'g') || '|' || state end""")
    # Dedup of the NJ sources against what is held: the same business (normalised name in the same city and state, or the
    # same own domain in the same city) is one location; the new record's evidence is kept on that employer (corroboration).
    t_d = time.time()
    ck = "trim(regexp_replace(regexp_replace(regexp_replace(lower(coalesce(city, '')), '[^a-z0-9]+', ' ', 'g'), '^ *(the )?(township|borough|city|town|village) of ', ''), ' (township|twp|borough|boro|city|town|village|cdp) *$', ''))"
    con.execute("alter table loc add column nn varchar")
    con.execute("alter table loc add column ck varchar")
    con.execute(f"update loc set nn = {NJS.norm_name_sql('name')}, ck = {ck}")
    con.execute("create table corrob (employer_key varchar, source varchar, emp_signal double, signal_kind varchar, state varchar, reason varchar, source_id varchar)")
    con.execute(f"""create table m as select n.location_id, min(b.employer_key) as to_key from loc n join loc b on n.nn = b.nn and n.ck = b.ck and n.state = b.state
      where n.source in ({newl}) and b.source in ({basel}) and length(n.nn) >= 3 and n.ck <> '' group by 1""")
    con.execute(f"""insert into m select n.location_id, min(b.employer_key) from loc n join loc b on n.domain = b.domain and n.ck = b.ck and n.state = b.state
      where n.source in ({newl}) and b.source in ({basel}) and n.location_id not in (select location_id from m) group by 1""")
    dedup = {"same business as a record already held": dict(con.execute("select n.source, count(*) from m join loc n using (location_id) group by 1").fetchall())}
    con.execute("insert into corrob select m.to_key, n.source, n.emp_signal, n.signal_kind, n.state, 'held', n.source_id from m join loc n using (location_id)")
    con.execute("delete from loc where location_id in (select location_id from m)")
    con.execute(f"""create table k as select location_id, row_number() over w as rn, first(employer_key) over w as keep_key from loc
      where source in ({newl}) and length(nn) >= 3 and ck <> '' window w as (partition by nn, ck, state, coalesce(county_area, '') order by emp_signal desc nulls last, location_id)""")
    dedup["same business in another NJ source record"] = dict(con.execute("select l.source, count(*) from k join loc l using (location_id) where k.rn > 1 group by 1").fetchall())
    con.execute("insert into corrob select k.keep_key, l.source, l.emp_signal, l.signal_kind, l.state, 'new', l.source_id from k join loc l using (location_id) where k.rn > 1")
    con.execute("delete from loc where location_id in (select location_id from k where rn > 1)")
    con.execute("alter table loc drop column nn")
    con.execute("alter table loc drop column ck")
    man["dedup"] = {"rule": "an NJ-source record with the same normalised name (legal suffixes, case and punctuation removed) in the same city and state as a record already held, or the same own domain in the same city, is folded into that employer; its evidence is kept (corroborated_by, emp_signal); among the NJ sources, one record per name, city and state", "removed": dedup, "seconds": round(time.time() - t_d, 1)}
    print(f"dedup of the NJ sources: {json.dumps(dedup)}", flush=True)
    classes = " ".join(f"when regexp_matches(lower(coalesce(category,'')), '{p}') then '{c}'" for p, c, _ in CLASS)
    weights = " ".join(f"when regexp_matches(lower(coalesce(category,'')), '{p}') then {w}" for p, _, w in CLASS)
    # The employer's state: where most of its locations are (two small steps, not a mode per employer: memory stays flat).
    con.execute("create table es as select employer_key, state, count(*) as n from loc group by 1, 2")
    con.execute("create table est as select employer_key, arg_max(state, n) as state, list(state order by n desc) as states from es group by 1")
    con.execute(f"""create table emp as
      select g.*, est.state, est.states from (
        select employer_key, min(name) as name, min(domain) as domain,
          count(*) as locations, list(distinct source) as sources, list(distinct lic) as lics,
          min(category) as category, arg_max(case {classes} else 'other' end, case {weights} else 0.4 end) as class, max(case {weights} else 0.4 end) as class_weight,
          max(size_hint) as size_hint, max(confidence) as confidence, min(brand) as brand,
          max(emp_signal) as loc_signal, list(distinct signal_kind) as signal_kinds, mode(county_area) as county_area
        from loc group by employer_key) g join est using (employer_key)""")
    # The genuine-employer signal: the strongest evidence held for it, a little more for each further independent source.
    con.execute("create table cor as select employer_key, max(emp_signal) as sig, list(distinct source) as srcs, list(distinct signal_kind) as kinds from corrob group by 1")
    con.execute("alter table emp add column corroborated_by varchar[]")
    con.execute("alter table emp add column emp_signal double")
    con.execute("update emp set corroborated_by = cor.srcs, signal_kinds = list_distinct(list_concat(emp.signal_kinds, cor.kinds)), loc_signal = greatest(coalesce(emp.loc_signal, 0), cor.sig) from cor where emp.employer_key = cor.employer_key")
    con.execute("update emp set emp_signal = round(least(1, coalesce(loc_signal, 0.3) + 0.1 * (len(list_distinct(list_concat(sources, coalesce(corroborated_by, [])))) - 1)), 3)")
    con.execute("alter table emp drop column loc_signal")
    enrich(con, a, man, work, prev_dir=a.prev)
    con.execute("drop table es")
    con.execute("drop table est")
    # The careers-page check is tried first where it is most likely to find one: a website,
    # the owner's regions (NJ, then NY/PA, then the rest of the East Coast), size and kind.
    con.execute("""alter table emp add column promise double""")
    # NJ: the owner's priority counties first, then the counties around them (allocation in natcat.mjs adapts to demand).
    prio = ",".join(repr(c) for c in NJS.NJ_PRIORITY)
    around = ",".join(repr(c) for c in NJS.NJ_AROUND)
    con.execute(f"""update emp set promise = round(100 * (case when domain is null then 0 else 1 end) * (
        0.30 * case when state = 'NJ' then case when county_area in ({prio}) then 1 when county_area in ({around}) then 0.95 else 0.9 end when state in ('NY','PA') then 0.75 else 0.5 end
      + 0.20 * least(1, ln(1 + locations) / ln(50))
      + 0.10 * least(1, ln(1 + coalesce(size_hint, 0)) / ln(5000))
      + 0.10 * class_weight
      + 0.10 * coalesce(confidence, 0.5)
      + 0.20 * coalesce(emp_signal, 0.3)), 1)""")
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
    # The shortlist by the owner's split (NJ 60%, NY+PA 20%, the rest of the East Coast 15%, elsewhere 5%), each part
    # its own most promising; room a part cannot fill goes to the most promising left.
    cols = "employer_key, name, domain, state, sources[1] as source, category, class, locations, size_hint, promise, county_area, emp_signal"
    rest_east = ",".join(repr(x) for x in EAST if x not in ("NJ", "NY", "PA"))
    sl, taken = [], set()
    for cond, share in (("state = 'NJ'", 0.60), ("state in ('NY','PA')", 0.20), (f"state in ({rest_east})", 0.15), (f"state not in ({','.join(repr(x) for x in EAST)})", 0.05)):
        for r in con.execute(f"select {cols} from emp where domain is not null and {cond} order by promise desc, employer_key limit {int(a.shortlist * share)}").fetchall():
            sl.append(r)
            taken.add(r[0])
    if len(sl) < a.shortlist:
        for r in con.execute(f"select {cols} from emp where domain is not null order by promise desc, employer_key limit {int(a.shortlist) + len(taken)}").fetchall():
            if len(sl) >= a.shortlist:
                break
            if r[0] not in taken:
                sl.append(r)
                taken.add(r[0])
    sl.sort(key=lambda r: (-(r[9] or 0), r[0]))
    short_by = {}
    with gzip.open(os.path.join(a.out, "shortlist.ndjson.gz"), "wt") as f:
        for _, n, d, st, so, ca, cl, lo, sz, pr, cty, sig in sl:
            f.write(json.dumps({"name": n, "domain": d, "state": st, "source": so, "category": ca, "class": cl, "locations": lo, "size": sz, "promise": pr, "county": cty, "signal": sig}) + "\n")
            short_by.setdefault(st, {})[so] = short_by.setdefault(st, {}).get(so, 0) + 1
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
    # An employer has a website when its own record gives one or enrichment found it (emp.domain); counted where its locations are.
    con.execute("create or replace table wl as select l.state, l.employer_key, (l.domain is not null or e.domain is not null) as web from loc l left join (select employer_key, domain from emp) e using (employer_key)")
    for st, locs, emps, web in con.execute("select state, count(*), count(distinct employer_key), count(distinct employer_key) filter (where web) from wl group by 1 order by 1").fetchall():
        by_state[st] = {"locations": locs, "employers": emps, "employers_with_website": web}
    by_src = {}
    for so, st, n in con.execute("select source, state, count(*) from loc group by 1, 2 order by 1, 2").fetchall():
        by_src.setdefault(so, {})[st] = n
    tot = con.execute("select count(*), count(distinct employer_key), count(distinct employer_key) filter (where web) from wl").fetchone()
    region = {}
    for name, sts in (("NJ", ["NJ"]), ("NY", ["NY"]), ("PA", ["PA"]), ("east_coast", states)):
        r = con.execute(f"select count(*), count(distinct employer_key), count(distinct employer_key) filter (where web) from wl where state in ({','.join(repr(s) for s in sts)})").fetchone()
        region[name] = {"locations": r[0], "employers": r[1], "employers_with_website": r[2]}
    # NJ apart: by county (from city and ZIP3), what the NJ sources added after dedup, and the genuine-employer share
    # (employers with strong evidence: emp_signal 0.6 or more, i.e. a regulated institution, a filer with revenue or
    # jobs reported, a licensed facility, a government, or two independent sources). Counts only.
    nj = {}
    if "NJ" in states:
        newl = ",".join(repr(x) for x in NEW_SOURCES)
        for cty, locs, emps, web, strong in con.execute("select coalesce(county_area, '(county not settled)'), count(*), count(distinct employer_key), count(distinct employer_key) filter (where domain is not null), count(distinct employer_key) filter (where emp_signal >= 0.6) from loc where state = 'NJ' group by 1 order by 1").fetchall():
            nj.setdefault("by_county_locations", {})[cty] = {"locations": locs, "employers_seen": emps, "with_website": web, "strong_location_evidence": strong}
        for cty, emps, web, strong, added, evw in con.execute(f"select coalesce(county_area, '(county not settled)'), count(*), count(*) filter (where domain is not null), count(*) filter (where emp_signal >= 0.6), count(*) filter (where list_has_all([{newl}], sources)), count(*) filter (where emp_signal >= 0.6 and domain is not null) from emp where state = 'NJ' group by 1 order by 1").fetchall():
            nj.setdefault("by_county", {})[cty] = {"employers": emps, "with_website": web, "genuine_employer_evidence": strong, "added_by_nj_sources": added, "evidence_with_website": evw}
        for so, added, web, strong in con.execute(f"select sources[1], count(*), count(*) filter (where domain is not null), count(*) filter (where emp_signal >= 0.6) from emp where state = 'NJ' and list_has_all([{newl}], sources) group by 1 order by 1").fetchall():
            nj.setdefault("added_by_source", {})[so] = {"employers_added": added, "with_website": web, "genuine_employer_evidence": strong}
        for so, n in con.execute("select source, count(*) from (select unnest(corroborated_by) as source from emp where state = 'NJ') group by 1 order by 1").fetchall():
            nj.setdefault("corroborated_by_source", {})[so] = n
        for so, n, strong in con.execute("select source, count(*), count(*) filter (where emp_signal >= 0.6) from loc where state = 'NJ' group by 1 order by 1").fetchall():
            nj.setdefault("locations_by_source", {})[so] = {"locations": n, "strong_evidence": strong}
        r = con.execute("select count(*), count(*) filter (where emp_signal >= 0.6), count(*) filter (where domain is not null), count(*) filter (where domain is not null and emp_signal >= 0.6), count(*) filter (where corroborated_by is not null) from emp where state = 'NJ'").fetchone()
        nj["employers"] = {"all": r[0], "genuine_employer_evidence": r[1], "share_genuine": round(r[1] / max(1, r[0]), 4), "with_website": r[2], "with_website_and_evidence": r[3], "corroborated": r[4]}
        nj["shortlist"] = {"NJ": sum(short_by.get("NJ", {}).values()), "NJ_priority_counties": sum(1 for x in sl if x[3] == "NJ" and x[10] in NJS.NJ_PRIORITY)}
        print(f"NJ: {json.dumps(nj['employers'])}; shortlist {json.dumps(nj['shortlist'])}", flush=True)
        print(f"NJ added by the NJ sources (after dedup): {json.dumps(nj.get('added_by_source', {}))}; corroborated (folded into a held employer) {json.dumps(nj.get('corroborated_by_source', {}))}", flush=True)
        for cty, v in nj.get("by_county", {}).items():
            print(f"NJ county {cty}: {json.dumps(v)}", flush=True)
    yard = man.get("yardstick") or {}
    if yard.get("cbp_nj_by_county"):
        est = sum(v["establishments"] for v in yard["cbp_nj_by_county"].values()) + int((yard.get("cbp_nj_statewide_unallocated") or {}).get("establishments", 0))
        nes = sum(v["nonemployer_firms"] for v in (yard.get("nes_nj_by_county") or {}).values())
        print(f"yardstick: CBP {yard.get('cbp_year')} NJ employer establishments {est}; nonemployer firms (NES {yard.get('nes_year', 'n/a')}) {nes or 'n/a'}", flush=True)
        for cty, v in yard["cbp_nj_by_county"].items():
            print(f"yardstick county {cty}: CBP establishments {v['establishments']}, employees {v['employees']}, by size {json.dumps(v['by_size'])}; nonemployer firms {(yard.get('nes_nj_by_county') or {}).get(cty, {}).get('nonemployer_firms', 'n/a')}", flush=True)
    man["nj"] = nj
    man["nj_sources_dropped"] = NJS.DROPS
    # Query speed on the files as written.
    glob = os.path.join(a.out, "loc-*.parquet")
    eglob = os.path.join(a.out, "emp-*.parquet")
    qs = {
        "count by state": f"select state, count(*) from read_parquet('{glob}', union_by_name=true) group by 1",
        "NJ zip3 070 locations": f"select count(*) from read_parquet('{glob}', union_by_name=true) where state = 'NJ' and zip3 = '070'",
        "NJ top 500 by promise": f"select name, domain from read_parquet('{eglob}', union_by_name=true) where state = 'NJ' and domain is not null order by promise desc limit 500",
        "one domain (dedup)": f"select count(*) from read_parquet('{eglob}', union_by_name=true) where domain = 'example.com'",
        "east coast employers with website": f"select count(*) from read_parquet('{eglob}', union_by_name=true) where domain is not null",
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
    notices(a.out, man)
    with open(os.path.join(a.out, "manifest.json"), "w") as f:
        json.dump(man, f, indent=1)
    sha256sums(a.out)
    ok, vr = verify(a.out)
    print(f"restore test on the files as written: {'PASS' if ok else 'FAIL'} (record hashes ok {vr['hash_ok']}, checksums ok {vr['checksum_ok']}, personal columns {len(vr['personal_columns'])})", flush=True)
    print(f"licences: {json.dumps(man['licences'])}")
    print(json.dumps({k: man.get(k) for k in ("totals", "regions", "size_mb", "seconds", "query_ms", "http", "changes", "duplicate_ids_dropped", "minimised")}), flush=True)
    for so, sts in by_src.items():
        print(f"by source {so}: {sum(sts.values())} location(s); NJ {sts.get('NJ', 0)}, NY {sts.get('NY', 0)}, PA {sts.get('PA', 0)}")
    for st, r in by_state.items():
        print(f"state {st}: locations {r['locations']}, employers {r['employers']}, with website {r['employers_with_website']}; shortlist {sum(short_by.get(st, {}).values())}; kinds {json.dumps(classes_by.get(st, {}))}")


if __name__ == "__main__":
    main()
