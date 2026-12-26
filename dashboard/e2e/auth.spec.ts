import { test, expect } from "@playwright/test";

test.describe("Authentication flow", () => {
  // Use the fully qualified dashboard URL since we are testing federated login via Keycloak
  const baseURL = process.env.BASE_URL || "http://dashboard.dev.local";

  test.use({
    bypassCSP: true,
  });

  test("should successfully login via Keycloak and logout", async ({ page }) => {
    // 0. Ensure we are logged out first
    await page.goto(baseURL + "/api/auth/federated-logout");
    
    // 1. Go to homepage, should redirect to /login
    await page.goto(baseURL + "/");
    await expect(page).toHaveURL(/.*\/login/);

    // 2. Click login button, should redirect to Keycloak
    await page.getByRole("button", { name: "Se connecter" }).click();
    await expect(page).toHaveURL(/.*\/realms\/paas\/protocol\/openid-connect\/auth/);

    // 3. Handle Keycloak Login
    await page.waitForSelector('#username');
    await page.type('#username', "paas-admin");
    await page.type('#password', "ChangeMe-PaaS-Admin-2026!");
    await page.click('#kc-login');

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
    
    // Keycloak might show a logout confirmation page
    if (page.url().includes("/protocol/openid-connect/logout")) {
        const confirmButton = page.locator('input[type="submit"], button#kc-logout, text=Logout, text=Déconnexion');
        if (await confirmButton.isVisible()) {
            await confirmButton.click();
        }
    }
    
    // 6. Should be redirected back to /login safely
    await expect(page).toHaveURL(baseURL + "/login", { timeout: 15000 });
  });
});
