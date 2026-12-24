import { expect, test, type Locator, type Page } from "@playwright/test";

import { KEYS, enterGame, flyTo, heading, hold, position, readout } from "./helpers";
import { BADGES } from "../src/features/game/data/badges";
import { PLANTS_BY_ID, SOLO_PLANTS } from "../src/features/game/data/plants";
import { SIGNS, TRACK_ANIMALS } from "../src/features/game/data/signs";
import { saveChanged } from "../src/features/game/state/cloud-sync";
import { useGameStore } from "../src/features/game/state/game-store";
import { completeSave, mergeInto } from "../src/features/game/state/merge";
import { allAreas } from "../src/features/game/world/park";
import {
  scatterSigns,
  signDay,
  signIsOut,
  signsToday,
  trailEnd,
  visiblePrints,
  type SignInstance,
} from "../src/features/game/world/sign-scatter";
import { landingHeight, scatterSpecies } from "../src/features/game/world/species-scatter";
import { isInSeason, seasonWindow } from "../src/features/game/world/season";
import {
  PARK_LIST,
  areaAt,
  setActivePark,
  world,
} from "../src/features/game/world/terrain";
import {
  FAIR_WEATHER,
  freshSnow,
  weatherPreset,
  type Weather,
} from "../src/features/game/world/weather";
import { askingWinterName } from "../src/features/game/world/winter";
import { daylightForHour } from "../src/features/game/world/daylight";
import { fieldNotesFor } from "../src/features/game/world/field-notes";

/** A fresh player's state, for the pure checks. */
const initialGameState = () => useGameStore.getState();

/**
 * Winter signs: a gall, a queen, a pellet and a trail, found and done in a
 * park with nothing left to pollinate. See `data/signs.ts`.
 */

const WINTER = 1;
const NIGHT = 20;
const SNOWY = weatherPreset("snowy")!;
const SNOWING = weatherPreset("snow")!;

