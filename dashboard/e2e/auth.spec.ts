import { test, expect } from "@playwright/test";

test.describe("Authentication flow", () => {
  // Use the fully qualified dashboard URL since we are testing federated login via Keycloak
  const baseURL = process.env.BASE_URL || "http://dashboard.dev.local";

  test("should successfully login via Keycloak and logout", async ({ page }) => {
    // 1. Go to homepage, should redirect to /login
    await page.goto(baseURL + "/");
    await expect(page).toHaveURL(/.*\/login/);

    // 2. Click login button, should redirect to Keycloak
    await page.click("text=Login with Keycloak");
    await expect(page).toHaveURL(/.*\/realms\/paas\/protocol\/openid-connect\/auth/);

    // 3. Fill in Keycloak login form
    // The credentials match the test users from render-realm-json.py
    await page.fill('input[name="username"]', "paas-admin");
    await page.fill('input[name="password"]', "admin"); // Assuming admin password for test
    await page.click('input[type="submit"]');

    // 4. Should redirect back to dashboard and be authenticated
    await expect(page).toHaveURL(baseURL + "/");
    
    // Check that /api/me works and returns platform-admin role
    const response = await page.request.get(baseURL + "/api/me");
    expect(response.ok()).toBeTruthy();
    const me = await response.json();
    expect(me.authenticated).toBe(true);
    expect(me.roles).toContain("platform-admin");

    // 5. Logout
    await page.goto(baseURL + "/api/auth/federated-logout");
    
    // 6. Should be redirected back to /login safely without Keycloak error
    await expect(page).toHaveURL(baseURL + "/login");

    // 7. Login again should succeed and not be stuck in old session
    await page.click("text=Login with Keycloak");
    await expect(page).toHaveURL(/.*\/realms\/paas\/protocol\/openid-connect\/auth/);
  });
});
