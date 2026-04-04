import { test, expect } from "@playwright/test";

test("GET /api/apps/:name returns app info or 404", async ({ request }) => {
  // Use a known test app name — may 404 if no contracts exist
  const response = await request.get("/api/apps/project-pilot");
  expect([200, 400, 404]).toContain(response.status());

  if (response.ok()) {
    const body = await response.json();
    expect(body).toHaveProperty("name");
    expect(body).toHaveProperty("namespace");
  }
});

test("app detail page loads without crash", async ({ page }) => {
  await page.goto("/apps/project-pilot");
  await expect(page.locator("body")).toBeVisible();
});