test.describe("the signs, as data", () => {
  test("every line has an article behind it, and every home is a real place", () => {
    for (const sign of SIGNS) {
      expect(sign.sources.length, `${sign.id} cites nothing`).toBeGreaterThan(0);

      for (const source of [...sign.sources, sign.wikipedia]) {
        expect(source, `${sign.id} cites something other than Wikipedia`).toMatch(
          /^https:\/\/en\.wikipedia\.org\/wiki\//,
        );
      }

      for (const finding of sign.findings) {
        expect(
          sign.sources,
          `${sign.id}:${finding.id} leans on an article the entry does not list`,
        ).toContain(finding.source);
      }

      for (const home of sign.homes) {
        const park = PARK_LIST.find((entry) => entry.id === home.park);

        expect(park, `${sign.id} lives in a park that does not exist`).toBeTruthy();
        expect(
          allAreas(park!).map((area) => area.id),
          `${sign.id} lives in an area ${home.park} does not have`,
        ).toContain(home.area);
      }

      // Rule 3: a miss says what happened. And the house style.
      expect(sign.miss.length).toBeGreaterThan(20);

      for (const text of [sign.fact, sign.hook, sign.miss, ...sign.findings.map((f) => f.body)]) {
        expect(text, `${sign.id} has an em dash in it`).not.toContain("\u2014");
      }
    }
  });

  test("every park has its signs, on its own ground", () => {
    for (const park of PARK_LIST) {
      setActivePark(park.id);

      const species = scatterSpecies();
      const signs = scatterSigns(species, "16 Dec 2026");
      const expected = SIGNS.filter((sign) => sign.homes.some((home) => home.park === park.id));

      // Inside the world the bee can fly in. A trail that walked off the edge
      // of Frick could be followed to the wall and never to its end.
      const bounds = world();
      const inside = (x: number, z: number) =>
        x > bounds.minX + 4 && x < bounds.maxX - 4 && z > bounds.minZ + 4 && z < bounds.maxZ - 4;

      for (const instance of signs) {
        expect(inside(instance.position[0], instance.position[2]), `${park.id}'s ${instance.key} is off the map`).toBe(true);

        for (const print of instance.prints ?? []) {
          expect(inside(print.x, print.z), `${park.id}'s trail walks off the map at ${print.x}, ${print.z}`).toBe(true);
        }
      }

      for (const sign of expected) {
        const placed = signs.filter((instance) => instance.sign.id === sign.id);
        const home = sign.homes.find((entry) => entry.park === park.id)!.area;

        expect(placed.length, `${park.id} has no ${sign.id}`).toBeGreaterThan(0);

        for (const instance of placed) {
          expect(
            areaAt(instance.position[0], instance.position[2]).id,
            `${park.id}'s ${instance.key} is outside ${home}`,
          ).toBe(home);
        }
      }

      // A gall is ON a goldenrod: within a hand's width of a stalk that is there.
      for (const gall of signs.filter((instance) => instance.sign.id === "gall")) {
        const stalk = species.find(
          (instance) =>
            instance.id === "canada-goldenrod" &&
            Math.hypot(instance.position[0] - gall.position[0], instance.position[2] - gall.position[2]) < 6,
        );

        expect(stalk, `${park.id}'s ${gall.key} is on no goldenrod`).toBeTruthy();
        expect(gall.position[1]).toBeGreaterThan(stalk!.position[1]);
      }

      // The owl is up in a tree, over its pellet.
      for (const pellet of signs.filter((instance) => instance.sign.id === "pellet")) {
        expect(pellet.owl, `${park.id}'s pellet has no owl`).toBeTruthy();
        expect(pellet.owl![1] - pellet.position[1]).toBeGreaterThan(15);
      }

      // A trail is a walk, in its own area, step after step.
      for (const trail of signs.filter((instance) => instance.sign.id === "tracks")) {
        const prints = trail.prints!;

        expect(prints.length).toBeGreaterThanOrEqual(13);

        for (let i = 1; i < prints.length; i += 1) {
          const step = Math.hypot(prints[i].x - prints[i - 1].x, prints[i].z - prints[i - 1].z);

          expect(step, `${park.id}'s trail jumps`).toBeLessThan(10);
        }
      }
    }

    // Schenley has no goldenrod, so it has no galls, and the data says so.
    setActivePark("schenley");
    expect(
      scatterSigns(scatterSpecies(), "16 Dec 2026").some((instance) => instance.sign.id === "gall"),
    ).toBe(false);
  });

  test("the trail is somebody's walk: it changes with the day, and not within one", () => {
    setActivePark("frick");

    const animals = new Set<string>();

    for (let day = 1; day <= 20; day += 1) {
      const trail = scatterSigns(scatterSpecies(), `${day} Jan 2027`).find(
        (instance) => instance.sign.id === "tracks",
      );

      animals.add(trail!.animal!);
    }

    expect([...animals].sort()).toEqual([...TRACK_ANIMALS].sort());

    const once = scatterSigns(scatterSpecies(), "3 Jan 2027").find((i) => i.sign.id === "tracks");
    const again = scatterSigns(scatterSpecies(), "3 Jan 2027").find((i) => i.sign.id === "tracks");

    expect(again!.prints).toEqual(once!.prints);
  });

  test("the gall, the queen and the pellet are winter's; tracks need new snow", () => {
    setActivePark("frick");

    const signs = scatterSigns(scatterSpecies(), "16 Dec 2026");
    const of = (id: string) => signs.find((instance) => instance.sign.id === id)!;

    for (const id of ["gall", "queen", "pellet"]) {
      for (const month of [12, 1, 2]) {
        expect(signIsOut(of(id), month, FAIR_WEATHER), `${id} missing in month ${month}`).toBe(true);
      }

      for (const month of [4, 7, 10]) {
        expect(signIsOut(of(id), month, FAIR_WEATHER), `${id} out in month ${month}`).toBe(false);
      }
    }

    // Tracks: snow, not the calendar.
    expect(signIsOut(of("tracks"), WINTER, FAIR_WEATHER)).toBe(false);
    expect(signIsOut(of("tracks"), WINTER, SNOWY)).toBe(true);

    // Still snowing: the far end has filled in, and the end moves back.
    const trail = of("tracks");
    expect(visiblePrints(trail, SNOWING).length).toBeLessThan(trail.prints!.length);
    expect(trailEnd(trail, SNOWING)).not.toEqual(trailEnd(trail, SNOWY));
  });

  test("fresh snow survives a missing, short or garbled history", () => {
    expect(freshSnow(FAIR_WEATHER)).toBe(false);
    expect(freshSnow(SNOWY)).toBe(true);
    expect(freshSnow({ ...FAIR_WEATHER, recentSnow: [] })).toBe(false);
    expect(freshSnow({ ...FAIR_WEATHER, recentSnow: [0.2] })).toBe(false);
    // A fortnight ago is not new snow.
    expect(freshSnow({ ...FAIR_WEATHER, recentSnow: [9, 0, 0, 0, 0] })).toBe(false);

    for (const nonsense of [null, "lots", { 0: 5 }, [Number.NaN, "5"]]) {
      expect(
        freshSnow({ ...FAIR_WEATHER, recentSnow: nonsense } as unknown as Weather),
      ).toBe(false);
    }
  });

  test("what you have read is saved, merged, and wakes the autosave", () => {
    const local = completeSave({ signsDone: { gall: true, "gall:bird": true } });
    const remote = completeSave({ signsDone: { queen: true }, signsFound: { pellet: true } });
    const merged = mergeInto(local, remote);

    expect(merged.signsDone).toEqual({ gall: true, "gall:bird": true, queen: true });
    expect(merged.signsFound).toEqual({ pellet: true });

    // A save from before signs existed is not broken by them.
    expect(completeSave({}).signsDone).toEqual({});

    const before = initialGameState();
    const after = { ...before, signsDone: { gall: true } };

    expect(saveChanged(after, before)).toBe(true);
  });

  test("witch-hazel grows alone now, and flowers into December at any hour", () => {
    const witchHazel = PLANTS_BY_ID.get("witch-hazel")!;

    expect(SOLO_PLANTS).toContain(witchHazel);
    expect(isInSeason(seasonWindow(witchHazel.bloom), 12)).toBe(true);
    expect(isInSeason(seasonWindow(witchHazel.bloom), 1)).toBe(false);

    for (const hour of [0, 6, 12, 20, 23]) {
      expect(witchHazel.window.from <= hour && hour < witchHazel.window.to).toBe(true);
    }

    // In flower in December, so it is not asked as a bare winter form; bare in
    // January, so it is.
    const met = { met: true, named: false };

    expect(askingWinterName(witchHazel, 12, met)).toBe(false);
    expect(askingWinterName(witchHazel, 1, met)).toBe(true);
  });

  test("the field notes say the signs are out, at every hour of a winter day", () => {
    const words: Record<string, string> = {
      gall: "galls on the goldenrod",
      queen: "a queen below ground",
      pellet: "an owl pellet",
    };

    for (const park of PARK_LIST) {
      for (const hour of [13, 20, 23]) {
        const card = fieldNotesFor({
          park,
          daylight: daylightForHour(hour),
          month: WINTER,
          weather: FAIR_WEATHER,
          discoveredPlants: {},
          unlockedBadges: {},
        })
          .map((note) => note.text)
          .join(" \n ");

        expect(card, `${park.id} at ${hour}`).not.toContain("only the fungi");

        for (const sign of SIGNS.filter((entry) => entry.id in words)) {
          const here = sign.homes.some((home) => home.park === park.id);

          expect(card.includes(words[sign.id]), `${park.id} at ${hour}: ${sign.id}`).toBe(here);
        }
      }
    }
  });

  test("the two new badges exist and are earned by what they say", () => {
    const base = initialGameState();
    const fieldNotes = BADGES.find((badge) => badge.id === "winter-field-notes")!;
    const nightWatch = BADGES.find((badge) => badge.id === "night-watch")!;

    const allSigns = Object.fromEntries(SIGNS.map((sign) => [sign.id, true]));

    expect(fieldNotes.earned({ ...base, signsDone: allSigns })).toBe(false);
    expect(
      fieldNotes.earned({
        ...base,
        signsDone: allSigns,
        pollinatedPlants: { "witch-hazel": true },
      }),
    ).toBe(true);
    expect(nightWatch.earned({ ...base, signsDone: { pellet: true } })).toBe(false);
    expect(nightWatch.earned({ ...base, signsDone: { "pellet:night": true } })).toBe(true);
  });
});

