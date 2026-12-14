import test from "node:test";
import assert from "node:assert/strict";
import { createPlayOnlineRematchClock, resolvePlayOnlineClock } from "../src/utils/playOnlineClock.js";

test("a missing clock snapshot resolves a zero-minute room as unlimited", () => {
  const clock = resolvePlayOnlineClock(null, { clockMode: "minutes", clockMinutes: 0 });

  assert.equal(clock.clockMode, "unlimited");
  assert.equal(clock.whiteMs, 0);
  assert.equal(clock.blackMs, 0);
});

test("unlimited room configuration overrides stale timed clock data", () => {
  const clock = resolvePlayOnlineClock(
    { clockMode: "minutes", minutes: 5, whiteMs: 240000, blackMs: 300000, status: "running" },
    { clockMode: "unlimited", clockMinutes: 0 },
  );

  assert.equal(clock.clockMode, "unlimited");
  assert.equal(clock.whiteMs, 0);
  assert.equal(clock.blackMs, 0);
  assert.equal(clock.status, "running");
});

test("missing timed clock data initializes both players from room configuration", () => {
  const clock = resolvePlayOnlineClock(null, { clockMode: "minutes", minutes: 10 });

  assert.equal(clock.clockMode, "minutes");
  assert.equal(clock.whiteMs, 600000);
  assert.equal(clock.blackMs, 600000);
});

test("rematch restores configured time and unlimited rooms stay unlimited", () => {
  const timedRematch = createPlayOnlineRematchClock(
    { minutes: 5, whiteMs: 45000, blackMs: 30000, revision: 8 },
    { clockMode: "minutes", clockMinutes: 3 },
  );
  const unlimitedRematch = createPlayOnlineRematchClock(
    { minutes: 5, whiteMs: 45000, blackMs: 30000, revision: 8 },
    { clockMode: "minutes", clockMinutes: 0 },
  );

  assert.equal(timedRematch.whiteMs, 180000);
  assert.equal(timedRematch.blackMs, 180000);
  assert.equal(timedRematch.status, "ready");
  assert.equal(timedRematch.revision, 9);
  assert.equal(unlimitedRematch.clockMode, "unlimited");
  assert.equal(unlimitedRematch.whiteMs, 0);
  assert.equal(unlimitedRematch.blackMs, 0);
});
