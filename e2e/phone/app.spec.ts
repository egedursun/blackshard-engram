import { expect, test } from "@playwright/test";

test("the phone app renders without errors before it is paired", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/mobile.html");
  await expect(page.locator("#root > *").first()).toBeVisible();
  expect(errors).toEqual([]);
});
