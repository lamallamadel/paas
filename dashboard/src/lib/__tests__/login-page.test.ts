import { createElement } from "react";
import { renderToString } from "react-dom/server";
import { describe, expect, it } from "vitest";
import LoginPage from "@/app/login/page";

describe("login page", () => {
  it("sends a button that waits until it can react to a click", () => {
    // This HTML is what the visitor sees before the script of the page runs: a click would be lost.
    const button = renderToString(createElement(LoginPage)).match(/<button[^>]*>/)?.[0];
    expect(button).toMatch(/ disabled=""/);
  });
});