/* ------------------------------------------------------------------------- *
 * In the park.
 * ------------------------------------------------------------------------- */

function signIn(park: "frick" | "schenley" | "highland", id: string): SignInstance {
  setActivePark(park);

  return signsToday(signDay()).find((instance) => instance.sign.id === id)!;
}

/**
 * Fly to a point and come down to it until `arrived` shows. `flyTo` crosses
 * above the canopy; `closeIn` closes the last stretch in all three dimensions.
 */
async function flyDownTo(page: Page, point: [number, number, number], arrived: Locator) {
  await flyTo(page, { x: point[0], z: point[2] });

  return closeIn(page, point, arrived);
}

/**
 * Steer toward a point until `arrived` shows, or, with `stopNear`, until the
 * bee is over it: how a waypoint on a low flight is passed.
 */
async function closeIn(
  page: Page,
  point: [number, number, number],
  arrived: Locator,
  { tries = 36, stopNear = false } = {},
) {
  for (let i = 0; i < tries && !(await arrived.count()); i += 1) {
    const state = await readout(page);
    const altitude = Number.parseFloat(state.Altitude ?? "0");
    const here = position(state);
    const dx = point[0] - here.x;
    const dz = point[2] - here.z;
    const off = Math.hypot(dx, dz);

    if (stopNear && off < 4 && Math.abs(altitude - point[1]) < 4) {
      break;
    }

    if (off > 3) {
      let turn = Math.atan2(dx, -dz) - heading(state);

      while (turn > Math.PI) turn -= Math.PI * 2;
      while (turn <= -Math.PI) turn += Math.PI * 2;

      if (Math.abs(turn) > 0.08) {
        await hold(page, turn > 0 ? "ArrowRight" : "ArrowLeft", (Math.abs(turn) / 2) * 1000);
      }

      await hold(page, "ArrowUp", Math.max(120, ((off * 0.6) / 26) * 1000));
    }

    const close = Math.abs(altitude - point[1]) < 25;

    await hold(page, altitude > point[1] + 1 ? KEYS.dive : KEYS.climb, close ? 250 : 700);
    await page.waitForTimeout(close ? 500 : 200);
  }

  return (await arrived.count()) > 0;
}

