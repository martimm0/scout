import { readFileSync } from "node:fs";

import type { BrowserContext, Page } from "@playwright/test";
import { encode } from "next-auth/jwt";

import {
  DISCOVERY_RADIUS,
  isFindable,
  isOut,
  scatterSpecies,
} from "../src/features/game/world/species-scatter";
import { KEY_MAPS, type KeyAction } from "../src/features/game/state/key-map";
import { setActivePark, startPosition } from "../src/features/game/world/terrain";

/**
 * The first key for each action in the Standard layout, every new player's, so
 * a spec lands and climbs with whatever the game says those keys are.
 */
export const KEYS = Object.fromEntries(
  Object.entries(KEY_MAPS.standard).map(([action, codes]) => [action, codes[0]]),
) as Record<KeyAction, string>;

/**
 * Shared driving for the game tests.
 *
 * State is read by walking the debug overlay's dt/dd pairs, not by regex over
 * innerText: a regex over the whole page is exactly how an earlier version of
 * these scripts reported "no readout" for a bug that lived entirely in the test.
 */

export async function hold(page: Page, key: string, ms: number) {
  await page.keyboard.down(key);
  await page.waitForTimeout(ms);
  await page.keyboard.up(key);
  await page.waitForTimeout(120);
}

export type Readout = Record<string, string>;

export function readout(page: Page): Promise<Readout> {
  return page.evaluate(() => {
    const out: Record<string, string> = {};

    for (const row of document.querySelectorAll("aside dl > div")) {
      const key = row.querySelector("dt")?.textContent?.trim();
      const value = row.querySelector("dd")?.textContent?.trim();

      if (key && value) {
        out[key] = value;
      }
    }

    return out;
  });
}

export function position(state: Readout) {
  const match = /x\s*(-?[\d.]+),\s*z\s*(-?[\d.]+)/.exec(state.Position ?? "");

  if (!match) {
    throw new Error(`no position in readout: ${JSON.stringify(state)}`);
  }

  return { x: Number(match[1]), z: Number(match[2]) };
}

/** Heading in radians, normalised to (-π, π]. */
export function heading(state: Readout) {
  const degrees = Number.parseFloat(state.Heading ?? "0");
  let radians = (degrees * Math.PI) / 180;

  while (radians > Math.PI) radians -= Math.PI * 2;
  while (radians <= -Math.PI) radians += Math.PI * 2;

  return radians;
}

/** Load /play with a clean slate and get past the first-flight tutorial. */
/**
 * The hour the suite flies at.
 *
 * Midday, pinned with `?hour=`. The park runs on Pittsburgh time and half of it
 * is shut after dark, so a suite that used the real clock would pass in the
 * afternoon and fail at midnight. Noon is inside every plant's window, including
 * the spring ephemerals that close by two.
 */
export const TEST_HOUR = 12;

/**
 * The month the suite flies in.
 *
 * July, pinned with `?month=`. The park runs on Pittsburgh's calendar now, and
 * half the flora is out of season at any month: a suite on the real calendar
 * would find a park full of flowers in July and a bare wood in January. Midsummer
 * is when the most plants are in bloom at once, including the demanding ones the
 * suite needs to reach (milkweed and cardinal flower).
 */
export const TEST_MONTH = 7;

/**
 * The secret the running dev server is using.
 *
 * `.env.local` is loaded by Next, not by Playwright, so the test process has to
 * read it itself. The fallback matches the placeholder Auth.js uses in local
 * mode, where there is no gate to get past anyway.
 */
