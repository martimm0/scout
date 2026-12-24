import { expect, test, type Page } from "@playwright/test";

import { KEYS, TEST_HOUR, TEST_MONTH, findPlant, openPlay, openSettings, revealHeader } from "./helpers";

/**
 * The first minute: what a new player is shown, and when.
 *
 * The screen used to open on the coach card, three panel pills, the site
 * header and a footer, and the Controls panel listed twelve keys and ten
 * buttons. Now it opens on the park, the coach card and the Controls pill; the
 * rest arrives as it becomes useful, and the keys beyond the first five are
 * said once, when they first matter.
 */

const panel = (page: Page, name: string) => page.locator(`aside[aria-label="${name}"]`);
const coach = (page: Page) =>
  page.locator('[role="region"][aria-labelledby="first-flight-title"]');
const hint = (page: Page, id: string) => page.locator(`[data-hint="${id}"]`);

test.describe("the first minute", () => {
  test.describe.configure({ timeout: 180_000 });

  test("Stats come with the first find, and the field notes with the first landing", async ({
    page,
  }) => {
    await openPlay(page, "first-minute-panels");

    await expect(coach(page)).toBeVisible();
    await expect(panel(page, "Flight controls")).toBeVisible();
    await expect(panel(page, "Scout stats"), "Stats before anything was found").toHaveCount(0);
    await expect(panel(page, "Field notes"), "field notes before a landing").toHaveCount(0);

    expect(await findPlant(page), "never got near the flower").toBe(true);
    await expect(panel(page, "Scout stats"), "a find did not bring the stats").toBeVisible();
    await expect(panel(page, "Field notes")).toHaveCount(0);

    await page.keyboard.press(KEYS.land);
    await expect(page.getByRole("button", { name: "Take off" })).toBeVisible();
    await expect(panel(page, "Field notes"), "a landing did not bring the notes").toBeVisible();
  });

  test("skipping the walkthrough brings everything", async ({ page }) => {
    await openPlay(page, "first-minute-skip");
    await coach(page).getByRole("button", { name: "Skip", exact: true }).click();

    for (const name of ["Flight controls", "Scout stats", "Field notes"]) {
      await expect(panel(page, name)).toBeVisible();
    }
  });

  test("Controls lists five keys, and the rest on request", async ({ page }) => {
    await openPlay(page, "first-minute-keys");
    await coach(page).getByRole("button", { name: "Skip", exact: true }).click();

    const controls = panel(page, "Flight controls");
    const keys = controls.locator("li");

    await expect(keys).toHaveCount(5);
    await controls.getByRole("button", { name: "All keys" }).click();
    await expect(keys).toHaveCount(15);
    await expect(controls).toContainText("open and close the cards");
    await expect(controls).toContainText("reads its full entry");
  });

  test("R is said on the first landing, and only the first", async ({ page }) => {
    await openPlay(page, "first-minute-read");
    await coach(page).getByRole("button", { name: "Skip", exact: true }).click();

    expect(await findPlant(page), "never got near the flower").toBe(true);
    await page.keyboard.press(KEYS.land);

    const takeOff = page.getByRole("button", { name: "Take off" });

    await expect(takeOff).toBeVisible();
    await expect(hint(page, "read")).toContainText("R");
    await expect(hint(page, "read")).toContainText("full entry");

    await takeOff.click();
    await expect(hint(page, "read"), "the hint outlived the landing").toHaveCount(0);

    // Down again: said once is enough.
    await page.waitForTimeout(1500);
    await page.keyboard.press(KEYS.land);
    await expect(takeOff).toBeVisible();
    await page.waitForTimeout(1500);
    await expect(hint(page, "read"), "the hint came round again").toHaveCount(0);
  });

  test("L is said in the first rain, and not again after a reload", async ({ page }) => {
    await openPlay(page, "first-minute-rain");
    await page.goto(`/play?debug=1&hour=${TEST_HOUR}&month=${TEST_MONTH}&weather=rain`);
    await page.waitForTimeout(2500);
    await coach(page).getByRole("button", { name: "Skip", exact: true }).click();

    await expect(hint(page, "rain")).toContainText("L puts the raincoat on or off");
    await expect(hint(page, "rain"), "the hint never went").toHaveCount(0, { timeout: 10_000 });

    await page.reload();
    await page.waitForTimeout(6000);
    await expect(hint(page, "rain"), "the hint came round again").toHaveCount(0);
  });

  test("no key hint talks over the first flight", async ({ page }) => {
    await openPlay(page, "first-minute-quiet");
    await page.goto(`/play?debug=1&hour=${TEST_HOUR}&month=${TEST_MONTH}&weather=rain`);
    await page.waitForTimeout(6000);

    await expect(coach(page)).toBeVisible();
    await expect(page.locator("[data-hint]")).toHaveCount(0);
  });

  test("settings live behind the gear, and close on Escape or a click elsewhere", async ({
    page,
  }) => {
    await openPlay(page, "first-minute-gear");
    await coach(page).getByRole("button", { name: "Skip", exact: true }).click();

    const controls = panel(page, "Flight controls");

    await expect(controls.getByRole("button", { name: /Sound (on|off)/ })).toHaveCount(0);
    await expect(controls.getByRole("button", { name: "Show me again" })).toHaveCount(0);

    await openSettings(page);
    const settings = page.getByRole("group", { name: "Settings" });

    await expect(settings.getByRole("button", { name: /Sound (on|off)/ })).toBeVisible();
    await expect(settings.getByRole("button", { name: /^Detail:/ })).toBeVisible();
    await expect(settings.getByRole("button", { name: "Show me again" })).toBeVisible();
    await expect(settings.getByRole("status")).toBeVisible();

    // A press inside does not shut it.
    await settings.getByRole("button", { name: /Sound (on|off)/ }).click();
    await expect(settings).toBeVisible();

    await page.keyboard.press("Escape");
    await expect(settings).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Settings", exact: true })).toBeFocused();

    await openSettings(page);
    await page.mouse.click(400, 300);
    await expect(settings).toHaveCount(0);
  });

  test("the site header is out of sight over the park, and comes back at the top edge", async ({
    page,
  }) => {
    await openPlay(page, "first-minute-header");
    await page.mouse.move(640, 300);

    const header = page.locator(".site-header");
    const parties = page
      .getByRole("navigation", { name: "Primary navigation" })
      .getByRole("link", { name: "Parties" });

    await expect
      .poll(async () => (await header.boundingBox())?.y ?? 0, { message: "the header is on screen" })
      .toBeLessThan(-40);
    await expect(page.locator(".site-footer")).toBeHidden();

    await revealHeader(page);
    await expect
      .poll(async () => (await parties.boundingBox())?.y ?? -1, { message: "it never came back" })
      .toBeGreaterThanOrEqual(0);

    await page.mouse.move(640, 300);
    await expect
      .poll(async () => (await header.boundingBox())?.y ?? 0, { message: "it never went again" })
      .toBeLessThan(-40);

    // Elsewhere it is an ordinary header.
    await page.goto("/about");
    await expect(parties).toBeInViewport();
  });

  test("the park fits a short window, the coach card and every pill on screen", async ({ page }) => {
    await page.setViewportSize({ width: 844, height: 390 });
    await openPlay(page, "first-minute-short");

    const card = await coach(page).boundingBox();
    const controls = await panel(page, "Flight controls").boundingBox();

    expect(card, "no coach card").not.toBeNull();
    expect(card!.y, "the card's top is off the screen").toBeGreaterThanOrEqual(0);
    expect(card!.y + card!.height, "the card runs off the bottom").toBeLessThanOrEqual(390);
    expect(controls!.y + controls!.height, "Controls is below the fold").toBeLessThanOrEqual(390);

    const page_ = await page.evaluate(() => ({
      scroll: document.documentElement.scrollHeight - window.innerHeight,
      y: window.scrollY,
    }));

    expect(page_.scroll, "the page scrolls past the park").toBeLessThanOrEqual(0);
    expect(page_.y).toBe(0);
  });
});
