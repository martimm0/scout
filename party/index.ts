import { routePartykitRequest } from "partyserver";

import { Garden, guardRoom, guardTicket, type Env } from "./garden";

/**
 * The Worker in front of the rooms. `guardRoom` runs in the Worker before the
 * Durable Object is addressed, so a request for a room nobody should have does
 * not create one; `guardTicket` decides whether this person may open a socket.
 * It is a factory because the lobby has no `env`, so this is the one place
 * `AUTH_SECRET` is read.
 */
export { Garden };

/**
 * Ensure a response says who may read it.
 *
 * A WebSocket upgrade (101) must be returned untouched: its headers are part of
 * the handshake and it has no body for a browser to be protected from.
 */
function withCors(response: Response): Response {
  if (response.status === 101 || response.headers.has("Access-Control-Allow-Origin")) {
    return response;
  }

  const headers = new Headers(response.headers);

  headers.set("Access-Control-Allow-Origin", "*");

  return new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
}

const worker = {
  async fetch(request: Request, env: Env): Promise<Response> {
    const routed = await routePartykitRequest(request, env, {
      /**
       * CORS on the ROUTER too: it answers unmatched paths itself, and without this a
       * 400 surfaced as an inscrutable CORS error. Open is safe: behind these routes
       * is a public head count or a socket that wants a signed ticket.
       */
      cors: true,
      onBeforeRequest: guardRoom,
      onBeforeConnect: guardTicket(env),
    });

    if (routed) {
      // `cors: true` above only decorates routes the router MATCHED. Anything
      // it refuses comes back bare, so a client asking for a path this worker
      // does not serve gets a CORS failure in the console instead of the 400
      // that would tell them what is actually wrong. Make every answer legible.
      return withCors(routed);
    }

    // Anything that is not a room. There is no site here, only parties.
    return new Response("no party at this address", {
      status: 404,
      headers: { "Access-Control-Allow-Origin": "*" },
    });
  },
};

export default worker;
