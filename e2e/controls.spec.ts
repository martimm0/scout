import { expect, test, type Page } from "@playwright/test";

import {
  KEYS,
  TEST_HOUR,
  TEST_MONTH,
  enterGame,
  findPlant,
  flyToPlant,
  heading,
  hold,
  openSettings,
  position,
  readout,
} from "./helpers";
import { isFindable, landingHeight, scatterSpecies } from "../src/features/game/world/species-scatter";
import { startPosition } from "../src/features/game/world/terrain";

/**
 * The two keyboard layouts (`state/key-map.ts`). Standard is everybody's
 * default; Classic is the layout the game started with, one switch away.
 */

const altitude = async (page: Page) => Number.parseFloat((await readout(page)).Altitude ?? "0");

const keysButton = (page: Page) => page.getByRole("button", { name: /^Keys: / });

async function useClassic(page: Page) {
  await openSettings(page);
  await keysButton(page).click();
  await expect(keysButton(page)).toHaveText("Keys: Classic");
  await page.keyboard.press("Escape");
}

/** How fast the bee goes flat out, which is how a bare bee in the rain shows. */
async function topSpeed(page: Page) {
  await page.keyboard.down("ArrowUp");
  await page.waitForTimeout(900);
  const speed = Number.parseFloat((await readout(page)).Speed ?? "0");
  await page.keyboard.up("ArrowUp");
  await page.waitForTimeout(600);

  return speed;
}

test.describe("Standard keys, everybody's default", () => {
  test("Space climbs, C dives, E lands, and the card takes the arrows", async ({ page }) => {
    await enterGame(page);

    await openSettings(page);
    await expect(keysButton(page)).toHaveText("Keys: Standard");
    await page.keyboard.press("Escape");

    const start = await altitude(page);
    await hold(page, "Space", 800);
    const climbed = await altitude(page);
    expect(climbed - start, "Space did not climb").toBeGreaterThan(5);

    await hold(page, "KeyC", 600);
    expect(await altitude(page), "C did not dive").toBeLessThan(climbed - 4);

    expect(await findPlant(page), "never got near the flower").toBe(true);
    await expect(page.getByRole("button", { name: /^Land/ })).toContainText("E");
    await page.keyboard.press("KeyE");

    const card = page.getByRole("dialog", { name: /^Landed on/ });
    await expect(card).toBeVisible();

    // The main button is selected, so Enter would press it.
    const focused = () =>
      page.evaluate(() => {
        const active = document.activeElement;
        return active?.closest('[role="dialog"]') ? active.textContent : null;
      });
    const first = await focused();
    expect(first, "the card opened with nothing selected").toMatch(/Pollinate/);

    await page.keyboard.press("ArrowDown");
    const second = await focused();
    expect(second, "Down did not move the selection").not.toBe(first);
    await page.keyboard.press("ArrowUp");
    expect(await focused()).toBe(first);

    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
  });

  test("a number that presses a card's button opens no HUD card", async ({ page }) => {
    await enterGame(page);
    expect(await findPlant(page), "never got near the flower").toBe(true);
    await page.keyboard.press("KeyE");

    const card = page.getByRole("dialog", { name: /^Landed on/ });
    await expect(card).toBeVisible();

    const folds = page.locator("aside button[aria-keyshortcuts]");
    const before = await folds.evaluateAll((all) => all.map((b) => b.getAttribute("aria-expanded")));
    const takeOff = await card
      .locator("button:not(:disabled)")
      .evaluateAll((all) => all.findIndex((b) => b.textContent?.includes("Take off")) + 1);
    expect(takeOff, "Take off is not a numbered button").toBeGreaterThan(0);
    expect(takeOff, "Take off sits past the HUD card keys").toBeLessThan(5);

    await page.keyboard.press(String(takeOff));
    await expect(card).toHaveCount(0);
    await page.waitForTimeout(300);
    expect(
      await folds.evaluateAll((all) => all.map((b) => b.getAttribute("aria-expanded"))),
      "the same press toggled a HUD card",
    ).toEqual(before);
  });

  test("the Controls list names the keys in force", async ({ page }) => {
    await enterGame(page);

    const controls = page.getByRole("complementary", { name: "Flight controls" });
    const toggle = controls.getByRole("button", { name: /the controls$/ });

    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
      await toggle.click();
    }

    await expect(controls).toContainText("Space / C or scroll changes altitude");
    await expect(controls).toContainText("E lands you on a nearby plant or fungus");

    await useClassic(page);

    if ((await toggle.getAttribute("aria-expanded")) !== "true") {
      await toggle.click();
    }

    await expect(controls).toContainText("E / Q or scroll changes altitude");
    await expect(controls).toContainText("Space lands you on a nearby plant or fungus");
  });
});

