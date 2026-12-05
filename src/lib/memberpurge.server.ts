/* eslint-disable @typescript-eslint/no-explicit-any */
// Removing a person (members.functions.ts removeMember) removes all of them.
//
// Deleting the login takes every row that refers to it (ON DELETE CASCADE):
// almost every table. Three tables hold the person's id with no reference
// to the login (assessments, job_events, posting_seen), so their rows were
// left behind after a removal: the person's assessments, their postings'
// history and what they were shown. And the files they added (the resume in
// the private store under u/<id>/, their yearly archives under <id>/) are
// not rows at all. All of that is removed here first, with the server's
// key, then the login; then what is left of the person is counted.
//
// A table that is not there (an older database) is passed over; a file
// store that answers with an error is reported, not hidden.

/** Tables holding a person's id with no ON DELETE CASCADE to the login. */
export const LOOSE_TABLES = ["assessments", "job_events", "posting_seen"] as const;

/** Where a person's files are: [bucket, folder]. */
export const FILE_PLACES = (id: string): Array<[string, string]> => [
  ["artifacts", `u/${id}`],
  ["archive", id],
  // Beta "Report a Problem" screenshots (20261213140500): <id>/<uuid>.png
  ["support", id],
];

const missingTable = (e: any) =>
  /does not exist|schema cache|PGRST20[05]|42P01/i.test(String(e?.message ?? e?.code ?? ""));

/** Every file under a folder of a bucket (folders read in turn), at most `cap`. */
async function filesUnder(
  storage: any,
  bucket: string,
  folder: string,
  cap = 2000,
): Promise<string[]> {
  const out: string[] = [];
  const queue = [folder];
  while (queue.length && out.length < cap) {
    const dir = queue.shift()!;
    const { data, error } = await storage.from(bucket).list(dir, { limit: 1000 });
    if (error) throw new Error(`${bucket}: ${String(error.message ?? error).slice(0, 120)}`);
    for (const f of data ?? []) {
      const p = `${dir}/${f.name}`;
      // A folder is listed with no id; a file has one.
      if (f.id == null) queue.push(p);
      else out.push(p);
    }
  }
  return out;
}

/**
 * The person's files removed, in every place of FILE_PLACES or only the buckets named (a reset keeps the yearly
 * archive, whose ledger it keeps). `admin` is the server's own client. Counts and problems only.
 */
export async function removePersonFiles(
  admin: any,
  id: string,
  buckets: string[] | null = null,
): Promise<{ files: number; problems: string[] }> {
  const out = { files: 0, problems: [] as string[] };
  if (!admin?.storage) return out;
  for (const [bucket, folder] of FILE_PLACES(id)) {
    if (buckets && !buckets.includes(bucket)) continue;
    try {
      const files = await filesUnder(admin.storage, bucket, folder);
      for (let i = 0; i < files.length; i += 100) {
        const { error } = await admin.storage.from(bucket).remove(files.slice(i, i + 100));
        if (error) throw new Error(`${bucket}: ${String(error.message ?? error).slice(0, 120)}`);
      }
      out.files += files.length;
    } catch (e) {
      // A bucket that does not exist holds nothing of the person.
      if (!/not found|does not exist/i.test(String((e as Error).message)))
        out.problems.push(String((e as Error).message));
    }
  }
  return out;
}

export type PurgeResult = {
  ok: boolean;
  rows: Record<string, number>;
  files: number;
  problems: string[];
};

/**
 * The person's loose rows and files removed, then the login. `admin` is the
 * server's own client; `deleteLogin` deletes the login (auth.admin.deleteUser).
 */
export async function purgePerson(
  admin: any,
  id: string,
  deleteLogin: (id: string) => Promise<{ error?: { message?: string } | null }>,
): Promise<PurgeResult> {
  const out: PurgeResult = { ok: false, rows: {}, files: 0, problems: [] };
  for (const t of LOOSE_TABLES) {
    const { error, count } = await admin.from(t).delete({ count: "exact" }).eq("user_id", id);
    if (error && !missingTable(error))
      out.problems.push(`${t}: ${String(error.message ?? error).slice(0, 120)}`);
    else out.rows[t] = count ?? 0;
  }
  const f = await removePersonFiles(admin, id);
  out.files += f.files;
  out.problems.push(...f.problems);
  // Rows and files that could not be removed: the login stays, so the owner can try again.
  if (out.problems.length) return out;
  const gone = await deleteLogin(id);
  if (gone?.error) {
    out.problems.push(String(gone.error.message ?? "the login could not be deleted").slice(0, 200));
    return out;
  }
  out.ok = true;
  return out;
}
