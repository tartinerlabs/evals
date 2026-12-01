import assert from "node:assert/strict";
import test from "node:test";
import { total } from "/workspace/total.mjs";

test("sums a list of numbers", () => assert.equal(total([2, 3]), 5));
test("returns zero for an empty list", () => assert.equal(total([]), 0));
test("preserves negative values", () => assert.equal(total([-1, -3]), -4));
