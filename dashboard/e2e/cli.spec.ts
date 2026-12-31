import { execFileSync, spawn } from "node:child_process";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { expect, test } from "@playwright/test";
import { loginAs } from "./login";

// The CLI gets no kubeconfig and no script: only the address of the platform.
const paas = join(process.cwd(), "../cli/paas");
const address = process.env.BASE_URL ?? "";
const env = { PATH: "/nowhere", PAAS_HOME: mkdtempSync(join(tmpdir(), "paas-cli-")) } as unknown as NodeJS.ProcessEnv;
const run = (...args: string[]) => execFileSync(paas, args, { env, encoding: "utf8", timeout: 180_000 });
const refused = (...args: string[]) => {
  try {
    run(...args);
  } catch (error) {
    return String((error as { stderr?: string }).stderr);
  }
  throw new Error(`paas ${args.join(" ")} must fail`);
};

test("the CLI works with the account of the person only", async ({ page }) => {
  test.setTimeout(300_000);
  await loginAs(page, "operator");
  const project = await page.request.post("/api/projects", { data: { name: "e2e-cli" } });
  expect(project.ok(), await project.text()).toBe(true);
  await expect
    .poll(async () => JSON.stringify(await (await page.request.get("/api/projects")).json()), { timeout: 60_000 })
    .toContain('"e2e-cli"');
  const app = await page.request.post("/api/projects/e2e-cli/apps", {
    data: { name: "e2e-term", image: "nginxinc/nginx-unprivileged:1.27-alpine", port: 8080, deploy: false },
  });
  expect(app.ok(), await app.text()).toBe(true);

  const login = spawn(paas, ["login", address], { env });
  let output = "";
  login.stdout.on("data", (data) => (output += data));
  login.stderr.on("data", (data) => (output += data));
  const ended = new Promise((resolve) => login.on("exit", resolve));
  await expect.poll(() => output, { timeout: 20_000 }).toMatch(/https?:\/\/\S+user_code=\S+/);
  await page.goto(/https?:\/\/\S+user_code=\S+/.exec(output)![0]);
  // Already signed in: Keycloak still asks the person to accept this terminal.
  await page.locator('[name="accept"]').click();
  expect(await ended, output).toBe(0);

  await expect.poll(() => run("ps"), { timeout: 60_000 }).toContain("e2e-term");
  expect(run("ps")).toMatch(/^NAME +NAMESPACE +READY/);
  // Belongs to paas-admin: neither listed nor reachable.
  expect(run("ps")).not.toContain("e2e-two");
  expect(refused("status", "e2e-two")).toContain("not found");

  expect(run("deploy", "e2e-term")).toContain("Done.");
  expect(run("status", "e2e-term")).toContain("1/1");
  expect(run("restart", "e2e-term")).toContain("Done.");
  expect(run("destroy", "e2e-term", "--confirm", "e2e-term", "--purge")).toContain("Done.");

  run("logout");
  expect(run("auth:status")).not.toContain("oidc");
});