/**
 * Follow a trail the way a player does: low, from print to print. Dropping
 * straight onto the last print can come down on a canopy or a roof over it.
 */
async function followPrints(page: Page, prints: { x: number; y: number; z: number }[], arrived: Locator) {
  const waypoints = prints.filter((_, index) => index % 4 === 3 || index === prints.length - 1);

  for (const print of waypoints) {
    if (await arrived.count()) {
      break;
    }

    await closeIn(page, [print.x, print.y + 2, print.z], arrived, { tries: 12, stopNear: true });
  }

  return (await arrived.count()) > 0;
}

async function landOn(page: Page, instance: SignInstance) {
  const tag = page.locator(`[data-sign="${instance.sign.id}"]`).first();
  const reached = await flyDownTo(page, instance.position, tag);

  expect(reached, `never reached the ${instance.sign.id}`).toBe(true);
  await expect(tag).toContainText(instance.sign.name);
  await page.keyboard.press(KEYS.land);

  const card = page.getByRole("dialog", { name: `Landed on ${instance.sign.name}` });

  await expect(card).toBeVisible();

  return card;
}

async function deviceSigns(page: Page) {
  return page.evaluate(
    () => JSON.parse(localStorage.getItem("scout-game-state") ?? "{}")?.state?.signsDone ?? {},
  );
}

async function serverSigns(page: Page) {
  const response = await page.request.get("/api/progress");
  const body = (await response.json()) as {
    progress: { signsDone?: Record<string, boolean> } | null;
  };

  return body.progress?.signsDone ?? {};
}

async function outcome(page: Page, sign: string) {
  const panel = page.locator(`section[data-sign="${sign}"]`);

  await expect(panel.getByRole("button", { name: /Carry on|Try another|Fly on/ })).toBeVisible({
    timeout: 30_000,
  });

  return panel;
}

