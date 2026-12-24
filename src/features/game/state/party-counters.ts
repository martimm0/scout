"use client";

/**
 * Tell the app a garden party thing happened. Fire and forget: a count is never
 * worth a player's wait or a failed action. Totals, not events (see the route),
 * and only once-a-session things: a per-line chat counter scaled with typing on
 * the one feature designed to cost nothing.
 */
export function countParty(
  name: "joins" | "coop_pollinations" | "games_played",
) {
  void fetch("/api/party/counter", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ name }),
    keepalive: true,
  }).catch(() => {
    // Nothing to do and nothing worth saying. See above.
  });
}
