# Turning on the keyed feeds: ZipRecruiter, Adzuna, Jooble, USAJOBS

Four sources are built and switched off until the owner acts. Each step
below is free, done once, and takes effect from the next scheduled run
(`watch.yml` starts `feeds.yml` and `usajobs.yml` every 12 hours). Nobody
but the owner can do these steps: agents never set repository secrets or
variables.

What each source gives, so the expectation is right:

| Source | Read by | What it brings | Applies anywhere? |
|---|---|---|---|
| ZipRecruiter (its own read-only search for assistants) | `feeds.mjs` -> `zipmcp.mjs` | **Employers' names only**, for the resolver to find each employer's own careers system; postings then come from that system's reader | Never on ZipRecruiter |
| Adzuna (developer API) | `feeds.mjs` `fromAdzuna` | Employers' names near home, for the resolver | Never on Adzuna |
| Jooble (developer API) | `feeds.mjs` `fromJooble` | Employers' names near home, for the resolver | Never on Jooble |
| USAJOBS (official federal API) | `usajobs.mjs` | Federal **postings** near the person, saved to their queue | Federal applications need the person's own login.gov sign-in: filed for the person |

Where the secrets and variables go (both pages are the repository's own
settings; only the owner, as an admin, sees them):

- Secrets: <https://github.com/succincc/amiable-intro-spot/settings/secrets/actions> -> "New repository secret"
- Variables: <https://github.com/succincc/amiable-intro-spot/settings/variables/actions> -> "New repository variable"

Or, from a terminal signed in to GitHub as the owner (`gh auth login`), the
commands below. `gh secret set` asks for the value at a prompt, so the key
never lands in the shell's history.

---

## 1. ZipRecruiter (two switches, both needed)

No sign-up and no key: ZipRecruiter publishes a read-only search for
assistants (`https://api.ziprecruiter.com/mcp`, tool `search_jobs`; see
docs/BOARDS.md). It is off because GitHub's runners were refused (HTTP 403)
on both tries in November. A refusal costs one request and is not asked
again for 7 days.

**Switch 1, the owner's (repository variable):**

Name `ZIPRECRUITER`, value `on` (lower case, exactly). Read by `feeds.yml`
and `verify.yml` as `vars.ZIPRECRUITER`.

```sh
gh variable set ZIPRECRUITER --body on -R succincc/amiable-intro-spot
```

**Switch 2, the person's own (the panel):**

