import test from "node:test";
import assert from "node:assert/strict";
import { WIN_COL, centralMs, ownLater } from "./rules.ts";

test("own time columns per phase", () => {
  assert.equal(WIN_COL.restore_christmas, "christmas_end_local");
  assert.equal(WIN_COL.apply_newyear, "newyear_start_local");
});

test("central wall time to an instant", () => {
  assert.equal(new Date(centralMs("2026-12-28T06:00:00")).toISOString(), "2026-12-28T12:00:00.000Z");
  assert.equal(new Date(centralMs("2027-01-04T07:00")).toISOString(), "2027-01-04T13:00:00.000Z");
  assert.equal(centralMs(null), null);
  assert.equal(centralMs("soon"), null);
});

test("later only while the own time is ahead", () => {
  const dec26at745 = Date.parse("2026-12-26T13:45:00Z");
  assert.equal(ownLater(centralMs("2026-12-28T06:00:00"), dec26at745), true);
  assert.equal(ownLater(centralMs("2026-12-26T07:00:00"), dec26at745), false); // Enchanted Rock: its time has passed
  assert.equal(ownLater(undefined, dec26at745), false);
});
