import test from "node:test";
import assert from "node:assert/strict";
import { pruneAuthorizationHistory } from "../src/rtdbManagementAudit.js";

function memoryDatabase(seed = {}) {
  const data = structuredClone(seed);
  const pathParts = (path) => String(path || "").split("/").filter(Boolean);
  const get = (path) => pathParts(path).reduce((value, part) => value?.[part], data);
  const put = (path, value) => {
    const parts = pathParts(path);
    let parent = data;
    for (const part of parts.slice(0, -1)) parent = parent[part] ||= {};
    if (value === null) delete parent[parts.at(-1)];
    else parent[parts.at(-1)] = structuredClone(value);
  };
  const ref = (path = "") => ({
    child(name) { return ref([path, name].filter(Boolean).join("/")); },
    async get() {
      const value = get(path);
      return { val: () => value == null ? null : structuredClone(value), exists: () => value != null,
        numChildren: () => value && typeof value === "object" ? Object.keys(value).length : 0,
        forEach(callback) {
          for (const [key, childValue] of Object.entries(value || {})) {
            if (callback({ key, val: () => structuredClone(childValue) })) break;
          }
        } };
    },
    orderByKey() { return query(path); },
    async set(value) { put(path, value); },
    async update(value) { for (const [key, child] of Object.entries(value)) put(`${path}/${key}`, child); }
  });
  const query = (path, after = null, limit = Infinity) => ({
    startAfter(key) { return query(path, key, limit); },
    limitToFirst(count) { return query(path, after, count); },
    async get() {
      const value = get(path) || {};
      const selected = Object.fromEntries(Object.entries(value).filter(([key]) => after == null || key > after).slice(0, limit));
      return { val: () => structuredClone(selected), exists: () => Object.keys(selected).length > 0,
        numChildren: () => Object.keys(selected).length,
        forEach(callback) { for (const [key, childValue] of Object.entries(selected)) if (callback({ key, val: () => structuredClone(childValue) })) break; } };
    }
  });
  return { ref, data };
}

test("authorization receipts expire at 48 hours while permanent Lichess vault data stays outside cleanup", async () => {
  const now = 2_000_000_000_000;
  const old = now - 49 * 60 * 60 * 1000;
  const oldSecurityAudit = now - 91 * 24 * 60 * 60 * 1000;
  const fresh = now - 1_000;
  const { ref, data } = memoryDatabase({
    authorization: {
      roomOperations: { teacher_1: { old: { completedAt: old }, fresh: { completedAt: fresh } } },
      sessionOperationReceipts: { teacher_1: { old_receipt: { completedAt: old } } },
      roleAudit: { student_1: { recent_role: { createdAt: old }, expired_role: { createdAt: oldSecurityAudit } } },
      accountLifecycleAudit: { student_1: { expired_disable: { createdAt: oldSecurityAudit } } },
      users: { student_1: { roles: { student: true } } }
    },
    serverSecrets: { lichessTokens: { student_1: { ciphertext: "encrypted", connected: false } } }
  });
  const result = await pruneAuthorizationHistory({ ref }, now, ref("managementAudit/retention/control"));
  assert.equal(result.deleted48h, 2);
  assert.equal(result.deleted90d, 2);
  assert.equal(data.authorization.roomOperations.teacher_1.old, undefined);
  assert.deepEqual(data.authorization.roomOperations.teacher_1.fresh, { completedAt: fresh });
  assert.ok(data.authorization.roleAudit.student_1.recent_role, "security audit events inside 90 days are retained");
  assert.equal(data.authorization.roleAudit.student_1.expired_role, undefined);
  assert.equal(data.authorization.accountLifecycleAudit.student_1.expired_disable, undefined);
  assert.ok(data.authorization.users.student_1, "authorization enforcement state is retained");
  assert.deepEqual(data.serverSecrets.lichessTokens.student_1, { ciphertext: "encrypted", connected: false },
    "the credential vault is excluded from automatic retention");
});
