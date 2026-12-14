import test from "node:test";
import assert from "node:assert/strict";
import { getPlayStrengthProfile } from "../src/engine/maia/handlers/playStrengthProfile.js";

const expectedTemperatures = [10, 8, 5, 1.3, 0.6, 1.5, 1, 0.8, 0.5, 0.25, 0];

test("Play Maia profile uses the approved Level 3 and 4 settings and preserves other levels", () => {
  for (let level = 0; level <= 10; level += 1) {
    assert.deepEqual(getPlayStrengthProfile(level), {
      level,
      eloSelf: 1100 + level * 100,
      eloOppo: 1100 + level * 100,
      temperature: expectedTemperatures[level],
      minP: 0.01,
    });
  }
});

test("Play Maia strength levels are clamped to the supported range", () => {
  assert.equal(getPlayStrengthProfile(-8).level, 0);
  assert.equal(getPlayStrengthProfile(18).level, 10);
  assert.equal(getPlayStrengthProfile("invalid").level, 10);
});
