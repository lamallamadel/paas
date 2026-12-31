import { execFileSync } from "node:child_process";
import { createHmac } from "node:crypto";
import { expect, test } from "@playwright/test";
import { login, loginAs } from "./login";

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
  const deleted = await page.request.delete("/api/apps/e2e-one", { data: { confirmName: "e2e-one", purge: true } });
  expect(deleted.ok(), await deleted.text()).toBe(true);
  await expect.poll(deployments, { timeout: 90_000 }).toBe("e2e-two=1");
  expect(kubectl("get", "namespace", namespace, "-o", "jsonpath={.metadata.uid}")).toBe(uid);

  // Still reachable through Traefik and the network policies.
  const base = process.env.BASE_URL ?? "";
  const status = execFileSync("curl", ["-s", "-o", "/dev/null", "-w", "%{http_code}", "-H", "Host: e2e-two.dev.local", base], { encoding: "utf8" });
  expect(status).toBe("200");
});

// Uses the project and the app that the previous test leaves behind.
test("an app can use the dedicated database of its project", async ({ page }) => {
  test.setTimeout(300_000);
  await login(page);
  const contract = async () => (await page.request.get(`/api/projects/${project}/services/postgres`)).json();

  const added = await page.request.post(`/api/projects/${project}/services`, {
    data: { serviceType: "postgres", mode: "dedicated", options: ["--preset=small"] },
  });
  expect(added.ok(), await added.text()).toBe(true);
  await expect.poll(async () => (await contract()).mode, { timeout: 60_000 }).toBe("dedicated");

  const attached = await page.request.post(`/api/projects/${project}/services/postgres/attach`, { data: { appName: "e2e-two" } });
  expect(attached.ok(), await attached.text()).toBe(true);
  await expect.poll(async () => (await contract()).attachedApps, { timeout: 60_000 }).toEqual(["e2e-two"]);

  const deployed = await page.request.post(`/api/projects/${project}/deploy`, { data: {} });
  expect(deployed.ok(), await deployed.text()).toBe(true);
  const ready = () => {
    try {
      return kubectl("get", "statefulset", `${project}-postgres`, "-o", "jsonpath={.status.readyReplicas}");
    } catch {
      return "";
    }
  };
  await expect.poll(ready, { timeout: 150_000 }).toBe("1");
  kubectl("rollout", "status", "deployment/e2e-two", "--timeout=90s");
  // Deploying the project does not bring back the app that was deleted.
  expect(deployments()).toBe("e2e-two=1");

  // From the app: the address it received answers.
  kubectl("exec", "deployment/e2e-two", "--", "sh", "-c", 'nc -z -w 5 "$POSTGRES_HOST" "$POSTGRES_PORT" && test -n "$DATABASE_URL"');
  // Through the service: the generated password opens the database.
  const answer = kubectl("exec", `${project}-postgres-0`, "--", "sh", "-c", 'psql "$DATABASE_URL" -tAc "select 42"');
  expect(answer.trim()).toBe("42");
});

// Uses the app that the previous tests leave behind.
test("a secret typed in the dashboard reaches the app, and only the app", async ({ page }) => {
  test.setTimeout(240_000);
  await login(page);
  const value = () => kubectl("exec", "deployment/e2e-two", "--", "printenv", "E2E_TOKEN").trim();
  const settings = `/projects/${project}/apps/e2e-two/settings`;

  await page.goto(settings);
  await page.getByRole("button", { name: "Ajouter un secret" }).click();
  await page.getByLabel("Nom de la variable").fill("E2E_TOKEN");
  await page.getByLabel("Valeur", { exact: true }).fill("first-value");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await page.getByRole("button", { name: "Déployer maintenant" }).click();
  const read = () => {
    try {
      return value();
    } catch {
      return "";
    }
  };
  await expect.poll(read, { timeout: 90_000 }).toBe("first-value");

  // A new value replaces the pods, although nothing else changed.
  const replaced = await page.request.put("/api/apps/e2e-two/secrets", { data: { variable: "E2E_TOKEN", value: "second-value" } });
  expect(replaced.ok(), await replaced.text()).toBe(true);
  const deployed = await page.request.post("/api/apps/e2e-two/deploy");
  expect(deployed.ok(), await deployed.text()).toBe(true);
  await expect.poll(read, { timeout: 90_000 }).toBe("second-value");

  const shown = await (await page.request.get("/api/apps/e2e-two")).text();
  expect(shown).toContain("E2E_TOKEN");
  expect(shown).not.toContain("second-value");

  // Its other settings, from the same page.
  await page.goto(settings);
  await page.getByRole("button", { name: "Modifier", exact: true }).click();
  await page.getByLabel("Instances").fill("2");
  await page.getByLabel("Adresse").fill("e2e-moved.dev.local");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await page.getByRole("button", { name: "Déployer maintenant" }).waitFor();
  await page.getByRole("button", { name: "Ajouter une variable" }).click();
  await page.getByLabel("Nom de la variable").fill("E2E_MODE");
  await page.getByLabel("Valeur", { exact: true }).fill("moved");
  await page.getByRole("button", { name: "Enregistrer" }).click();
  await expect(page.locator("code", { hasText: "E2E_MODE" })).toBeVisible();
  await page.getByRole("button", { name: "Déployer maintenant" }).click();
  const live = () => {
    try {
      return [
        kubectl("get", "deployment/e2e-two", "-o", "jsonpath={.status.readyReplicas}"),
        kubectl("get", "ingress/e2e-two", "-o", "jsonpath={.spec.rules[*].host}"),
        kubectl("exec", "deployment/e2e-two", "--", "printenv", "E2E_MODE").trim(),
      ];
    } catch {
      return [];
    }
  };
  await expect.poll(live, { timeout: 90_000 }).toEqual(["2", "e2e-moved.dev.local", "moved"]);
});

