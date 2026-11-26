import assert from "node:assert/strict";
import test from "node:test";
import { ENGINE_ARROW_BRUSHES } from "../src/constants/engineArrows.js";
import { buildEngineArrows, combineEngineArrows, loadUciLine } from "../src/utils/engineArrows.js";

const START_FEN = "rnbqkbnr/pppppppp/8/8/4P3/5N2/PPPP1PPP/RNBQKB1R b KQkq - 1 1";
const REPLAY_PV = "b8c6 d2d4 e7e5 d4e5 g8f6";
const PRIMARY_PV = "e2e4 e7e6 d2d4 d7d5 b1c3 d5e4 c3e4 g8f6 e4f6";
const INITIAL_FEN = "rnbqkbnr/pppppppp/8/8/8/8/PPPPPPPP/RNBQKBNR w KQkq - 0 1";

test("loadUciLine replays sequential legal plies", () => {
  assert.deepEqual(loadUciLine(START_FEN, REPLAY_PV), [
    { from: "b8", to: "c6" },
    { from: "d2", to: "d4" },
    { from: "e7", to: "e5" },
    { from: "d4", to: "e5" },
    { from: "g8", to: "f6" }
  ]);
});

test("Primary uses only PV1 and caps the line at four plies", () => {
  const { primaryArrows, opponentArrows } = buildEngineArrows({
    currentFen: INITIAL_FEN,
    primaryState: {
      1: { pv: PRIMARY_PV },
      2: { pv: "b1c3 d7d5" },
      3: { pv: "c2c4 e7e6" },
      4: { pv: "g2g3 d7d6" },
      5: { pv: "f2f4 e7e5" }
    },
    otherState: {}
  });

  assert.equal(primaryArrows.length, 4);
  assert.deepEqual(primaryArrows.map(({ orig, dest }) => [orig, dest]), [
    ["e2", "e4"],
    ["d2", "d4"],
    ["b1", "c3"],
    ["c3", "e4"]
  ]);
  assert.deepEqual(primaryArrows.map(({ brush }) => brush), [
    "enginePv1Green",
    "enginePvPly2Blue",
    "enginePvPly3Blue",
    "enginePvPly4Blue"
  ]);
  assert.ok(primaryArrows.every((arrow) => arrow.ownership === "primary"));
  assert.deepEqual(opponentArrows, []);
});

test("Missing or invalid Primary PV produces no arrows", () => {
  assert.deepEqual(buildEngineArrows({ currentFen: START_FEN, primaryState: {} }), {
    primaryArrows: [],
    opponentArrows: []
  });
  assert.deepEqual(buildEngineArrows({ currentFen: START_FEN, primaryState: { 1: { pv: "e2e4" } } }), {
    primaryArrows: [],
    opponentArrows: []
  });
});

test("Opponent uses PV1-PV4 first moves from the flipped-turn FEN", () => {
  const { primaryArrows, opponentArrows } = buildEngineArrows({
    currentFen: INITIAL_FEN,
    primaryState: {},
    otherState: {
      1: { pv: "e7e5 g1f3" },
      2: { pv: "d7d5 g1f3" },
      3: { pv: "c7c5 g1f3" },
      4: { pv: "g8f6 e2e4" },
      5: { pv: "b8c6" }
    }
  });

  assert.deepEqual(primaryArrows, []);
  assert.deepEqual(opponentArrows.map(({ orig, dest }) => [orig, dest]), [
    ["e7", "e5"],
    ["d7", "d5"],
    ["c7", "c5"],
    ["g8", "f6"]
  ]);
  assert.deepEqual(opponentArrows.map(({ brush }) => brush), [
    "enginePv1Red",
    "enginePv2Orange",
    "enginePv3Orange",
    "enginePv4Orange"
  ]);
  assert.ok(opponentArrows.every((arrow) => arrow.ownership === "other"));
});

test("Combined payload preserves same-geometry arrows with different ownership and brush", () => {
  const primary = [{ orig: "g1", dest: "f3", brush: "enginePvPly2Blue", ownership: "primary" }];
  const opponent = [{ orig: "g1", dest: "f3", brush: "enginePv2Orange", ownership: "other" }];

  assert.deepEqual(combineEngineArrows(primary, opponent), [...primary, ...opponent]);
});

test("All eight registered engine brushes can coexist in one payload", () => {
  const primary = [
    "enginePv1Green",
    "enginePvPly2Blue",
    "enginePvPly3Blue",
    "enginePvPly4Blue"
  ].map((brush) => ({ orig: "g1", dest: "f3", brush, ownership: "primary" }));
  const opponent = [
    "enginePv1Red",
    "enginePv2Orange",
    "enginePv3Orange",
    "enginePv4Orange"
  ].map((brush) => ({ orig: "g1", dest: "f3", brush, ownership: "other" }));
  const combined = combineEngineArrows(primary, opponent);

  assert.equal(Object.keys(ENGINE_ARROW_BRUSHES).length, 8);
  assert.equal(combined.length, 8);
  assert.equal(new Set(combined.map(({ brush }) => brush)).size, 8);
  assert.equal(combined.filter(({ orig, dest }) => orig === "g1" && dest === "f3").length, 8);
});
