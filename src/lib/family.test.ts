import assert from "node:assert/strict";
import { test } from "node:test";
import { remainingBudget } from "./family";

test("remaining budget goes negative when spending exceeds the budget", () => {
  assert.equal(remainingBudget(1000, 1200), -200);
});