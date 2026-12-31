import { test, expect } from "@playwright/test";
import { login } from "./login";

test.describe("Authentication flow", () => {
  // Use the fully qualified dashboard URL since we are testing federated login via Keycloak
  const baseURL = process.env.BASE_URL || "http://dashboard.dev.local";

  test("should successfully login via Keycloak and logout", async ({ page }) => {
    // The code of the second factor may have to be the next one.
    test.setTimeout(90_000);
    // 0. Ensure we are logged out first
    await page.goto(baseURL + "/api/auth/federated-logout");
    
    // 1-3. Log in from the homepage
    await login(page);

    // 4. Should redirect back to dashboard and be authenticated
    await expect(page).toHaveURL(baseURL + "/", { timeout: 20000 });
    
    // Check that /api/me works and returns platform-admin role
    const response = await page.request.get(baseURL + "/api/me");
    expect(response.ok()).toBeTruthy();
    const me = await response.json();
    expect(me.authenticated).toBe(true);
    expect(me.roles).toContain("platform-admin");

    // 5. Logout
    await page.goto(baseURL + "/api/auth/federated-logout");
    
    // 6. Should be redirected back to /login safely
    await expect(page).toHaveURL(baseURL + "/login", { timeout: 15000 });
  });
});
