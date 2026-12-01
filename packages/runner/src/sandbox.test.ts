import { expect, test } from "vitest";
import { sandboxImage } from "./sandbox.ts";

test("Sandbox images must be pinned by digest", () => {
  const digest = `sha256:${"a".repeat(64)}`;
  expect(sandboxImage(`my-harness@${digest}`)).toBe(`my-harness@${digest}`);
  expect(() => sandboxImage("my-harness:1")).toThrow("Pin Sandbox image");
  expect(() => sandboxImage("my-harness")).toThrow("Pin Sandbox image");
});