test.describe("Classic keys", () => {
  test("Space lands, E climbs, Q dives, and the choice outlives a reload", async ({ page }) => {
    await enterGame(page);
    expect(await findPlant(page), "never got near the flower").toBe(true);

    await useClassic(page);
    await expect(page.getByRole("button", { name: /^Land/ })).toContainText("Space");
    await page.keyboard.press("Space");

    const card = page.getByRole("dialog", { name: /^Landed on/ });
    await expect(card).toBeVisible();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);

    const start = await altitude(page);
    await hold(page, "KeyE", 800);
    const climbed = await altitude(page);
    expect(climbed - start, "E did not climb").toBeGreaterThan(5);
    await hold(page, "KeyQ", 600);
    expect(await altitude(page), "Q did not dive").toBeLessThan(climbed - 4);

    // A fresh page: `enterGame` clears storage on every load of this one.
    const url = page.url();
    const next = await page.context().newPage();

    await page.close();
    await next.goto(url);
    await next.waitForTimeout(3000);
    await openSettings(next);
    await expect(keysButton(next)).toHaveText("Keys: Classic");
  });
});

test("L puts the raincoat on and off in the rain, and C does too on Classic", async ({ page }) => {
  await enterGame(page, TEST_HOUR, TEST_MONTH, "rain");

  // You start in the coat, at full speed.
  const dry = await topSpeed(page);

  await page.keyboard.press("KeyL");
  const wet = await topSpeed(page);
  expect(wet, "L did not take the coat off").toBeLessThan(dry * 0.8);

  await page.keyboard.press("KeyL");
  expect(await topSpeed(page), "L did not put it back on").toBeGreaterThan(wet * 1.2);

  // On Standard, C dives and leaves the coat alone.
  await page.keyboard.press("KeyC");
  expect(await topSpeed(page), "C took the coat off on Standard").toBeGreaterThan(wet * 1.2);

  await useClassic(page);
  await page.keyboard.press("KeyC");
  expect(await topSpeed(page), "C did not take the coat off on Classic").toBeLessThan(dry * 0.8);
});

test("a refused pointer lock is not an uncaught error", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await enterGame(page);

  // Headless Chrome refuses every lock, as a real one does right after Esc.
  const canvas = page.locator("canvas").first();
  for (const x of [640, 660, 680]) {
    await canvas.click({ position: { x, y: 420 } });
    await page.keyboard.press("Escape");
  }
  await page.waitForTimeout(300);
  expect(errors, "a pointer lock refusal escaped").toEqual([]);
});

test("no key flies the bee while you are typing", async ({ page }) => {
  await enterGame(page);

  await page.evaluate(() => {
    const box = document.createElement("input");
    box.id = "probe-box";
    document.body.append(box);
    box.focus();
  });

  const before = await readout(page);

  await hold(page, KEYS.climb, 600);
  await hold(page, "KeyW", 600);
  await page.keyboard.press(KEYS.land);
  await page.waitForTimeout(400);

  const after = await readout(page);

  expect(after.Position, "typing flew the bee").toBe(before.Position);
  expect(Math.abs(Number.parseFloat(after.Altitude ?? "0") - Number.parseFloat(before.Altitude ?? "0"))).toBeLessThan(0.5);
  await expect(page.locator("#probe-box")).toHaveValue(/ w+e/);
});

const tilt = async (page: Page) => Number.parseFloat((await readout(page)).Tilt ?? "0");

test("Page Down tilts the view down, Page Up back up, and Home levels it", async ({ page }) => {
  await enterGame(page);

  const level = await tilt(page);

  await hold(page, "PageDown", 500);
  const down = await tilt(page);
  expect(down, "Page Down did not tip the view down").toBeGreaterThan(level + 15);
  expect(await page.evaluate(() => window.scrollY), "Page Down scrolled the page").toBe(0);

  await page.keyboard.press("Home");
  await page.waitForTimeout(400);
  expect(await tilt(page), "Home did not level the view").toBe(level);

  await hold(page, "PageUp", 500);
  expect(await tilt(page), "Page Up did not tip the view up").toBeLessThan(level - 15);
});