function authSecret() {
  try {
    const file = readFileSync(".env.local", "utf8");
    const match = /^AUTH_SECRET=(.*)$/m.exec(file);

    if (match) {
      return match[1].trim().replace(/^["']|["']$/g, "");
    }
  } catch {
    // No .env.local. Local mode, then.
  }

  return "scout-local-mode-no-signin-possible";
}

/**
 * Give a test player an account and a name of their own.
 *
 * The suite mints session cookies directly, which is the right way to reach the
 * signed-in paths, but it means no `accounts` row exists: in production that is
 * created by the Auth.js sign-in callback. And since the party ticket now
 * carries the USERNAME rather than the Google name, a player without one shows
 * up in chat and on boards as "A bee", so any test that reads a name off the
 * screen has to give them one first.
 *
 * Calls the same function the sign-in callback calls, so it cannot drift from
 * what really happens. A no-op without a database, like everything else here.
 */
export async function nameThePlayer(
  userId: string,
  email: string,
  username: string,
) {
  if (!(await registerAccount(userId, email, username))) {
    return;
  }

  const { setUsername } = await import("../src/lib/accounts");

  await setUsername(userId, username);
}

/** The suite's database, from `.env.local`, if there is one. */
function postgresUrl() {
  return /^POSTGRES_URL=(.*)$/m
    .exec(readFileSync(".env.local", "utf8"))?.[1]
    ?.trim()
    .replace(/^["']|["']$/g, "");
}

/**
 * Just the account, with no name attached.
 *
 * Split out from `nameThePlayer` because several tests need an account to exist
 * and then want to claim the name THROUGH THE API, which is the path a real
 * player takes and therefore the path worth testing.
 *
 * Not optional, and that is the point. Claiming a username is UPDATE-only now,
 * so with no row it answers 403 and the test that meant to exercise the happy
 * path exercises the refusal instead. Two tests here were passing purely on a
 * leftover row an older, buggier version of `setUsername` had created by
 * upserting; a fresh database would have failed both, and the suite would have
 * looked broken by the deploy rather than by this.
 *
 * Returns whether there is a database at all, so callers can skip honestly.
 */
export async function registerAccount(
  userId: string,
  email: string,
  name = email,
): Promise<boolean> {
  const url = postgresUrl();

  if (!url) {
    return false;
  }

  process.env.POSTGRES_URL = url;

  const { registerSignIn } = await import("../src/lib/accounts");

  await registerSignIn({ userId, email, name });

  return true;
}

/**
 * Sign the test in.
 *
 * The saved game is behind a sign-in now, so a suite that does not authenticate
 * tests the sign-in wall and nothing else. Rather than punching a hole in the
 * app for tests to crawl through (a dev-only bypass is a dev-only bypass right
 * up until it ships), the test mints the same JWT session cookie Auth.js would
 * have issued after a real Google round-trip. The app cannot tell the difference,
 * which is the point: this exercises the actual signed-in path.
 */
export async function signIn(
  context: BrowserContext,
  subject = "e2e-player",
  email = "e2e@example.com",
  /**
   * The display name.
   *
   * Everybody was "E2E Player", which is fine until two of them are in the same
   * room: the party tests could not tell which player a board was talking about,
   * because both seats had the same name on them.
   */
  name = "E2E Player",
) {
  const token = await encode({
    token: { sub: subject, name, email },
    secret: authSecret(),
    salt: "authjs.session-token",
    maxAge: 60 * 60,
  });

  await context.addCookies([
    {
      name: "authjs.session-token",
      value: token,
      domain: "localhost",
      path: "/",
      httpOnly: true,
      sameSite: "Lax",
    },
  ]);
}

/**
 * Wipe a player's save, on the SERVER as well as in the browser.
 *
 * Clearing localStorage is not enough and never was. The account is signed in, so
 * cloud sync pulls the server's copy back down and unions it with whatever is
 * local: a suite that has been flying all afternoon leaves areas and plants
 * behind in Postgres, and the next run starts in a park it has already explored.
 * That is how "you begin in one area" started seeing two.
 *
 * It used to do this by posting an empty save over the row. The route merges
 * now, so an empty save changes nothing, and this would have quietly stopped
 * resetting anything. It deletes the row instead.
 *
 * Deliberately NOT the admin's reset, which also stamps the account so a
 * device holding the old save forgets it. Every test starts in a fresh browser
 * with nothing to forget, and a dozen of them fly as `e2e-player` at once: a
 * stamp from one would send every other one's next save back to pull, and
 * that pull would wipe the progress the test was in the middle of making.
 *
 * Takes the player's id because the row is keyed by account, not by cookie.
 */
export async function resetProgress(userId = "e2e-player") {
  const url = postgresUrl();

  if (!url) {
    // No database, so nothing on the server to wipe.
    return;
  }

  process.env.POSTGRES_URL = url;

  const { sql } = await import("@vercel/postgres");

  try {
    await sql`DELETE FROM player_progress WHERE user_id = ${userId}`;
  } catch {
    // No table yet, so no row: already reset.
  }
}

/**
 * Get the first-flight tutorial out of the way.
 *
 * `if (await count()) await click()` is a race, and a lost race is expensive:
 * this config sets no actionTimeout, so Playwright's default is NO timeout and
 * the click sits there until the whole test dies at 120s. It has already done
 * that once, on WebKit, blaming a test about the letter R.
 *
 * Bounded, and forgiving: if the tutorial is not up, there is nothing to skip.
 */
export async function dismissTutorial(page: Page) {
  await page
    .getByRole("button", { name: "Skip", exact: true })
    .first()
    .click({ timeout: 8_000 })
    .catch(() => {
      // Already dismissed, or never shown. Either is fine.
    });

  await pinPanels(page);
}

/**
 * Pin every HUD panel on screen open.
 *
 * The panels fold themselves away a few seconds after they open, and most of the
 * suite reads them (the sound toggle, the shutter, the stats) well after that.
 * Pinning through the real button puts the screen back the way those tests were
 * written against; `hud-fold.spec.ts` is the one that watches the folding.
 */
export async function pinPanels(page: Page) {
  const pins = page.getByRole("button", { name: /^Keep .+ open$/ });

  for (let i = (await pins.count()) - 1; i >= 0; i -= 1) {
    const pin = pins.nth(i);

    if (await pin.isVisible()) {
      await pin.click({ timeout: 2_000 }).catch(() => {
        // Gone between the count and the click: nothing to pin.
      });
    }
  }
}

/**
 * Open the settings behind the gear in the Controls panel: sound, Detail,
 * Ultra, "Show me again" and the save badge. Does nothing if they are open.
 */
export async function openSettings(page: Page) {
  const gear = page.getByRole("button", { name: "Settings", exact: true });

  if (await gear.isVisible().catch(() => false)) {
    await gear.click();
  }

  await page.locator("#scene-settings").waitFor({ timeout: 5_000 });
}

/**
 * Bring the site header back over the park, the way a player does: the pointer
 * to the top edge. It slides out of sight while the park is on the page.
 */
export async function revealHeader(page: Page) {
  await page.mouse.move(200, 2);
  await page.waitForTimeout(300);
}

/**
 * Into the park on a clean save, cleared once rather than on every load.
 *
 * `enterGame` clears storage in an init script, which runs again on a reload and
 * so cannot test anything that is meant to survive one. Its own account, so a
 * test elsewhere syncing `tutorialSeen` into the shared player cannot end the
 * walkthrough out from under this one.
 */
export async function openPlay(page: Page, subject: string) {
  await registerAccount(subject, `${subject}@example.com`);
  await signIn(page.context(), subject, `${subject}@example.com`);
  await resetProgress(subject);
  await page.goto("/about");
  await page.evaluate(() => window.localStorage.clear());
  await page.goto(`/play?debug=1&hour=${TEST_HOUR}&month=${TEST_MONTH}`);
  await page.waitForTimeout(2500);
}

export async function enterGame(
  page: Page,
  hour: number = TEST_HOUR,
  month: number = TEST_MONTH,
  /**
   * A pinned sky, for the tests that need one from the first frame.
   *
   * Mostly unused: the suite flies in whatever weather, because the weather does
   * not decide what is findable. The exception is the fungus flush, which does,
   * and which cannot be reached any other way: `flush` and `dry` are the same
   * clear afternoon and differ only in rain that fell days ago.
   */
  weather?: string,
  /**
   * Pins who is on the flowers, for the tests about somebody getting there
   * first. Which flowers are busy is a function of the wall clock, so without
   * this a test would have to wait for the meadow to come round to the flower
   * it is standing on.
   */
  busy?: "on" | "off",
  /**
   * Pins the park, for the tests about the park you are FLYING differing from
   * the one your save prefers.
   *
   * Those two tests each hand-rolled this navigation, which is how they came to
   * be the only ones in the suite not going through here. Same three lines,
   * separately maintained, and separately able to drift.
   */
  park?: string,
) {
  await signIn(page.context());
  await resetProgress();
  await page.addInitScript(() => window.localStorage.clear());
  await page.goto(
    `/play?debug=1&hour=${hour}&month=${month}` +
      (weather ? `&weather=${weather}` : "") +
      (busy ? `&busy=${busy}` : "") +
      (park ? `&park=${park}` : ""),
  );
  await page.waitForTimeout(2500);

  await dismissTutorial(page);

  await page.waitForTimeout(1200);
}

/**
 * The plant nearest the spawn point.
 *
 * The scatter is deterministic, so the test can simply *ask* where a plant is
 * rather than flying a random spiral and hoping. An earlier version did the
 * hoping, and failed about a third of the time for reasons that had nothing to
 * do with the game.
 */
export function nearestPlantToSpawn() {
  const [sx, , sz] = startPosition();

  // A PLANT specifically, and one that is actually open at the hour the suite
  // flies at. Reaching a shut flower would find a card that says "come back at
  // dawn" and no way in. Not a demanding one either, which has no Pollinate
  // button until its quiz is passed (`demandingPlantToSpawn` is the one for
  // those), and not one standing beside either kind: the bee lands on whatever
  // is nearest it, which is not always what it was sent to. Schenley's nearest
  // is a milkweed, and a test there that pollinated passed only when the bee
  // happened to stop nearer something else.
  const workable = (instance: ReturnType<typeof scatterSpecies>[number]) =>
    instance.species.kind === "plant" &&
    !instance.species.plant.demanding &&
    isOut(instance, TEST_HOUR, TEST_MONTH);
  const all = scatterSpecies();

  return all
    .filter(
      (instance) =>
        workable(instance) &&
        all.every(
          (other) =>
            workable(other) ||
            Math.hypot(
              other.position[0] - instance.position[0],
              other.position[1] - instance.position[1],
              other.position[2] - instance.position[2],
            ) > 20,
        ),
    )
    .map((instance) => ({
      instance,
      distance: Math.hypot(
        instance.position[0] - sx,
        instance.position[2] - sz,
      ),
    }))
    .sort((a, b) => a.distance - b.distance)[0].instance;
}

/**
 * Fly to a point. Closed loop: look at where we are, turn toward the target,
 * fly a bit, repeat. The turn rate is 2 rad/s, so a turn of Δ radians is Δ/2
 * seconds of holding an arrow.
 */
export async function flyTo(page: Page, target: { x: number; z: number }) {
  /**
   * Climb OVER the park, then navigate. Do not walk through it.
   *
   * This used to drop to bloom height first and then fly across at ground level,
   * which was fine while every target was sixty units away across a lawn. The
   * park is solid now, so it flew into the first tree it met and ground against
   * it for the rest of the test: a target 250 units away came out 250 units away,
   * and the helper reported "the flower is not there" for a flower that was
   * simply behind a pavilion.
   *
   * A player would fly over the wood. So does this. Trees top out near 135 and
   * the ceiling is 260.
   */
  await hold(page, KEYS.climb, 7000);

  for (let step = 0; step < 40; step += 1) {
    const state = await readout(page);
    const here = position(state);

    const dx = target.x - here.x;
    const dz = target.z - here.z;
    const distance = Math.hypot(dx, dz);

    if (distance < 12) {
      return true;
    }

    // Forward is (sin y, 0, -cos y), so the bearing to a point is atan2(dx, -dz).
    const bearing = Math.atan2(dx, -dz);
    let turn = bearing - heading(state);

    while (turn > Math.PI) turn -= Math.PI * 2;
    while (turn <= -Math.PI) turn += Math.PI * 2;

    if (Math.abs(turn) > 0.08) {
      const ms = Math.min(1400, (Math.abs(turn) / 2) * 1000);
      await hold(page, turn > 0 ? "ArrowRight" : "ArrowLeft", ms);
    }

    // Stay above the canopy on the way. Losing height mid-crossing is how you
    // end up inside an oak.
    if (Number.parseFloat(state.Altitude ?? "0") < 150) {
      await hold(page, KEYS.climb, 900);
    }

    // Fly at most part of the way, so we don't overshoot and orbit forever.
    const travel = Math.min(distance * 0.7, 90);
    await hold(page, "ArrowUp", Math.max(200, (travel / 26) * 1000));
  }

  return false;
}

/** Fly to the plant nearest spawn and confirm it is in interaction range. */
/**
 * The nearest DEMANDING plant: one of the handful that will not let you pollinate
 * them until you have passed their quiz.
 */
export function demandingPlantToSpawn() {
  const [sx, , sz] = startPosition();

  return scatterSpecies()
    .filter(
      (instance) =>
        instance.species.kind === "plant" &&
        Boolean(instance.species.plant.demanding) &&
        isOut(instance, TEST_HOUR, TEST_MONTH),
    )
    .map((instance) => ({
      instance,
      distance: Math.hypot(
        instance.position[0] - sx,
        instance.position[2] - sz,
      ),
    }))
    .sort((a, b) => a.distance - b.distance)[0].instance;
}

/**
 * The nearest plant that is findable but NOT in flower, and a month it is shut in.
 *
 * The month comes out of the plant's own sourced bloom string rather than being
 * guessed, so this keeps working if a bloom window is corrected. The hour is the
 * suite's usual noon, so the daily window is open and the calendar is the only
 * thing saying no.
 */
export function outOfBloomPlantToSpawn() {
  // Say which park, rather than inheriting whichever one the last test left in
  // the module singleton. `enterGame` starts in Frick, so the scatter this reads
  // has to be Frick's or the flight aims at coordinates from another park.
  setActivePark("frick");

  const [sx, , sz] = startPosition();

  const candidates = scatterSpecies()
    .filter((instance) => instance.species.kind === "plant")
    .map((instance) => {
      // A month this plant is shut in but its daily window is open.
      const month = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].find(
        (candidate) =>
          isFindable(instance, TEST_HOUR, candidate) &&
          !isOut(instance, TEST_HOUR, candidate),
      );

      return {
        instance,
        month,
        distance: Math.hypot(
          instance.position[0] - sx,
          instance.position[2] - sz,
        ),
      };
    })
    .filter(
      (candidate): candidate is typeof candidate & { month: number } =>
        candidate.month !== undefined,
    )
    .sort((a, b) => a.distance - b.distance);

  if (candidates.length === 0) {
    throw new Error("no plant near spawn is ever out of its bloom");
  }

  return candidates[0];
}

/**
 * The most ISOLATED mushroom that is only there after rain.
 *
 * Isolated, not nearest, and the difference is the whole reason this function
 * exists. The discovery loop tags whatever is closest, and `flyToPlant` stops as
 * soon as any tag appears, so flying at the nearest flush mushroom reliably
 * arrives at a coneflower that happened to be on the way and reports success. The
 * first version of the flush test did exactly that and failed on a plant.
 *
 * So: pick the one with the widest clear ring around it, and require that ring to
 * be comfortably wider than the discovery radius. Then anything the bee tags when
 * it gets there is the thing we aimed at.
 *
 * Also capped at half a flush, so the test means the same on the touch projects,
 * where the scene halves the flush for the render budget.
 */
export function flushOnlyFungusToSpawn() {
  setActivePark("frick");

  const all = scatterSpecies();
  const findable = all.filter((instance) =>
    isFindable(instance, TEST_HOUR, TEST_MONTH),
  );

  const candidates = all
    .filter(
      (instance) =>
        instance.species.kind === "fungus" &&
        instance.flushAt > 0 &&
        instance.flushAt <= 0.5 &&
        isFindable(instance, TEST_HOUR, TEST_MONTH),
    )
    .map((instance) => ({
      instance,
      // How far the nearest other findable thing is, in the ground plane.
      clear: Math.min(
        ...findable
          .filter((other) => other.key !== instance.key)
          .map((other) =>
            Math.hypot(
              other.position[0] - instance.position[0],
              other.position[2] - instance.position[2],
            ),
          ),
      ),
    }))
    .filter(({ clear }) => clear > DISCOVERY_RADIUS * 2)
    .sort((a, b) => b.clear - a.clear);

  if (candidates.length === 0) {
    throw new Error(
      "no flush-only fungus stands clear enough of everything else to aim at",
    );
  }

  return candidates[0].instance;
}

/** Fly to a specific plant and get close enough that its tag appears. */
export async function flyToPlant(
  page: Page,
  plant: { position: [number, number, number] },
) {
  await flyTo(page, { x: plant.position[0], z: plant.position[2] });

  /**
   * Now go DOWN to it.
   *
   * `flyTo` navigates in X and Z only, which was fine while every target was a
   * meadow flower on level ground. A cardinal flower stands in the creek at the
   * bottom of the ravine, eighty units below the rim: the bee arrives directly
   * overhead, well outside the discovery radius, and the old loop then pressed
   * KeyE and climbed AWAY from it. It reported "the flower is not there" for a
   * flower it was hovering above.
   */
  const tag = page.getByRole("button", { name: /^Land/ });

  // Enough budget to come all the way down from cruising height. `flyTo` now
  // crosses the park above the canopy, so the descent is 150 units rather than
  // the 40 it used to be, and altitude is 17 units a second. The last stretch
  // is taken in short steps (below), which spends more of it.
  for (let i = 0; i < 32 && !(await tag.count()); i += 1) {
    const state = await readout(page);
    const altitude = Number.parseFloat(state.Altitude ?? "0");
    const target = plant.position[1];

    /**
     * And close the last few units sideways on the way down.
     *
     * `flyTo` calls anything within 12 arrived, and the reach is 9, measured in
     * three dimensions. A bee that stopped 9.1 units off could only go up and
     * down from there, and never got close enough at any altitude. Chromium
     * usually stops nearer than that; WebKit under a full run often did not.
     */
    const here = position(state);
    const dx = plant.position[0] - here.x;
    const dz = plant.position[2] - here.z;
    const off = Math.hypot(dx, dz);

    if (off > 4) {
      let turn = Math.atan2(dx, -dz) - heading(state);

      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn <= -Math.PI) turn += Math.PI * 2;

      if (Math.abs(turn) > 0.08) {
        await hold(page, turn > 0 ? "ArrowRight" : "ArrowLeft", (Math.abs(turn) / 2) * 1000);
      }

      await hold(page, "ArrowUp", Math.max(120, ((off * 0.6) / 26) * 1000));
    }

    /**
     * Small steps for the last stretch, and a pause to stop coasting before
     * looking. Seven hundred milliseconds is twelve units, about the height of
     * the whole reach, and the bee drifts on after the key is let go: it could
     * show the tag at the check and sink out of reach before the caller pressed
     * Space, under a shrub whose flowers are well above its base.
     */
    const close = Math.abs(altitude - target) < 25;

    await hold(page, altitude > target + 2 ? KEYS.dive : KEYS.climb, close ? 300 : 700);
    await page.waitForTimeout(close ? 500 : 200);
  }

  return (await tag.count()) > 0;
}

export async function findPlant(page: Page) {
  return flyToPlant(page, nearestPlantToSpawn());
}

/**
 * Play whatever minigame came up, badly but earnestly.
 *
 * Game-agnostic on purpose. It reads `data-minigame` for the kind and drives the
 * inputs that kind actually uses, rather than mashing every key in the hope that
 * one of them lands. The old version found the ring with `[class*="ring"]`, which
 * is a CSS-module hash match: it also caught `.ringCore`, and would have caught
 * any future class with "ring" in the middle of it.
 *
 * Every lookup here is explicitly bounded. This config sets no `actionTimeout`,
 * so Playwright's default is NO timeout: a `getAttribute` on an element that has
 * gone away (because the game resolved while we were playing it) waits forever,
 * and the test dies at its own 240s limit with nothing useful to say.
 */
export async function playMinigame(page: Page, seconds = 14) {
  const kind = await page
    .locator("[data-minigame]")
    .getAttribute("data-minigame", { timeout: 5_000 })
    .catch(() => null);

  const until = Date.now() + seconds * 1000;

  while (Date.now() < until) {
    // The game may resolve mid-loop, which takes the stage with it.
    if ((await page.locator("[data-minigame]").count()) === 0) {
      break;
    }

    if (kind === "memory") {
      // Click a couple of tiles. Some of it matches, most of it does not: this
      // is the flailing player, not the optimal one.
      const tiles = page.locator('[data-minigame="memory"] button');
      const count = await tiles.count().catch(() => 0);

      if (count > 1) {
        await tiles
          .nth(Math.floor((Date.now() / 200) % count))
          .click({ timeout: 500 })
          .catch(() => {});
      }
    }

    if (kind === "seeds") {
      // Jink left and right. Dodges some, eats some.
      await page.keyboard.press(
        Math.floor(Date.now() / 300) % 2 ? "ArrowLeft" : "ArrowRight",
      );
    }

    if (kind === "anagram") {
      // Nothing typeable off the cuff, so this one just runs the clock out. The
      // point of the test is that it RESOLVES whatever you do, not that it is won.
      await page.waitForTimeout(200);
    }

    await page.waitForTimeout(120);
  }

  return kind;
}

/** Wait for every fine model to have been compiled and swapped in. */
export async function whole(page: Page) {
  await page.waitForFunction(() => document.documentElement.dataset.scoutBuilding === "0", undefined, {
    timeout: 60_000,
  });
  await page.waitForTimeout(800);
}

/** Where the garden party room server is: the app's port, plus one. */
export const PARTY_HOST = `127.0.0.1:${Number(process.env.PLAYWRIGHT_PORT ?? 3000) + 1}`;

/**
 * A party ticket for an arbitrary account, minted the way the game mints one.
 *
 * The route only ever issues a pass for whoever is signed in, which is the
 * point of it, so a test that needs eleven different players has to sign the
 * passes itself. Same secret, same salt: if either drifts from the app's, the
 * room refuses these and the tests fail loudly rather than testing a hole.
 */
export async function partyTicket(who: string, name = who) {
  let secret = "scout-local-mode-no-signin-possible";

  try {
    const match = /^AUTH_SECRET=(.*)$/m.exec(readFileSync(".env.local", "utf8"));

    if (match) {
      secret = match[1].trim().replace(/^["']|["']$/g, "");
    }
  } catch {
    // Local mode, where the placeholder above is what the app uses too.
  }

  return encode({
    token: { sub: who, name },
    secret,
    salt: "scout-party-ticket",
    maxAge: 300,
  });
}
