import { expect, type Page } from "@playwright/test";

/** Log in through Keycloak as paas-admin. The password never belongs in the repository. */
export async function login(page: Page) {
  const password = process.env.PAAS_ADMIN_PASSWORD;
  if (!password) throw new Error("PAAS_ADMIN_PASSWORD is required");

  await page.goto("/");
  await expect(page).toHaveURL(/.*\/login/);
  await page.getByRole("button", { name: "Se connecter" }).click();
  await expect(page).toHaveURL(/.*\/realms\/paas\/protocol\/openid-connect\/auth/);
  await page.fill("#username", "paas-admin");
  await page.fill("#password", password);
  await page.click("#kc-login");
  // The session only exists once Keycloak has sent the browser back.
  await expect(page).toHaveURL((url) => url.pathname === "/", { timeout: 20_000 });
}
