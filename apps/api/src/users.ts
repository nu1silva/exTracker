import { eq } from 'drizzle-orm';
import type { MeResponse, UpdateMeInput } from '@extracker/shared';
import type { DrizzleDb } from './db/client.ts';
import { users } from './db/schema.ts';

// The only queries our own code makes on `users`. Better Auth makes the rest (sign-up, sessions,
// deleting a user). Each one names the user in the same statement, as the queries on `accounts` do.

// Exactly the fields of the response. The other columns, such as `image`, never reach a client.
const columns = {
  id: users.id,
  name: users.name,
  email: users.email,
  baseCurrency: users.baseCurrency,
  locale: users.locale,
};

/**
 * Changes the fields it is given and leaves the rest, and returns the user as it is now. Undefined
 * when there is no such user, which means it was deleted while the request ran.
 */
export async function updateUserSettings(
  db: DrizzleDb,
  userId: string,
  input: UpdateMeInput,
): Promise<MeResponse | undefined> {
  const changes = { name: input.name, baseCurrency: input.baseCurrency, locale: input.locale };
  const [row] = Object.values(changes).every((value) => value === undefined)
    ? // Drizzle skips undefined values, but refuses an update with nothing to set.
      await db.select(columns).from(users).where(eq(users.id, userId))
    : await db.update(users).set(changes).where(eq(users.id, userId)).returning(columns);
  return row;
}
