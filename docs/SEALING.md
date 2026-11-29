# Sealing stored secrets

What is sealed, how to turn it on, how to undo it. No secret appears in
this file or in any log; every step below reports counts only.

## What is sealed

| Table | Columns | Read by |
| --- | --- | --- |
| `google_tokens` | `refresh_token`, `access_token` | the panel's server (Gmail) |
| `user_keys` | `gemini_key`, `groq_key` | the panel's server (scoring, inbox) and the engine (`ownkey.mjs`) |
| `call_keys` | `voice_key`, `phone_token` | the panel's server (the phone assistant, which stays switched off) |
| `site_accounts` | `password` | the panel's server (settings) and the engine (every employer-portal sign-in, through one helper in `apply.mjs`) |
| `site_accounts` | `session_state` (saved browser sessions of employers' portals) | the engine (`apply.mjs`) only |

Each value is stored as `sealed:v1:<key id>:<iv>:<ciphertext>`: AES-256-GCM,
a fresh IV per value, the table and column bound in, so a value copied to
another column will not open. The key is `SEAL_KEY`, 32 random bytes in
base64, held by the panel's server and by the GitHub runner. It is never in
the database, never in the browser, never printed. The key id is the first
8 hex characters of the key's SHA-256: it names the key without revealing it.

The browser never sees these values: it is told only whether one is saved.
The admin page shows the same yes or no.

**Portal passwords (phase B).** The settings page reads and saves sign-ins
through the panel's server
(`site-accounts.functions.ts`), which opens each password for its own person
only and seals it on the way in; the browser no longer touches the table.
The engine seals and opens in its one database helper, so every reader and
writer of a portal sign-in sees the password as it is.

**Saved browser sessions** (`site_accounts.session_state`, a JSON column)
are sealed as their JSON text and kept as one sealed string inside the
column, so no database change was needed; opened, they become the same
object again. The engine seals and opens them in its database helper
(`apply.mjs`); the seal workflow counts, seals and unseals them with the
rest.

**No job board's sign-in is among them.** The board logins card, the
extension's session sync and the board runner that used them are removed
(`docs/BOARDS.md`). The panel takes no browser session at all and refuses a
board's host; the engine and the database refuse it too; and migration
20261130200000 deletes every board sign-in that was stored, password and
session with it.

## Turning it on

1. **Publish the panel** (the paste block in the report). The code opens
   sealed values and seals new ones only when a key is set; with no key it
   behaves exactly as before. Nothing else changes at this step.
2. **Make a key.** In any browser, open the developer console on any page
   and run
   `btoa(String.fromCharCode(...crypto.getRandomValues(new Uint8Array(32))))`.
   It prints 44 characters ending in `=`. It is made on your computer and
   sent nowhere. Keep it in your password manager: if it is lost, sealed
   values cannot be opened (people would reconnect Gmail and re-enter their
   keys; nothing else is lost).
3. **Give it to the runner first:** GitHub, the repository, Settings,
   Secrets and variables, Actions, New repository secret, name `SEAL_KEY`.
4. **Then to the panel:** in Lovable, add a secret named `SEAL_KEY` with the
   same value. From this moment new Gmail connections and saved keys are
   stored sealed; the runner can already open them (step 3).
5. **Count:** Actions, `seal`, Run workflow, mode `report`. Expect every
   saved value under `plain`, `key` showing the key id, `failed` 0.
6. **Seal what is already there:** run `seal` with mode `seal`. Expect
   `written` to match step 5's `plain`, and `failed` 0. Run `report` again:
   everything is under `current`.
7. **Check it works:** the next mailbox read (hourly) still reads mail; an
   applying round for anyone with their own key still prints "writing on
   this person's own key."

## The way back

Run `seal` with mode `unseal` while the key is still set. Every value goes
back exactly as it was (each is opened and compared before it is written,
and read back after). Then remove `SEAL_KEY` from Lovable, then from GitHub.

## Changing the key

1. Make a new key (step 2 above).
2. In both places: set `SEAL_KEY_PREVIOUS` to the old key and `SEAL_KEY` to
   the new one (GitHub first, then Lovable).
3. Run `seal` with mode `reseal`, then `report`: everything under `current`.
4. Remove `SEAL_KEY_PREVIOUS` from both places.

## What protects against what

- A copy of the database (a backup, an export, a leaked read key) holds no
  usable token or key.
- A person's rows are still kept from every other person by row-level
  security; sealing is a second wall behind it, not a replacement.
- The owner's engine session can read another person's rows only by naming
  them (`isolation.mjs`, 7 tests). With sealing, what it can read of their
  secrets is ciphertext unless the runner holds the key, which it needs only
  to apply with that person's own model key.
