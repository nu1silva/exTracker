/**
 * The Postgres error code and constraint name of a failed statement. Drizzle wraps the Postgres
 * error in `cause`. Read them from there, never with instanceof: the class differs between
 * node-postgres and PGlite. Relying on a constraint and not on a lookup first stays correct when
 * two requests arrive together.
 */
export function constraintOf(error: unknown): { code: string | undefined; constraint: string | undefined } {
  const cause = (error as { cause?: { code?: string; constraint?: string } } | null | undefined)?.cause;
  return { code: cause?.code, constraint: cause?.constraint };
}
