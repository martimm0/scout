import { expect, test, type Page } from "@playwright/test";

import { stillNeeded } from "../src/features/game/components/parks-card";
import { plantsIn } from "../src/features/game/state/game-store";
import {
  dismissTutorial,
  findPlant,
  nearestPlantToSpawn,
  readout,
  resetProgress,
  signIn,
} from "./helpers";

/**
 * The Parks card, above Scout Stats: where you are, a way into each park you
 * have earned, and what each one you have not still asks of you.
 */

const parks = (page: Page) => page.getByRole("complementary", { name: "Parks" });
const toggle = (page: Page) => parks(page).getByRole("button", { name: /the parks$/ });
const row = (page: Page, id: string) => parks(page).locator(`li[data-park="${id}"]`);

test.describe("what a locked park asks", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "no browser involved");

  const frick = plantsIn("frick").map((plant) => plant.id);
  const found = (count: number) => Object.fromEntries(frick.slice(0, count).map((id) => [id, true]));

  test("counts down from the park's own requirement, in words", () => {
    expect(stillNeeded("schenley", {})).toBe("Find 8 plants in Frick Park");
    expect(stillNeeded("schenley", found(5))).toBe("Find 3 more plants in Frick Park");
    expect(stillNeeded("schenley", found(7))).toBe("Find 1 more plant in Frick Park");
    expect(stillNeeded("highland", {})).toBe("Find 7 plants in Schenley Park");
    // Where you start asks nothing.
    expect(stillNeeded("frick", {})).toBe("");
  });
});

