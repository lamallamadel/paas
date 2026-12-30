import { describe, expect, it } from "vitest";
import { extractOperationSummary } from "../operation-result";
import { buildConnection, problemTexts, suggestionText } from "../service-connections";
import type { ServiceConnection } from "../types";

const service = (changes: Partial<ServiceConnection>): ServiceConnection => ({
  service: "postgres",
  available: true,
  connected: false,
  values: ["url", "host"],
  variables: [],
  problems: [],
  hints: [],
  inLogs: false,
  suggested: false,
  proposal: [],
  ...changes,
});

describe("what an app is told about its services", () => {
  it("explains each kind of problem once", () => {
    const texts = problemTexts([
      { service: "postgres", reason: "value", variable: "DB_HOST" },
      { service: "postgres", reason: "value", variable: "DB_PASSWORD" },
      { service: "redis", reason: "service" },
      { service: "postgres", reason: "custom", variable: "PGSSLMODE" },
    ]);
    expect(texts).toHaveLength(3);
    expect(texts[0]).toContain("DB_HOST, DB_PASSWORD");
    expect(texts[0]).toContain("Déployez le projet");
    expect(texts[1]).toContain("Redis");
    expect(texts[2]).toContain("PGSSLMODE");
  });

  it("says why a service is suggested", () => {
    const hints = [
      { variable: "PGHOST", provided: false },
      { variable: "PGPORT", provided: true },
    ];
    expect(suggestionText(service({ hints }))).toBe("PGHOST n’a pas de valeur.");
    expect(suggestionText(service({ inLogs: true }))).toContain("logs");
  });

  it("explains a refused deployment in the operation", () => {
    const operation = extractOperationSummary({
      operationId: "1",
      status: "failed",
      error: "api needs postgres",
      result: { requirements: [{ app: "api", service: "postgres", reason: "service" }] },
    });
    expect(operation?.error).toMatch(/^Déploiement refusé.*api.*PostgreSQL/);
  });
});

describe("connection form", () => {
  const row = (name: string, value: string, text = "") => ({ name, value, text });

  it("sends the names, and the values written by hand apart", () => {
    expect(buildConnection([row(" DB_HOST ", "host"), row("PGSSLMODE", "custom", "disable")], [])).toEqual({
      variables: { DB_HOST: "host", PGSSLMODE: "custom" },
      values: { PGSSLMODE: "disable" },
    });
  });

  it.each([
    ["a bad name", [row("DB-HOST", "host")], "DB-HOST"],
    ["an empty name", [row("", "host")], "nom"],
    ["the same name twice", [row("A", "host"), row("A", "url")], "deux fois"],
    ["an empty text", [row("A", "custom")], "valeur"],
    ["no variable", [], "variable"],
  ])("refuses %s", (_, rows, text) => {
    expect(buildConnection(rows, [])).toEqual({ error: expect.stringContaining(text) });
  });

  it("keeps a value that the app already has", () => {
    expect(buildConnection([row("A", "custom")], ["A"])).toEqual({ variables: { A: "custom" }, values: {} });
  });
});
