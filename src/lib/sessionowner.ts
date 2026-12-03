/**
 * Which verified person a request's database session belongs to, as the
 * server function's auth middleware said (claims.sub). Lets two reads made
 * for the same person at the same moment share one load (review.server.ts
 * loadReview). Holds nothing but the pairing, and only while the session
 * object lives; never taken from the caller.
 */
const OWNERS = new WeakMap<object, string>();

export function bindUser<T>(session: T, userId: unknown): T {
  if (session && typeof session === "object" && typeof userId === "string" && userId)
    OWNERS.set(session as unknown as object, userId);
  return session;
}

export function ownerOf(session: unknown): string | null {
  return session && typeof session === "object" ? (OWNERS.get(session) ?? null) : null;
}