// Uses the project and the app that the previous tests leave behind.
test("a deployment that does not start fails with its cause, and a past version can be restored", async ({ page }) => {
  test.setTimeout(300_000);
  await login(page);
  const operations = async () => (await (await page.request.get("/api/operations?limit=20")).json()).operations;

  const broken = await page.request.post(`/api/projects/${project}/apps`, {
    data: { name: "e2e-broken", image: "nginxinc/nginx-unprivileged:does-not-exist", port: 8080, deploy: true },
  });
  expect((await broken.json()).success, await broken.text()).toBe(true);
  const failed = async () =>
    (await operations()).find(
      (item: { type: string; status: string; target: { name: string } }) =>
        item.type === "app.deploy" && item.target.name === "e2e-broken" && item.status === "failed"
    )?.result?.failure?.reason;
  await expect.poll(failed, { timeout: 120_000 }).toBe("image");

  // Version 1 of this app is from before its database was attached.
  const env = () => kubectl("get", "deployment", "e2e-two", "-o", "jsonpath={.spec.template.spec.containers[0].envFrom}");
  const revisions = async () => (await (await page.request.get("/api/apps/e2e-two/revisions")).json()).revisions;
  expect(env()).toContain("e2e-db-credentials");
  await expect.poll(async () => (await revisions()).length, { timeout: 60_000 }).toBeGreaterThanOrEqual(2);
  const [first] = (await revisions()).slice(-1);
  expect(first.image).toContain("@sha256:");

  const restored = await page.request.post("/api/apps/e2e-two/rollback", { data: { revision: first.revision } });
  expect(restored.ok(), await restored.text()).toBe(true);
  await expect.poll(async () => (await revisions())[0].restoredFrom, { timeout: 120_000 }).toBe(first.revision);
  expect(env()).not.toContain("e2e-db-credentials");
  expect(kubectl("get", "deployment", "e2e-two", "-o", "jsonpath={.spec.template.spec.containers[0].image}")).toBe(first.image);
});

// Uses the app that the previous tests leave behind.
test("a signed call from a CI deploys a new image, once", async ({ page, request }) => {
  test.setTimeout(240_000);
  await login(page);
  const image = () => kubectl("get", "deployment", "e2e-two", "-o", "jsonpath={.spec.template.spec.containers[0].image}");
  const digest = image().split("@")[1];
  const announced = `nginxinc/nginx-unprivileged@${digest}`;

  const opened = await page.request.post("/api/apps/e2e-two/hook");
  expect(opened.status(), await opened.text()).toBe(201);
  const { secret } = await opened.json();

  // `request` has no session: this is what a CI sends from the Internet.
  const at = String(Math.floor(Date.now() / 1000));
  const data = Buffer.from(JSON.stringify({ image: announced }));
  const call = (key: string) =>
    request.post("/api/hooks/apps/e2e-two", {
      data,
      headers: {
        "Content-Type": "application/json",
        "X-Paas-Timestamp": at,
        "X-Paas-Signature": `sha256=${createHmac("sha256", key).update(`${at}.`).update(data).digest("hex")}`,
      },
    });
  expect((await call("wrong")).status()).toBe(401);
  const accepted = await call(secret);
  expect(accepted.status(), await accepted.text()).toBe(202);
  expect((await call(secret)).status()).toBe(409);

  const { operationId } = await accepted.json();
  const operation = async () =>
    (await (await page.request.get("/api/operations?limit=20")).json()).operations.find(
      (item: { operationId: string }) => item.operationId === operationId
    );
  await expect.poll(async () => (await operation())?.status, { timeout: 120_000 }).toBe("succeeded");
  expect((await operation()).type).toBe("app.release");
  expect(image()).toBe(announced);
});

