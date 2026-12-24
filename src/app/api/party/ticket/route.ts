import { encode } from "next-auth/jwt";

import { STARTER_POLLINATORS } from "@/features/game/data/starter-pollinators";
import { getUsername, isSuspended } from "@/lib/accounts";
import { auth } from "@/lib/auth";
import { env } from "@/lib/env";

/**
 * `GET /api/party/ticket`, a five-minute pass into a garden party. The party
 * server is on another host and cannot see the httpOnly session cookie, so this
 * server, which can, signs a ticket with the same secret. No account, no ticket:
 * this is the whole of "you need an account to join". Reconnections fetch a
 * fresh one.
 */
/**
 * What the room will draw you as. The room reads it off the ticket and nowhere
 * else, and this route never put it there, so every guest arrived as a bee and
 * everybody else in the park saw a bee whatever they had picked. Only a type
 * the game has; anything else is a bee, which is what it always was.
 */
function pollinatorFrom(request: Request) {
  const asked = new URL(request.url).searchParams.get("pollinator");

  return STARTER_POLLINATORS.some((starter) => starter.type === asked)
    ? (asked as string)
    : "bee";
}

export async function GET(request: Request) {
  const session = await auth();

  if (!session?.user?.id) {
    return Response.json(
      { error: "a garden party needs an account" },
      { status: 401 },
    );
  }

  /**
   * The CHOSEN name, never the Google one.
   *
   * This is the whole reason usernames exist. The ticket is what the room puts
   * on your chat lines and over your bee, so signing in with a Google account
   * used to put a person's legal name in a chat window next to strangers. A
   * player who has not chosen yet is "A bee" until they do, which is a fair
   * thing to be called and gives away nothing.
   */
  // Pages redirect a suspended account; the routes behind them have to say no
  // too, or a page already open keeps working.
  if (await isSuspended(session.user.id)) {
    return Response.json({ error: "suspended" }, { status: 403 });
  }

  const username = await getUsername(session.user.id);

  const ticket = await encode({
    token: {
      sub: session.user.id,
      name: username ?? "A bee",
      pollinator: pollinatorFrom(request),
    },
    secret: env.authSecret || "scout-local-mode-no-signin-possible",
    salt: "scout-party-ticket",
    maxAge: 5 * 60,
  });

  return Response.json({ ticket });
}
