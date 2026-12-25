import assert from "node:assert/strict";
import test from "node:test";
import { presenceIsFresh } from "../src/roles.js";
import { sanitizeTeacherView } from "../src/teacherViews.js";
import { removeEmptyPresenceAfterDisconnectHandler } from "../src/presenceLifecycle.js";

function databaseWithPresence(initial) {
  let value = structuredClone(initial);
  return { current: () => value, ref(path) {
    return { async transaction(update) {
      const next = update(path === "presence/student_1" ? structuredClone(value) : null);
      if (next !== undefined) value = next;
      return { committed: next !== undefined, snapshot: { exists: () => value != null, val: () => value } };
    } };
  } };
}

test("presence stays online while any one of a user's tabs has a fresh connection", () => {
  const cutoff = 1_000;
  assert.equal(presenceIsFresh({ online: true, connectionMode: 1, connections: {
    closedTab: { online: true, lastActive: 900 },
    activeTab: { online: true, lastActive: 1_001 }
  } }, cutoff), true);
  assert.equal(presenceIsFresh({ online: true, connectionMode: 1, connections: {
    closedTab: { online: true, lastActive: 900 }
  } }, cutoff), false);
});

test("presence keeps legacy records on the same 90-second freshness rule", () => {
  assert.equal(presenceIsFresh({ online: true, lastActive: 1_000 }, 1_000), true);
  assert.equal(presenceIsFresh({ online: false, lastActive: 2_000 }, 1_000), false);
});

test("live teacher mirrors omit duplicate full gameplay history and saved-game copies", () => {
  const view = sanitizeTeacherView({ fen: "current-fen", moveHistory: [{ uci: "e2e4" }],
    savedPlay: { gameId: "g1", moveHistory: [{ uci: "e2e4" }] } });
  assert.equal(view.fen, "current-fen");
  assert.equal(Object.hasOwn(view, "moveHistory"), false);
  assert.equal(Object.hasOwn(view, "savedPlay"), false);
});

test("disconnect cleanup removes aggregate presence only after the final tab disappears", async () => {
  const twoTabs = databaseWithPresence({ online: true, connections: {
    tabA: { online: true, lastActive: 1 }, tabB: { online: true, lastActive: 2 }
  } });
  const kept = await removeEmptyPresenceAfterDisconnectHandler({ database: twoTabs, uid: "student_1" });
  assert.equal(kept.removed, false);
  assert.equal(Object.keys(twoTabs.current().connections).length, 2);

  const lastTab = databaseWithPresence({ online: true, connections: {} });
  const removed = await removeEmptyPresenceAfterDisconnectHandler({ database: lastTab, uid: "student_1" });
  assert.equal(removed.removed, true);
  assert.equal(lastTab.current(), null);

  let clearedLock = false;
  const adminDb = {
    ref(path) {
      if (path === "presence/admin_1") {
        return {
          async transaction(update) {
            const next = update({ online: true, connections: {} });
            return { committed: next === null, snapshot: { exists: () => false, val: () => null } };
          }
        };
      }
      if (path === "boardControlsLocks") {
        return {
          orderByChild: () => ({
            equalTo: () => ({
              limitToFirst: () => ({
                get: async () => ({ exists: () => true, forEach: (cb) => cb({ key: "student_1" }) })
              })
            })
          })
        };
      }
      if (path === "boardControlsLocks/student_1") {
        return {
          async transaction(update) {
            const next = update({ enabled: true, adminUid: "admin_1" });
            if (next === null) clearedLock = true;
            return { committed: true, snapshot: { exists: () => next !== null, val: () => next } };
          }
        };
      }
      throw new Error(`Unexpected path: ${path}`);
    }
  };
  const adminRemoved = await removeEmptyPresenceAfterDisconnectHandler({ database: adminDb, uid: "admin_1" });
  assert.equal(adminRemoved.removed, true);
  assert.equal(adminRemoved.clearedLocks, 1);
  assert.equal(clearedLock, true);
});
