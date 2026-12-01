# The catalogue monitor's list (monitor.mjs): the cold tier's employers with a
# website, each with the ZIP3 most of its locations are in (the cold tier
# keeps ZIP3, not the county), the most promising first. Public business
# records only; the columns natcold.py publishes, nothing added.
#   python3 -I monitorlist.py DIR NJ,NY,PA out.ndjson.gz
import glob
import gzip
import json
import os
import sys

import duckdb

src, states, out = sys.argv[1], [s.strip().upper() for s in sys.argv[2].split(",") if s.strip()], sys.argv[3]
con = duckdb.connect()
n = 0
with gzip.open(out, "wt") as f:
    for st in states:
        if not (len(st) == 2 and st.isalpha()):
            continue
        emp = os.path.join(src, f"emp-{st}.parquet")
        if not os.path.exists(emp):
            print(f"no employers file for one state asked; skipped", flush=True)
            continue
        locs = sorted(glob.glob(os.path.join(src, f"loc-*-{st}.parquet")))
        # The ZIP3 most of its locations are in; a tie goes to the lowest ZIP3 (the same answer on every run and DuckDB version).
        src_l = f"read_parquet({json.dumps(locs).replace(chr(34), chr(39))})"
        zq = f"(select employer_key, zip3 from (select employer_key, zip3, row_number() over (partition by employer_key order by count(*) desc, zip3) as rn from {src_l} where zip3 is not null group by 1, 2) where rn = 1)" if locs else "(select null::varchar as employer_key, null::varchar as zip3 where false)"
        q = f"select e.name, e.domain, e.state, e.sources[1], e.class, e.locations, e.size_hint, e.promise, z.zip3 from read_parquet('{emp}') e left join {zq} z using (employer_key) where e.domain is not null order by e.promise desc"
        for name, domain, state, source, cls, locations, size, promise, zip3 in con.execute(q).fetchall():
            f.write(json.dumps({"name": name, "domain": domain, "state": state, "source": source, "class": cls, "locations": locations, "size": size, "promise": promise, "zip3": zip3}) + "\n")
            n += 1
print(f"monitor list: {n} employer(s) with a website", flush=True)
