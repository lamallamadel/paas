import { describe, expect, it } from "vitest";
import { computePriority } from "../priority-engine";

describe("computePriority", () => {
  it("puts failures first, then what is unknown, and what works last", () => {
    const names = computePriority([
      { name: "a", status: "ok" },
      { name: "b", status: "unknown" },
      { name: "c", status: "warn" },
      { name: "d", status: "error" },
    ]).map(({ name }) => name);
    expect(names).toEqual(["d", "c", "b", "a"]);
  });
});
