import { NextResponse } from "next/server";

import { bumpPartyCounter, type PartyCounter } from "@/lib/accounts";
import { auth } from "@/lib/auth";

/**
 * Counting garden party usage as running TOTALS, never events: a row per join
 * would record who was with whom and when, which the room refuses to keep. No
 * user id, party id or timestamp is stored. Signed in only, so strangers cannot
 * inflate it; the account checks the door and is then discarded.
 */

/**
 * A closed set, and deliberately only things that happen once a session.
 *
 * A chat counter lived here and fired a request per line typed, which put a
 * per-message cost back on the one feature built to have none.
 */
const ALLOWED = new Set<PartyCounter>([
  "joins",
  "coop_pollinations",
  "games_played",
]);

export async function POST(request: Request) {
  const session = await auth();

  if (!session?.user?.id) {
    return NextResponse.json({ error: "not-signed-in" }, { status: 401 });
  }

  let name: string | undefined;

  try {
    ({ name } = (await request.json()) as { name?: string });
  } catch {
    return NextResponse.json({ error: "bad-request" }, { status: 400 });
  }

  if (!name || !ALLOWED.has(name as PartyCounter)) {
    return NextResponse.json({ error: "unknown-counter" }, { status: 400 });
  }

  await bumpPartyCounter(name as PartyCounter);

  // No body worth reading. This is fire-and-forget from the client's side and
  // must never be something a player waits on.
  return new NextResponse(null, { status: 204 });
}
