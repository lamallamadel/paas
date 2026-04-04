import { test, expect } from "@playwright/test";

test("GET /api/apps returns array", async ({ request }) => {
  const response = await request.get("/api/apps");
  expect(response.ok()).toBeTruthy();
  const body = await response.json();
  expect(Array.isArray(body)).toBeTruthy();
});

test("/apps page loads", async ({ page }) => {
  await page.goto("/apps");
  // Page should contain a heading or at least load without error
  await expect(page.locator("body")).toBeVisible();
});
