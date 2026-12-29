import { execFileSync } from "node:child_process";
import { expect, test } from "@playwright/test";
import { login } from "./login";

// Runs against a real cluster: KUBECONFIG must point to a throwaway one.
const project = "e2e";
const namespace = `project-${project}`;
const kubectl = (...args: string[]) => execFileSync("kubectl", ["-n", namespace, ...args], { encoding: "utf8" });

const deployments = () => {
  try {
    return kubectl("get", "deployments", "-o", "jsonpath={range .items[*]}{.metadata.name}={.status.readyReplicas} {end}").trim();
  } catch {
    return "";
  }
};

test("deleting an app leaves the other apps of the project running", async ({ page }) => {
  test.setTimeout(300_000);
  await login(page);

  const created = await page.request.post("/api/projects", { data: { name: project } });
  expect(created.ok(), await created.text()).toBe(true);
  await expect
    .poll(async () => JSON.stringify(await (await page.request.get("/api/projects")).json()), { timeout: 60_000 })
    .toContain(`"${project}"`);

  for (const name of ["e2e-one", "e2e-two"]) {
    const response = await page.request.post(`/api/projects/${project}/apps`, {
      data: { name, image: "nginxinc/nginx-unprivileged:1.27-alpine", port: 8080, deploy: true },
    });
    expect((await response.json()).success, await response.text()).toBe(true);
    await expect.poll(deployments, { timeout: 120_000 }).toContain(`${name}=1`);
  }

  const uid = kubectl("get", "namespace", namespace, "-o", "jsonpath={.metadata.uid}");
  const deleted = await page.request.delete("/api/apps/e2e-one", { data: { confirmName: "e2e-one" } });
  expect(deleted.ok(), await deleted.text()).toBe(true);
  await expect.poll(deployments, { timeout: 90_000 }).toBe("e2e-two=1");
  expect(kubectl("get", "namespace", namespace, "-o", "jsonpath={.metadata.uid}")).toBe(uid);

  // Still reachable through Traefik and the network policies.
  const base = process.env.BASE_URL ?? "";
  const status = execFileSync("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", "-H", "Host: e2e-two.dev.local", base], { encoding: "utf8" });
  expect(status).toBe("200");
});
