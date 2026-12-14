import test from "node:test";
import assert from "node:assert/strict";
import {
  isBoundedBoardAnnotation as legacyAnnotation,
  isBoundedChallenge as legacyChallenge,
  isBoundedPlayInvitation as legacyInvitation,
  isBoundedSavedPlayGame as legacySavedGame,
} from "../src/rtdbManagement.js";
import {
  isBoundedBoardAnnotation,
  isBoundedChallenge,
  isBoundedPlayInvitation,
  isBoundedSavedPlayGame,
} from "../src/retentionSchemas.js";

test("retention-only validators remain equivalent to the established management read schemas", () => {
  const annotation = { updatedBy: null, updatedAt: 1, shapes: [] };
  const invalidAnnotation = { ...annotation, extra: true };
  assert.equal(isBoundedBoardAnnotation(annotation, "student", "student_1"), legacyAnnotation(annotation, "student", "student_1"));
  assert.equal(isBoundedBoardAnnotation(invalidAnnotation, "student", "student_1"), legacyAnnotation(invalidAnnotation, "student", "student_1"));

  const challenge = { from: "student_1", status: "declined", createdAt: 1, declinedBy: "student_2", declinedAt: 2 };
  const invalidChallenge = { ...challenge, unknown: true };
  assert.equal(isBoundedChallenge(challenge), legacyChallenge(challenge));
  assert.equal(isBoundedChallenge(invalidChallenge), legacyChallenge(invalidChallenge));

  const game = { gameId: "play_1", status: "finished", finished: true, completedAt: 5,
    updatedAt: 5, fen: "historic-fen", moveHistory: [], scoresByPly: {} };
  const invalidGame = { ...game, status: "active", finished: true };
  assert.equal(isBoundedSavedPlayGame(game, "play_1", { allowInvalidFen: true }),
    legacySavedGame(game, "play_1", { allowInvalidFen: true }));
  assert.equal(isBoundedSavedPlayGame(invalidGame, "play_1", { allowInvalidFen: true }),
    legacySavedGame(invalidGame, "play_1", { allowInvalidFen: true }));

  const createdAt = 100;
  const invitation = { inviteId: `i_${"a".repeat(30)}`, senderUid: "sender_1", senderEmail: null,
    targetUid: "target_1", targetEmail: null, inviterColor: "white", initialFen: "start-position",
    status: "pending", createdAt, expiresAt: createdAt + 5 * 60 * 1000, requestHash: "b".repeat(64),
    gameConfig: { whiteUid: "sender_1", blackUid: "target_1", clockMode: "unlimited", minutes: null, ms: null,
      configuredBy: "sender_1", locked: true, configuredAt: createdAt } };
  assert.equal(isBoundedPlayInvitation(invitation), legacyInvitation(invitation));
});

