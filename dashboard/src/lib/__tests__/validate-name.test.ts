import { describe, it, expect } from "vitest";
import { invalidAppNameResponse } from "../validate-name";

describe("invalidAppNameResponse", () => {
  it("returns null for a valid app name", () => {
    expect(invalidAppNameResponse("my-app")).toBeNull();
  });

  it("returns null for a single character name", () => {
    expect(invalidAppNameResponse("a")).toBeNull();
  });

  it("returns null for numeric name", () => {
    expect(invalidAppNameResponse("app123")).toBeNull();
  });

  it("rejects empty string", () => {
    const response = invalidAppNameResponse("");
    expect(response).not.toBeNull();
  });

  it("rejects uppercase letters", () => {
    const response = invalidAppNameResponse("MyApp");
    expect(response).not.toBeNull();
  });

  it("rejects names starting with a dash", () => {
    const response = invalidAppNameResponse("-my-app");
    expect(response).not.toBeNull();
  });

  it("rejects names ending with a dash", () => {
    const response = invalidAppNameResponse("my-app-");
    expect(response).not.toBeNull();
  });

  it("rejects names with underscores", () => {
    const response = invalidAppNameResponse("my_app");
    expect(response).not.toBeNull();
  });

  it("rejects names longer than 63 characters", () => {
    const long = "a" + "b".repeat(62) + "c";
    const response = invalidAppNameResponse(long);
    expect(response).not.toBeNull();
  });

  it("accepts max-length valid name (63 chars)", () => {
    const name = "a" + "b".repeat(61) + "c";
    expect(name.length).toBe(63);
    expect(invalidAppNameResponse(name)).toBeNull();
  });
});
