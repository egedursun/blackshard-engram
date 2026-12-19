import { expect, test } from "@playwright/test";

test("the preview opens on the profile picker with the sample profiles", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?lang=en");
  await expect(page.getByText("Elif Aksoy").first()).toBeVisible();
  await expect(page.getByText("Ahmet Aksoy").first()).toBeVisible();
  expect(errors).toEqual([]);
});

test("a signed-in preview reaches the overview page", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  await page.goto("/?user&page=overview&lang=en");
  const nav = page.getByRole("navigation", { name: "Main navigation" });
  await expect(nav).toBeVisible();
  await expect(nav.getByRole("button", { name: "Overview" })).toBeVisible();
  expect(errors).toEqual([]);
});
