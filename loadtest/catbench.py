# The COLD tier's size and speed, measured: synthetic employer records shaped
# like the real ones (name, domain, careers address, state, city, ZIP,
# industry code, source and its id, position, size, system, status, last
# seen, priority, postings in 30 days), written as Parquet partitioned by
# state (zstd), then the queries the catalogue asks of it, timed with DuckDB.
# Synthetic rows only; nothing real.
#
#   python3 loadtest/catbench.py 100000 500000 1000000 3000000
import os, shutil, sys, tempfile, time
import duckdb

STATES = "NJ NY PA CT MA RI NH VT ME DE MD DC VA WV NC SC GA FL AL MS TN KY OH MI IN IL WI MN IA MO AR LA TX OK KS NE SD ND MT WY CO NM AZ UT NV ID WA OR CA AK HI".split()

def run(n, base):
    out = os.path.join(base, f"cold_{n}")
    con = duckdb.connect()
    con.execute("set threads=2")
    t = time.time()
    states = "[" + ",".join(f"'{s}'" for s in STATES) + "]"
    con.execute(f"""
      copy (
        select i as id,
          'Employer ' || substr(md5(i::varchar), 1, 6 + (i % 14)::int) as name,
          case when i % 5 = 0 then null else substr(md5((i * 3)::varchar), 1, 6 + (i % 10)::int) || '.test' end as domain,
          case when i % 5 = 0 then null else 'https://' || substr(md5((i * 3)::varchar), 1, 6 + (i % 10)::int) || '.test/careers' end as careers_url,
          {states}[1 + (hash(i) % 51)::int] as state,
          'City ' || (hash(i * 7) % 900) as city,
          lpad(((hash(i * 3) % 99999))::varchar, 5, '0') as zip,
          (hash(i * 11) % 900000 + 100000)::int as naics,
          ['fdic','ipeds','ncua','cms','overture','osm','state','found'][1 + (hash(i * 13) % 8)::int] as source,
          substr(md5((i * 5)::varchar), 1, 12) as source_id,
          38 + (hash(i * 17) % 1000) / 100.0 as lat,
          -80 - (hash(i * 19) % 2000) / 100.0 as lon,
          (hash(i * 23) % 5000)::int as size,
          case when i % 7 = 0 then ['workday','greenhouse','icims','adp','ukg','lever'][1 + (hash(i) % 6)::int] else null end as ats,
          ['new','pending','ok','failed'][1 + (hash(i * 29) % 4)::int] as status,
          timestamp '2026-11-30' - to_days((hash(i * 31) % 400)::int) as last_seen,
          (hash(i * 37) % 100)::int as priority,
          case when i % 9 = 0 then (hash(i) % 40)::int else 0 end as postings_30d
        from range({n}) t(i)
      ) to '{out}' (format parquet, partition_by (state), compression zstd)
    """)
    write_s = time.time() - t
    size = sum(os.path.getsize(os.path.join(d, f)) for d, _, fs in os.walk(out) for f in fs)
    glob = f"read_parquet('{out}/*/*.parquet', hive_partitioning = true)"
    q = {
      "count by state": f"select state, count(*) from {glob} group by 1",
      "NJ top-up (500 unverified, by priority)": f"select id, domain from {glob} where state = 'NJ' and status in ('new','failed') and domain is not null order by priority desc limit 500",
      "NJ+NY+PA actively hiring": f"select count(*) from {glob} where state in ('NJ','NY','PA') and postings_30d > 0",
      "one domain (dedup check)": f"select id from {glob} where domain = 'nothing-here.test'",
      "distinct domains": f"select count(distinct domain) from {glob}",
    }
    times = {}
    for k, sql in q.items():
      t = time.time(); con.execute(sql).fetchall(); times[k] = round((time.time() - t) * 1000)
    con.close()
    shutil.rmtree(out)
    return {"rows": n, "write_s": round(write_s, 1), "mb": round(size / 1048576, 1), "bytes_per_row": round(size / n, 1), "ms": times}

if __name__ == "__main__":
    base = tempfile.mkdtemp(prefix="catbench-")
    for n in [int(x) for x in sys.argv[1:]] or [100000]:
      print(run(n, base), flush=True)
    shutil.rmtree(base, ignore_errors=True)