test("climbing tips the view up and diving tips it down, then it settles", async ({ page }) => {
  await enterGame(page);

  const level = await tilt(page);

  await page.keyboard.down(KEYS.climb);
  await page.waitForTimeout(1500);
  expect(await tilt(page), "climbing did not tip the view up").toBeLessThan(level - 5);
  await page.keyboard.up(KEYS.climb);

  // Less diving than climbing, so the ground does not stop it first.
  await page.keyboard.down(KEYS.dive);
  await page.waitForTimeout(800);
  expect(await tilt(page), "diving did not tip the view down").toBeGreaterThan(level + 5);
  await page.keyboard.up(KEYS.dive);

  await page.waitForTimeout(2500);
  expect(Math.abs((await tilt(page)) - level), "the view did not settle back").toBeLessThanOrEqual(1);
});

/**
 * Two findable things a few units apart, nearest the spawn, so a bee between
 * them has both in reach.
 */
function pairNearSpawn() {
  const [sx, , sz] = startPosition();
  const top = (instance: ReturnType<typeof scatterSpecies>[number]) => {
    const base = instance.position[1];
    return base + (landingHeight(instance) - base) * 0.88;
  };
  const findable = scatterSpecies().filter((instance) => isFindable(instance, TEST_HOUR, TEST_MONTH));
  const pairs: { a: (typeof findable)[number]; b: (typeof findable)[number]; far: number }[] = [];

  for (const a of findable) {
    for (const b of findable) {
      const apart = Math.hypot(
        a.position[0] - b.position[0],
        top(a) - top(b),
        a.position[2] - b.position[2],
      );

      // Not the flush fungi, which stand only after rain.
      const standing = !a.key.includes("flush") && !b.key.includes("flush");

      if (standing && a.key < b.key && apart > 3.5 && apart < 8) {
        pairs.push({ a, b, far: Math.hypot(a.position[0] - sx, a.position[2] - sz) });
      }
    }
  }

  const { a, b } = pairs.sort((one, two) => one.far - two.far)[0];

  return { a, b, top };
}

test("Tab picks between finds in reach, and holding Enter flies to the one picked", async ({
  page,
}) => {
  // The only such pair in Frick is a long way from the spawn.
  test.setTimeout(300_000);

  const { a, b, top } = pairNearSpawn();
  const middle: [number, number, number] = [
    (a.position[0] + b.position[0]) / 2,
    Math.min(a.position[1], b.position[1]),
    (a.position[2] + b.position[2]) / 2,
  ];

  await enterGame(page);
  expect(await flyToPlant(page, { position: middle }), "never got between the two").toBe(true);

  // Level with the two of them, so both are in reach.
  const height = (top(a) + top(b)) / 2;

  for (let i = 0; i < 6; i += 1) {
    const off = (await altitude(page)) - height;

    if (Math.abs(off) < 1.5) break;
    await hold(page, off > 0 ? KEYS.dive : KEYS.climb, Math.min(400, (Math.abs(off) / 17) * 1000));
    await page.waitForTimeout(300);
  }

  const tag = page.locator("[data-key]");
  await expect(tag).toHaveCount(1);
  const shown = await tag.getAttribute("data-key");

  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Tab");
  await expect(tag, "Tab did not pick another find").not.toHaveAttribute("data-key", shown ?? "");

  const picked = await tag.getAttribute("data-key");
  const target = [a, b].find((instance) => instance.key === picked) ?? scatterSpecies().find((instance) => instance.key === picked);

  expect(target, "Tab picked something unknown").toBeTruthy();

  const bearing = (state: Awaited<ReturnType<typeof readout>>) => {
    const here = position(state);
    const turn = Math.atan2(target!.position[0] - here.x, -(target!.position[2] - here.z)) - heading(state);

    return Math.abs(Math.atan2(Math.sin(turn), Math.cos(turn)));
  };
  const away = (state: Awaited<ReturnType<typeof readout>>) => {
    const here = position(state);
    return Math.hypot(target!.position[0] - here.x, target!.position[2] - here.z);
  };

  // Face well away from it first. (It grows on a trunk, so the tree, not the
  // steering, decides how close a bee can get.)
  await hold(page, "ArrowLeft", 800);
  const before = await readout(page);
  expect(bearing(before), "already facing it").toBeGreaterThan(0.8);

  await hold(page, "Enter", 2000);
  await page.waitForTimeout(400);

  const after = await readout(page);

  expect(bearing(after), "holding Enter did not turn toward it").toBeLessThan(0.35);
  expect(away(after), "holding Enter flew away from it").toBeLessThan(away(before) + 1);
  await expect(tag).toHaveAttribute("data-key", picked ?? "");
});
