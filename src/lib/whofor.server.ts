/**
 * What a runner's request is told when it names nobody with a workspace
 * (apx/sec, inventory G5). personFor answers null both for a name that is
 * nobody's and when the database could not be read; the second used to be
 * answered 403 "not a person with a workspace", which reads as a refusal and
 * sent diagnosis the wrong way while the database was down. Now the database
 * is asked once more: if it cannot answer, 503 "the database did not answer"
 * (a runner stops there just the same); otherwise the 403 as before.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Any = any;

export async function nobodyHere(admin: Any): Promise<Response> {
  let down = false;
  try {
    const { error } = await admin.from("app_owner").select("user_id").limit(1);
    down = Boolean(error);
  } catch {
    down = true;
  }
  return down
    ? Response.json(
        { ok: false, error: "the database did not answer; nobody could be looked up" },
        { status: 503, headers: { "Retry-After": "300" } },
      )
    : Response.json({ ok: false, error: "not a person with a workspace" }, { status: 403 });
}