test.describe("the Parks card", () => {
  test("folded until asked, opens itself when a park unlocks, and takes you there", async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== "chromium", "one engine flies it; the next test covers the rest");
    test.setTimeout(240_000);

    // Seven of Frick's plants on the account, and not the one by the spawn.
    const nearest = nearestPlantToSpawn().id;
    const seven = plantsIn("frick")
      .map((plant) => plant.id)
      .filter((id) => id !== nearest)
      .slice(0, 7);

    await signIn(page.context());
    await resetProgress();

    const seeded = await page.request.post("/api/progress", {
      data: { discoveredPlants: Object.fromEntries(seven.map((id) => [id, true])) },
    });

    expect(seeded.status()).toBe(200);

    await page.addInitScript(() => window.localStorage.clear());
    await page.goto("/play?debug=1&hour=12&month=7");
    await page.waitForTimeout(2500);
    await dismissTutorial(page);

    // Folded to its header, above Scout Stats.
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(row(page, "frick")).toHaveCount(0);

    const card = await parks(page).boundingBox();
    const stats = await page.getByRole("complementary", { name: "Scout stats" }).boundingBox();

    expect(card && stats && card.y + card.height <= stats.y + 1, "the card is not above the stats").toBe(true);

    // Opened: where you are, and what the others ask. The save is pulled from
    // the account, so wait for the seven to arrive.
    await toggle(page).click();
    await expect(row(page, "frick")).toContainText("You’re here");
    await expect(row(page, "schenley")).toContainText("Find 1 more plant in Frick Park", {
      timeout: 15_000,
    });
    // Some of Frick's plants grow in Schenley too, and those count for Highland.
    const alsoInSchenley = plantsIn("schenley").filter((plant) => seven.includes(plant.id)).length;

    await expect(row(page, "highland")).toContainText(
      stillNeeded("highland", Object.fromEntries(seven.map((id) => [id, true]))),
    );
    expect(alsoInSchenley, "the seven should include a plant Schenley shares").toBeGreaterThan(0);
    await expect(parks(page).getByRole("button", { name: /^Enter/ })).toHaveCount(0);

    await toggle(page).click();
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");

    // The eighth: Schenley opens, and the card opens itself to say so.
    expect(await findPlant(page), "never got near the flower").toBe(true);

    await expect(page.locator('[data-moment="A new park is open"]')).toContainText(
      "Enter it from Parks",
    );
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");

    await parks(page).getByRole("button", { name: "Enter Schenley Park" }).click();

    // In Schenley, folded again, and the card has turned round.
    await expect.poll(async () => (await readout(page)).Area, { timeout: 20_000 }).toBe("Flagstaff Hill");
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");

    await toggle(page).click();
    await expect(row(page, "schenley")).toContainText("You’re here");
    await expect(parks(page).getByRole("button", { name: "Enter Frick Park" })).toBeVisible();
    // Not pinned to seven: arriving can find a plant or two by the spawn.
    await expect(row(page, "highland")).toContainText(/Find \d+ (more )?plants? in Schenley Park/);
  });

  test("a save arriving with a park already open does not open the card", async ({ page }) => {
    test.setTimeout(120_000);

    // Eight of Frick's: Schenley was earned last month, on another device.
    const eight = plantsIn("frick").map((plant) => plant.id).slice(0, 8);

    await signIn(page.context());
    await resetProgress();

    const seeded = await page.request.post("/api/progress", {
      data: {
        discoveredPlants: Object.fromEntries(eight.map((id) => [id, true])),
        unlockedParks: { frick: true, schenley: true },
      },
    });

    expect(seeded.status()).toBe(200);

    // The first pull fails, so the game starts without the save, and the
    // retry brings it in while the card is on screen.
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    let pulls = 0;

    await page.route("**/api/progress", async (route) => {
      if (route.request().method() !== "GET") {
        return route.continue();
      }

      pulls += 1;

      if (pulls === 1) {
        return route.fulfill({ status: 500, body: "{}" });
      }

      await held;

      return route.continue();
    });

    await page.addInitScript(() => window.localStorage.clear());
    await page.goto("/play?debug=1&hour=12&month=7");
    await page.waitForTimeout(2500);
    await dismissTutorial(page);
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false", { timeout: 30_000 });
    release();

    await expect
      .poll(
        () =>
          page.evaluate(() => {
            const saved = JSON.parse(window.localStorage.getItem("scout-game-state") ?? "{}");

            return Boolean(saved.state?.unlockedParks?.schenley);
          }),
        { timeout: 20_000 },
      )
      .toBe(true);
    await page.waitForTimeout(500);

    await expect(toggle(page)).toHaveAttribute("aria-expanded", "false");
    await expect(page.locator('[data-moment="A new park is open"]')).toHaveCount(0);
  });

  test("a long night's Field Notes stops above the card", async ({ page }) => {
    test.setTimeout(120_000);
    await page.setViewportSize({ width: 1280, height: 640 });

    await signIn(page.context());
    await resetProgress();
    await page.addInitScript(() => window.localStorage.clear());
    // Winter, 2am: the notes name the signs and the owl, the longest they get.
    await page.goto("/play?debug=1&hour=2&month=1&park=schenley");
    await page.waitForTimeout(2500);
    await dismissTutorial(page);

    const notes = page.getByRole("complementary", { name: "Field notes" });

    if ((await notes.getByRole("button", { expanded: true }).count()) === 0) {
      await page.keyboard.press("1");
    }

    await expect(notes.getByRole("button", { expanded: true })).toHaveCount(1);

    const notesBox = await notes.boundingBox();
    const cardBox = await parks(page).boundingBox();

    expect(
      notesBox && cardBox && notesBox.y + notesBox.height <= cardBox.y + 1,
      "Field Notes runs over the Parks card",
    ).toBe(true);

    await toggle(page).click({ timeout: 5_000 });
    await expect(toggle(page)).toHaveAttribute("aria-expanded", "true");
  });

  test("a park named in the address is changed in the address", async ({ page }) => {
    test.setTimeout(120_000);

    await signIn(page.context());
    await resetProgress();
    await page.addInitScript(() => window.localStorage.clear());
    await page.goto("/play?debug=1&hour=12&month=7&park=schenley");
    await page.waitForTimeout(2500);
    await dismissTutorial(page);

    await toggle(page).click();
    await expect(row(page, "schenley")).toContainText("You’re here");
    await parks(page).getByRole("button", { name: "Enter Frick Park" }).click();

    await expect(page).toHaveURL(/park=frick/);
    await expect.poll(async () => (await readout(page)).Area, { timeout: 20_000 }).toBe(
      "Frick Environmental Center",
    );
  });
});