Open the panel's **Advanced** page (`/advanced`), find the **sources** row
in the search settings, tick **"ZipRecruiter search (read-only, no
account): finds which employers are hiring; ApplyNow never applies on
ZipRecruiter."**, and press **Save**. This writes `ziprecruiter` into the
person's `search_config.sources`. Today only the owner's own round asks
ZipRecruiter (`feeds.mjs` reads the owner's `sources`); a member's tick is
stored and not yet used by the runner.

**Proof it works** (`feeds.yml` log, step "Read the feeds"; counts only):

- Working: `  ziprecruiter: answered; tools offered N, the one read with is a search; calls C; postings read P; employers for this person's titles E; ... recorded`
  and, in the summary line, `matching the owner's titles and fresh: {..., "ziprecruiter": E}`.
- Refused again: `  ziprecruiter: refused (HTTP 403); ...` then, for 7 days, `  ziprecruiter: not asked (...)`. Nothing to fix on our side; the runner is not let in.
- Still off (either switch missing): `ziprecruiter: no key set or switched off, skipped`.

To turn it off: delete the variable (`gh variable delete ZIPRECRUITER -R succincc/amiable-intro-spot`) or untick the source.

---

## 2. Adzuna (free developer key: two secrets)

**Sign up (free):** <https://developer.adzuna.com/signup>. After confirming
the email, the dashboard (<https://developer.adzuna.com/admin/access_details>)
shows an **Application ID** and an **Application Key**.

**Secrets** (exact names `feeds.yml` reads: `secrets.ADZUNA_APP_ID`,
`secrets.ADZUNA_APP_KEY`):

```sh
gh secret set ADZUNA_APP_ID  -R succincc/amiable-intro-spot   # paste the Application ID
gh secret set ADZUNA_APP_KEY -R succincc/amiable-intro-spot   # paste the Application Key
```

Both are needed; with either missing Adzuna is skipped. The key goes only
in the query string of `api.adzuna.com/v1/api/jobs/us/search/...` and is
never printed.

**Proof it works** (`feeds.yml` log):

- Working: the line `adzuna: no key set or switched off, skipped` is **gone**,
  and the summary line names it: `read R posting(s); matching the owner's titles and fresh: {..., "adzuna": N, ...}`
  (N can be 0 on a quiet day; the key is working when no `adzuna` entry is
  in the `errors:` line).
- Wrong key: `errors: ["adzuna \"<first 16 letters of a title>\": HTTP 401", ...]`.
- Not set: `adzuna: no key set or switched off, skipped`.

---

## 3. Jooble (free developer key: one secret)

**Sign up (free):** <https://jooble.org/api/about> -> fill the form ("Get
API key"); the key arrives by email.

**Secret** (exact name `feeds.yml` reads: `secrets.JOOBLE_KEY`):

```sh
gh secret set JOOBLE_KEY -R succincc/amiable-intro-spot   # paste the key from the email
```

The key goes only in the address `https://jooble.org/api/<key>` and is
never printed. Six titles a run, in turn, so a free allowance lasts.

**Proof it works** (`feeds.yml` log):

- Working: `jooble: no key set or switched off, skipped` is **gone**, the
  summary line carries `"jooble": N`, and no `jooble` entry in `errors:`.
- Wrong key: `errors: ["jooble \"<title>\": HTTP 403", ...]` (or 401/404).
- Not set: `jooble: no key set or switched off, skipped`.

---

## 4. USAJOBS (free key plus the email it was issued to)

**Sign up (free):** <https://developer.usajobs.gov/apirequest/>. Request
the key **with the same email you sign in to ApplyNow with** (the secret
`APPLYPILOT_EMAIL` already in the repository); the key arrives by email.

**Secrets** (exact names `usajobs.yml` reads: `secrets.USAJOBS_KEY` and,
only if needed, `secrets.USAJOBS_EMAIL`):

```sh
gh secret set USAJOBS_KEY -R succincc/amiable-intro-spot     # paste the key
# Only if the key was requested with an address OTHER than the ApplyNow sign-in email:
gh secret set USAJOBS_EMAIL -R succincc/amiable-intro-spot   # paste that address
```

How they are used (`usajobs.mjs`, as USAJOBS documents): every request to
`https://data.usajobs.gov/api/search` carries the header
`Authorization-Key: <USAJOBS_KEY>` and the header
`User-Agent: <USAJOBS_EMAIL, else APPLYPILOT_EMAIL>`. Neither value is
printed, and they go to no other host. A key that does not match the email
is refused on the first ask and the run stops there.

**Proof it works** (`usajobs.yml` log, step "Read USAJOBS"):

- Working: `result: {"asked":A,"answered":A,"read":R,"wanted":W,"saved":S,"errors":{}}; saved`
  with `answered` equal to `asked` and `errors` empty (`R` and `S` can be
  0 where nothing federal is near; a run started with `apply=false` ends
  `; report only` and saves nothing).
- Wrong key or wrong email: `result: {...,"errors":{"HTTP 401":1}}` (or 403) after one ask.
- Not set: `No USAJOBS key is set (the secret USAJOBS_KEY; ...); nothing read.`

---

## 5. CareerOneStop (the state job banks: free token plus user id)

The U.S. Department of Labor's job search over the National Labor Exchange: every state's own job bank (New
Jersey's among them), local and not remote. Like Jooble, only employers' names are kept, and the resolver finds each
one's own application. It runs for the owner's town and for each member's own titles and town.

1. Register for the free Web API at careeronestop.org (Developers → "Web API" → request access). The reply gives a
   **user ID** and an **API token**.
2. Set both as repository secrets (exact names `feeds.yml` reads):

```
gh secret set CAREERONESTOP_USERID -R succincc/amiable-intro-spot   # paste the user ID
gh secret set CAREERONESTOP_TOKEN  -R succincc/amiable-intro-spot   # paste the token
```

Unset, nothing is asked. A refused token (401/403) ends that run's asking and shows as `careeronestop: HTTP 401`.

---

## After setting them

Nothing else to change. To see the proof without waiting up to 12 hours,
the coordinator (not an agent on a branch) can start, on `main`:

- `feeds.yml` with `apply=false` (about 2 min; reads the owner's search
  settings and the employer lists, writes nothing but the ZipRecruiter ask
  record);
- `usajobs.yml` with `apply=false` (about 1 min; reads each person's
  search settings, writes nothing).

and read the lines above in each log.
