import { describe, expect, it } from "vitest";

import { draftErrors, emptyDraft, sourceReady } from "@/lib/app-draft";
import { splitDiff } from "@/lib/diff";
import { extractOperationSummary } from "@/lib/operation-result";

describe("splitDiff", () => {
  const diff = [
    "diff -u -N /tmp/LIVE-1/apps.v1.Deployment.project-acme.portal /tmp/MERGED-2/apps.v1.Deployment.project-acme.portal",
    "--- /tmp/LIVE-1/apps.v1.Deployment.project-acme.portal\t2026-12-26 18:00:00",
    "+++ /tmp/MERGED-2/apps.v1.Deployment.project-acme.portal\t2026-12-26 18:00:00",
    "@@ -6,7 +6,7 @@",
    "   name: portal",
    "-  replicas: 1",
    "+  replicas: 2",
    "---- a removed line that starts with dashes",
    "diff -u -N /tmp/LIVE-1/v1.Service.project-acme.portal /tmp/MERGED-2/v1.Service.project-acme.portal",
    "--- /tmp/LIVE-1/v1.Service.project-acme.portal\t2026-12-26 18:00:00",
    "+++ /tmp/MERGED-2/v1.Service.project-acme.portal\t2026-12-26 18:00:00",
    "@@ -0,0 +1,1 @@",
    "+kind: Service",
  ].join("\n");

  it("groups the lines by Kubernetes resource", () => {
    const parts = splitDiff(diff);
    expect(parts.map((part) => part.title)).toEqual(["Deployment portal", "Service portal"]);
    expect(parts[0].lines).toEqual([
      { kind: "place", text: "@@ -6,7 +6,7 @@" },
      { kind: "same", text: "  name: portal" },
      { kind: "removed", text: "  replicas: 1" },
      { kind: "added", text: "  replicas: 2" },
      { kind: "removed", text: "--- a removed line that starts with dashes" },
    ]);
  });

  it("keeps text it does not recognise", () => {
    expect(splitDiff("error: something")).toEqual([
      { title: "Sortie", lines: [{ kind: "same", text: "error: something" }] },
    ]);
    expect(splitDiff("")).toEqual([]);
  });
});

describe("app draft", () => {
  const draft = { ...emptyDraft, name: "api", image: "ghcr.io/acme/api:1.0" };

  it("accepts a simple app", () => {
    expect(draftErrors(draft)).toEqual({});
    expect(sourceReady(draft)).toBe(true);
  });

  it("does not suggest an image the user did not choose", () => {
    expect(sourceReady({ ...emptyDraft, name: "api" })).toBe(false);
  });

  it("needs a repository and a registry for git", () => {
    const git = { ...draft, sourceType: "git" as const, repo: "https://github.com/acme/api" };
    expect(sourceReady(git)).toBe(false);
    expect(sourceReady({ ...git, registry: "ghcr.io/acme" })).toBe(true);
  });

  it("refuses values Kubernetes would refuse", () => {
    const errors = draftErrors({
      ...draft, name: "Mon App", port: "70000", replicas: "0", cpuLimit: "beaucoup", memoryLimit: "512 Mo",
    });
    expect(Object.keys(errors).sort()).toEqual(["cpuLimit", "memoryLimit", "name", "port", "replicas"]);
  });

  it("refuses a request above its limit", () => {
    expect(draftErrors({ ...draft, memoryRequest: "1Gi", memoryLimit: "512Mi" })).toHaveProperty("memoryRequest");
    expect(draftErrors({ ...draft, cpuRequest: "500m", cpuLimit: "0.5" })).toEqual({});
  });
});

describe("failed operations", () => {
  it("show the end of their output when they carry no error", () => {
    const summary = extractOperationSummary({
      operationId: "op1", status: "failed", error: null,
      result: { success: false, output: "a\nb\nc\nThe connection to the server was refused" },
    });
    expect(summary?.error).toBe("b\nc\nThe connection to the server was refused");
  });

  it("explain why the pods did not start", () => {
    const cause = (failure: object) =>
      extractOperationSummary({
        operationId: "op1", status: "failed", error: "web: raw text",
        result: { success: false, output: "applied", failure: { workload: "web", detail: "", exitCode: null, ...failure } },
      })?.error;
    expect(cause({ reason: "image", detail: "pull access denied" })).toBe(
      "web : l’image est introuvable ou son accès est refusé. pull access denied"
    );
    expect(cause({ reason: "crash", exitCode: 137, detail: "OOMKilled" })).toBe(
      "web : l’application s’arrête après son démarrage (code 137, mémoire insuffisante). Ses logs en disent plus."
    );
    expect(cause({ reason: "crash", exitCode: 1 })).toContain("(code 1)");
    expect(cause({ reason: "unheard-of" })).toBe("web: raw text");
  });

  it("do not present the output of a success as an error", () => {
    expect(
      extractOperationSummary({ operationId: "op1", status: "succeeded", result: { output: "applied" } })?.error
    ).toBeUndefined();
  });
});