test.describe("finding and doing them", () => {
  test("a gall: land, turn it into the light, and read what happened to it", async ({ page }) => {
    test.setTimeout(480_000);

    const gall = signIn("frick", "gall");

    await enterGame(page, NIGHT, WINTER, undefined, undefined, "frick");

    const card = await landOn(page, gall);

    await card.getByRole("button", { name: /Look closer/ }).click();

    const stage = page.locator("[data-rotation]");

    await expect(stage).toBeVisible();

    // Turn it to each mark and hold it there.
    for (let step = 0; step < 60; step += 1) {
      if (!(await stage.count())) {
        break;
      }

      const found = Number(await stage.getAttribute("data-found", { timeout: 1000 }).catch(() => "4"));

      if (found >= 4) {
        break;
      }

      const target = Number(await stage.getAttribute("data-target", { timeout: 1000 }).catch(() => "0"));
      const rotation = Number(await stage.getAttribute("data-rotation", { timeout: 1000 }).catch(() => "0"));
      const gap = ((((target - rotation) % 360) + 540) % 360) - 180;

      if (Math.abs(gap) > 6) {
        await hold(page, gap > 0 ? "ArrowRight" : "ArrowLeft", Math.max(30, (Math.abs(gap) / 170) * 1000));
      } else {
        await page.waitForTimeout(250);
      }
    }

    const panel = await outcome(page, "gall");
    const titles = SIGNS.find((sign) => sign.id === "gall")!.findings.map((finding) => finding.title);

    await expect(panel.locator("p").first()).toBeVisible();
    expect(titles).toContain((await panel.locator("[data-success] p").first().textContent())?.trim());

    await expect.poll(() => deviceSigns(page)).toMatchObject({ gall: true });
    // And on the account, not only on the device.
    await expect.poll(() => serverSigns(page), { timeout: 20_000 }).toMatchObject({ gall: true });

    // The journal has it, with what was found ticked.
    await panel.getByRole("button", { name: /Carry on/ }).click();
    await page.goto("/journal");
    await page.getByRole("button", { name: "Winter signs" }).click();

    const entry = page.locator('li[data-sign="gall"]');

    await expect(entry).toContainText("goldenrod gall fly");
    await expect(entry.locator('li[data-seen="true"]')).toHaveCount(1);
  });

  test("a queen: keep still over her, and she is there", async ({ page }) => {
    test.setTimeout(480_000);

    const queen = signIn("frick", "queen");

    await enterGame(page, NIGHT, WINTER, undefined, undefined, "frick");

    const card = await landOn(page, queen);

    await card.getByRole("button", { name: /Keep still/ }).click();

    const stage = page.locator("[data-target-x]");

    await expect(stage).toBeVisible();

    // Follow her with the pointer for the whole round.
    const until = Date.now() + 17_000;

    while (Date.now() < until && (await stage.count())) {
      const box = await stage.boundingBox({ timeout: 500 }).catch(() => null);
      const tx = Number(await stage.getAttribute("data-target-x", { timeout: 500 }).catch(() => "NaN"));
      const ty = Number(await stage.getAttribute("data-target-y", { timeout: 500 }).catch(() => "NaN"));

      if (!box || !Number.isFinite(tx) || !Number.isFinite(ty)) {
        break;
      }

      await page.mouse.move(box.x + (tx / 300) * box.width, box.y + (ty / 190) * box.height);
      await page.waitForTimeout(30);
    }

    const panel = await outcome(page, "queen");

    await expect(panel).toContainText("She is there");
    await expect.poll(() => deviceSigns(page)).toMatchObject({ queen: true, "queen:found": true });
  });

  test("a queen left to the wind comes to nothing, and says so", async ({ page }) => {
    test.setTimeout(480_000);

    const queen = signIn("frick", "queen");

    await enterGame(page, NIGHT, WINTER, undefined, undefined, "frick");

    const card = await landOn(page, queen);

    await card.getByRole("button", { name: /Keep still/ }).click();
    await expect(page.locator("[data-target-x]")).toBeVisible();

    // Hands off. The ring stays put and she drifts out from under it.
    const panel = await outcome(page, "queen");

    await expect(panel).toContainText("Not this time");
    await expect(panel).toContainText("could not hold still");
    expect(await deviceSigns(page)).not.toHaveProperty("queen");
  });

  test("a pellet: take the bones, leave the fur, and name the skull", async ({ page }) => {
    test.setTimeout(480_000);

    const pellet = signIn("frick", "pellet");

    await enterGame(page, NIGHT, WINTER, undefined, undefined, "frick");

    const card = await landOn(page, pellet);

    await card.getByRole("button", { name: /Pick it apart/ }).click();

    const grid = page.locator("[data-showing]");

    await expect(grid).toBeVisible();

    const taken = new Set<string>();

    while (await grid.count()) {
      const showing = await grid.getAttribute("data-showing", { timeout: 500 }).catch(() => null);
      const index = await grid.getAttribute("data-index", { timeout: 500 }).catch(() => null);

      if (showing === "bone" && index && !taken.has(index)) {
        taken.add(index);
        await page.keyboard.press("Space");
      }

      await page.waitForTimeout(60);
    }

    const skull = page.locator("[data-skull]");

    await expect(skull).toBeVisible();

    const kind = await skull.getAttribute("data-skull");

    await page
      .getByRole("button", { name: kind === "shrew" ? "A shrew" : /A rodent/ })
      .click();

    const panel = await outcome(page, "pellet");

    await expect(panel).toContainText(kind === "shrew" ? "A shrew" : "A rodent");
    await expect.poll(() => deviceSigns(page)).toMatchObject({ pellet: true, [`pellet:${kind}`]: true });
    // A pinned hour earns no Night Watch.
    expect(await deviceSigns(page)).not.toHaveProperty("pellet:night");
  });

  test("tracks: follow them to the end, and say who made them", async ({ page }) => {
    test.setTimeout(480_000);

    const trail = signIn("frick", "tracks");

    await enterGame(page, NIGHT, WINTER, "snowy", undefined, "frick");

    // Come down on its first print.
    const card = await landOn(page, trail);

    await card.getByRole("button", { name: /Follow them/ }).click();
    await expect(page.getByRole("status").filter({ hasText: "Follow the prints" })).toBeVisible();

    const question = page.locator('section[data-sign="tracks"]');
    const reached = await followPrints(page, visiblePrints(trail, SNOWY), question);

    expect(reached, "never reached the end of the trail").toBe(true);

    const answer = {
      deer: "A white-tailed deer",
      fox: "A red fox",
      rabbit: "An eastern cottontail",
    }[trail.animal!];

    await question.getByRole("button", { name: answer }).click();

    const panel = await outcome(page, "tracks");

    await expect(panel).toContainText(answer);
    await expect.poll(() => deviceSigns(page)).toMatchObject({ tracks: true, [`tracks:${trail.animal}`]: true });
  });

  test("tracks while it is still snowing have filled in at the far end", async ({ page }) => {
    test.setTimeout(480_000);

    const trail = signIn("frick", "tracks");

    await enterGame(page, NIGHT, WINTER, "snow", undefined, "frick");

    const card = await landOn(page, trail);

    await expect(card).toContainText("still snowing");
    await card.getByRole("button", { name: /Follow them/ }).click();

    const question = page.locator('section[data-sign="tracks"]');

    expect(await followPrints(page, visiblePrints(trail, SNOWING), question)).toBe(true);

    const panel = await outcome(page, "tracks");

    await expect(panel).toContainText("filled in");
    expect(await deviceSigns(page)).not.toHaveProperty("tracks");
  });

  test("no snow, no tracks; and in July, no gall", async ({ page }) => {
    test.setTimeout(480_000);

    const trail = signIn("frick", "tracks");

    await enterGame(page, NIGHT, WINTER, "clear", undefined, "frick");

    const tracks = page.locator('[data-sign="tracks"]');

    await flyDownTo(page, trail.position, tracks);
    await expect(tracks, "tracks with no snow to be in").toHaveCount(0);

    const gall = signIn("frick", "gall");

    await enterGame(page, NIGHT, 7, undefined, undefined, "frick");

    const tag = page.locator('[data-sign="gall"]');

    await flyDownTo(page, gall.position, tag);
    await expect(tag, "a winter gall in July").toHaveCount(0);
  });

  test("witch-hazel on a December night, alone: still open, and named", async ({ page }) => {
    test.setTimeout(480_000);

    setActivePark("frick");

    const witchHazel = scatterSpecies().find((instance) => instance.id === "witch-hazel")!;

    await enterGame(page, NIGHT, 12, undefined, undefined, "frick");

    // Down to where it is reached from: its flowers, three quarters of a long
    // way up a shrub. Aiming at the base sank straight past them on Firefox.
    const base = witchHazel.position[1];
    const bloom = base + (landingHeight(witchHazel) - base) * 0.88;
    const reached = await flyDownTo(
      page,
      [witchHazel.position[0], bloom, witchHazel.position[2]],
      page.getByRole("button", { name: /^Land/ }),
    );

    expect(reached, "never reached the witch-hazel").toBe(true);
    await expect(page.getByText("Witch-hazel").first()).toBeVisible();

    await page.keyboard.press(KEYS.land);

    const landed = page.getByRole("dialog", { name: /^Landed on/ });

    await expect(landed).toBeVisible();
    await expect(landed.getByRole("button", { name: /Pollinate it/ })).toBeVisible();
  });
});
