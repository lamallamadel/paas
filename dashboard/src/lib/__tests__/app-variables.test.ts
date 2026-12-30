import { describe, expect, it } from "vitest";
import { appVariables } from "../app-variables";

describe("appVariables", () => {
  it("lists the configuration of the app next to its own variables", () => {
    const secretKeyRef = { name: "db", key: "password" };
    expect(
      appVariables({
        env: [{ name: "MODE", value: "live" }, { name: "PASSWORD", valueFrom: { secretKeyRef } }],
        configMapData: { PORT: "3000", MODE: "default" },
      })
    ).toEqual([
      // Kubernetes gives the variables of the container priority over its configuration.
      { name: "MODE", value: "live" },
      { name: "PASSWORD", valueFrom: { secretKeyRef } },
      { name: "PORT", value: "3000" },
    ]);
  });

  it("accepts an app without any variable", () => {
    expect(appVariables({ env: null, configMapData: undefined })).toEqual([]);
  });
});