// Uses the project and the app that the previous tests leave behind. The keys are fake: nothing reaches a provider.
test("a project receives a prepared bucket, and its app the keys", async ({ page }) => {
  test.setTimeout(300_000);
  await login(page);
  const platform = (...args: string[]) => execFileSync("kubectl", ["-n", "platform-dashboard", ...args], { encoding: "utf8" });
  const pool = Object.fromEntries(
    ["files-01", "files-02"].map((name) => [name, { access_key_id: `id-${name}`, secret_access_key: `key-${name}` }])
  );
  platform("create", "secret", "generic", "paas-files-pool", `--from-literal=pool.json=${JSON.stringify(pool)}`);
  platform("rollout", "restart", "deployment/paas-control-plane-operations-worker");
  platform("rollout", "status", "deployment/paas-control-plane-operations-worker", "--timeout=120s");

  const service = async () => (await page.request.get(`/api/projects/${project}/services/s3`)).json();
  const added = await page.request.post(`/api/projects/${project}/services`, { data: { serviceType: "s3", mode: "shared" } });
  expect(added.ok(), await added.text()).toBe(true);
  await expect.poll(async () => (await service()).connection?.bucket, { timeout: 60_000 }).toBe("files-01");
  const attached = await page.request.post(`/api/projects/${project}/services/s3/attach`, { data: { appName: "e2e-two" } });
  expect(attached.ok(), await attached.text()).toBe(true);
  await expect.poll(async () => (await service()).attachedApps, { timeout: 60_000 }).toEqual(["e2e-two"]);

  const deployed = await page.request.post(`/api/projects/${project}/deploy`, { data: {} });
  expect(deployed.ok(), await deployed.text()).toBe(true);
  const received = () => {
    try {
      return kubectl("exec", "deployment/e2e-two", "--", "sh", "-c", 'echo "$S3_BUCKET $S3_ACCESS_KEY $S3_SECRET_KEY"').trim();
    } catch {
      return "";
    }
  };
  await expect.poll(received, { timeout: 120_000 }).toBe("files-01 id-files-01 key-files-01");

  const read = "import urllib.request as r; print(r.urlopen('http://127.0.0.1:8787/metrics').read().decode())";
  expect(platform("exec", "deployment/paas-control-plane", "--", "python3", "-c", read)).toContain("paas_free_buckets 1");
});

// Uses the project and the app that the first tests leave behind.
test("each person only reaches the projects they are a member of", async ({ page, browser }) => {
  test.setTimeout(240_000);
  await login(page);
  const operator = await (await browser.newContext()).newPage();
  const viewer = await (await browser.newContext()).newPage();
  await Promise.all([loginAs(operator, "operator"), loginAs(viewer, "viewer")]);
  const projects = async (person: typeof page) =>
    ((await (await person.request.get("/api/projects")).json()).items as { projectName: string }[]).map((p) => p.projectName);

  // Whoever creates a project owns it, and sees nothing else.
  expect(await projects(operator)).toEqual([]);
  const created = await operator.request.post("/api/projects", { data: { name: "e2e-own" } });
  expect(created.ok(), await created.text()).toBe(true);
  await expect.poll(() => projects(operator), { timeout: 60_000 }).toEqual(["e2e-own"]);
  for (const url of [`/api/projects/${project}`, "/api/apps/e2e-two", "/api/apps/e2e-two/logs-search"]) {
    expect([403, 404], url).toContain((await operator.request.get(url)).status());
  }
  expect((await operator.request.post("/api/apps/e2e-two/restart")).status()).toBe(404);

  // Added by the administrator, on the screen.
  expect(await projects(viewer)).toEqual([]);
  await page.goto(`/projects/${project}/members`);
  await page.getByLabel("Nom d’utilisateur").fill("paas-viewer");
  await page.getByLabel("Rôle", { exact: true }).selectOption("reader");
  await page.getByRole("button", { name: "Ajouter" }).click();
  await expect(page.getByRole("list", { name: "Membres" })).toContainText("paas-viewer");
  expect(await projects(viewer)).toEqual([project]);
  expect((await viewer.request.get("/api/apps/e2e-two")).status()).toBe(200);
  expect((await viewer.request.post("/api/apps/e2e-two/restart")).status()).toBe(403);

  await page.getByLabel("Rôle de paas-viewer").selectOption("developer");
  await expect.poll(async () => (await viewer.request.post("/api/apps/e2e-two/restart")).status(), { timeout: 20_000 }).toBe(202);

  await page.getByRole("button", { name: "Retirer paas-viewer" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Retirer" }).click();
  // Whoever created the project stays its owner.
  const members = page.getByRole("list", { name: "Membres" });
  await expect(members).not.toContainText("paas-viewer");
  await expect(members).toContainText("paas-admin");
  expect((await viewer.request.get("/api/apps/e2e-two")).status()).toBe(404);
});
