import { createHmac } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, type Page } from "@playwright/test";

// The second factor of paas-admin is set up at the first login. Kept for the next ones,
// it also proves that deploying again does not erase it.
const DEVICE = process.env.PAAS_E2E_DEVICE ?? join(tmpdir(), "paas-e2e-device.json");
const PERIOD = 30;

type Device = { key: string; lastPeriod: number };

function code(key: string, period: number): string {
  const bits = [...key.replace(/\s/g, "").toUpperCase()]
    .map((char) => "ABCDEFGHIJKLMNOPQRSTUVWXYZ234567".indexOf(char).toString(2).padStart(5, "0"))
    .join("");
  const secret = Buffer.from((bits.match(/.{8}/g) ?? []).map((byte) => parseInt(byte, 2)));
  const counter = Buffer.alloc(8);
  counter.writeBigUInt64BE(BigInt(period));
  const digest = createHmac("sha1", secret).update(counter).digest();
  const value = digest.readUInt32BE(digest[19] & 15) & 0x7fffffff;
  return String(value % 1_000_000).padStart(6, "0");
}

/** Keycloak accepts each code once: wait for the next one when it has been used. */
async function nextCode(page: Page, device: Device): Promise<string> {
  while (Math.floor(Date.now() / 1000 / PERIOD) <= device.lastPeriod) await page.waitForTimeout(500);
  device.lastPeriod = Math.floor(Date.now() / 1000 / PERIOD);
  writeFileSync(DEVICE, JSON.stringify(device), { mode: 0o600 });
  return code(device.key, device.lastPeriod);
}

/** Log in with an account that needs no second factor. */
export async function loginAs(page: Page, account: "operator" | "viewer") {
  const password = process.env[`PAAS_${account.toUpperCase()}_PASSWORD`];
  if (!password) throw new Error(`PAAS_${account.toUpperCase()}_PASSWORD is required`);
  await page.goto("/login");
  await page.getByRole("button", { name: "Se connecter" }).click();
  await page.fill("#username", `paas-${account}`);
  await page.fill("#password", password);
  await page.click("#kc-login");
  await expect(page).toHaveURL((url) => url.pathname === "/", { timeout: 20_000 });
}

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

  // The password alone never opens the session of an administrator.
  await expect(page.locator("#otp, #totp")).toBeVisible({ timeout: 15_000 });
  if (existsSync(DEVICE)) {
    await page.fill("#otp", await nextCode(page, JSON.parse(readFileSync(DEVICE, "utf8"))));
    await page.click("#kc-login");
  } else {
    const key = (await page.locator("#kc-totp-secret-key").textContent({ timeout: 10_000 })) ?? "";
    await page.fill("#totp", await nextCode(page, { key, lastPeriod: 0 }));
    await page.click("#saveTOTPBtn");
  }
  // The session only exists once Keycloak has sent the browser back.
  await expect(page).toHaveURL((url) => url.pathname === "/", { timeout: 20_000 });
}
