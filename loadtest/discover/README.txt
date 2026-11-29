Synthetic fixtures for discover.mjs (unit.mjs, "discover:" and "coverage:"
checks; loadtest/discover/e2e.mjs). Every employer and posting is made up;
nothing here is a real site. world.mjs maps each address to the answer a
site would give (status, headers, a file in this folder or an inline
body); unit.mjs serves them through a fake fetch, and e2e.mjs through a
server on this machine, so no request leaves it.

Two webs:
  PAGES   the first: an employer's map and JobPosting pages, pages that name
          a hiring system, feeds (RSS, Atom, XML, open-data JSON).
  PAGES2  the second, for what was added after the first production run:
          the hiring systems that publish their own lists (sys-*.{atom,rss,
          json,xml,html}: one made-up answer of each published shape), a
          careers address that answers from another site, a landing page
          whose list is one press further in, a map of maps with a plain
          name, the employer's own careers address, a host never read.

Hosts are under .test, except where a reader builds a system's real
address itself (Bullhorn's public list, JobDiva's feed, Breezy, Personio,
Taleo's business edition): those names are answered from this folder like
any other, and governmentjobs.com is there only to show it is never asked.

e2e.mjs runs discover.mjs as the workflow does, against a database with
the production structure (see its first lines for how).
