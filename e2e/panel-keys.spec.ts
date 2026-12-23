import { expect, test, type Page } from "@playwright/test";

import { dismissTutorial, resetProgress, signIn } from "./helpers";

/**
 * The number keys open and close the folding cards: 1 Field Notes, 2 Parks,
 * 3 Scout Stats, 4 Controls, in the order they sit on screen.
 */

const CARDS = [
  { key: "1", card: "Field notes" },
  { key: "2", card: "Parks" },
  { key: "3", card: "Scout stats" },
  { key: "4", card: "Flight controls" },
] as const;

const toggle = (page: Page, card: string) =>
  page.getByRole("complementary", { name: card }).locator("button[aria-keyshortcuts]");

async function open(page: Page) {
  await signIn(page.context());
  await resetProgress();
  await page.addInitScript(() => window.localStorage.clear());
  await page.goto("/play?debug=1&hour=12&month=7");
  await page.waitForTimeout(2500);
  await dismissTutorial(page);
}

test.describe("the card keys", () => {
  test("each number opens its card and closes it again", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);

    for (const { key, card } of CARDS) {
      const button = toggle(page, card);

      await expect(button, `${card} names its key`).toHaveAttribute("aria-keyshortcuts", key);
      await expect(button).toContainText(key);

      const before = await button.getAttribute("aria-expanded");
      const after = before === "true" ? "false" : "true";

      await page.keyboard.press(key);
      await expect(button, `${key} toggles ${card}`).toHaveAttribute("aria-expanded", after);
      await page.keyboard.press(key);
      await expect(button, `${key} toggles ${card} back`).toHaveAttribute("aria-expanded", before ?? "");
    }
  });

  test("not while typing, with a modifier, or under a popover", async ({ page }) => {
    test.setTimeout(120_000);
    await open(page);

    const notes = toggle(page, "Field notes");
    const state = () => notes.getAttribute("aria-expanded");

    // A text box: a 1 typed there is a 1.
    await page.evaluate(() => {
      const box = document.createElement("input");

      box.id = "probe-box";
      document.body.append(box);
      box.focus();
    });

    let before = await state();

    await page.keyboard.press("1");
    await page.waitForTimeout(300);
    expect(await state(), "typing a 1 toggled Field Notes").toBe(before);
    await expect(page.locator("#probe-box")).toHaveValue("1");
    await page.evaluate(() => document.getElementById("probe-box")?.remove());

    // Shift+1 is "!", not the card.
    before = await state();
    await page.keyboard.press("Shift+Digit1");
    await page.waitForTimeout(300);
    expect(await state(), "Shift+1 toggled Field Notes").toBe(before);

    // A popover has the keyboard.
    const controls = toggle(page, "Flight controls");

    if ((await controls.getAttribute("aria-expanded")) !== "true") {
      await controls.click();
    }

    await page.getByRole("button", { name: "View pollinator" }).click();
    before = await state();
    await page.keyboard.press("1");
    await page.waitForTimeout(300);
    expect(await state(), "1 toggled Field Notes behind the preview").toBe(before);
  });
});
