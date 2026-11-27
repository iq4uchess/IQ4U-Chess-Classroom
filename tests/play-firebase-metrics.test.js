import test from "node:test";
import assert from "node:assert/strict";
import {
  createPlayFirebaseMetrics,
  initializePlayFirebaseMetrics,
  subscribeMeasuredPlayValue,
} from "../src/services/playFirebaseMetrics.js";

test("metrics stay disabled without the development opt-in", () => {
  assert.equal(createPlayFirebaseMetrics({ enabled: false }), null);
  assert.equal(initializePlayFirebaseMetrics({
    isDevelopment: false,
    windowObject: { location: { search: "?playMetrics=1", hash: "" } },
  }), null);
  assert.equal(initializePlayFirebaseMetrics({
    isDevelopment: true,
    windowObject: { location: { search: "", hash: "#/play" } },
  }), null);
});

test("development opt-in accepts search and hash query flags only", () => {
  const searchWindow = { location: { search: "?playMetrics=1", hash: "#/play" } };
  const hashWindow = { location: { search: "", hash: "#/play?playMetrics=1" } };
  const productionWindow = { location: { search: "?playMetrics=1", hash: "" } };

  const searchMetrics = initializePlayFirebaseMetrics({ isDevelopment: true, windowObject: searchWindow });
  const hashMetrics = initializePlayFirebaseMetrics({ isDevelopment: true, windowObject: hashWindow });
  assert.equal(searchWindow.__PLAY_FIREBASE_METRICS__, searchMetrics);
  assert.equal(hashWindow.__PLAY_FIREBASE_METRICS__, hashMetrics);
  assert.equal(initializePlayFirebaseMetrics({ isDevelopment: false, windowObject: productionWindow }), null);
  assert.equal(productionWindow.__PLAY_FIREBASE_METRICS__, undefined);
});

test("listener attach/detach and callback timing preserve callback return and exclude data", () => {
  let clock = 10;
  let callback;
  let unsubscribeCount = 0;
  const metrics = createPlayFirebaseMetrics({ enabled: true, now: () => clock, timestamp: () => 123 });
  const resultCallback = (snapshot) => {
    clock += 4;
    assert.equal(snapshot.val().uid, "sensitive-user-id");
    return "original-return";
  };
  const unsubscribe = metrics.listener("/presence", (wrapped) => {
    callback = wrapped;
    return () => { unsubscribeCount += 1; };
  }, resultCallback);

  assert.equal(callback({ val: () => ({ uid: "sensitive-user-id", email: "secret@example.test" }) }), "original-return");
  unsubscribe();
  const snapshot = metrics.snapshot();
  const stats = snapshot.paths["/presence"];
  assert.equal(stats.listenerAttachCount, 1);
  assert.equal(stats.listenerDetachCount, 1);
  assert.equal(stats.activeListenerCount, 0);
  assert.equal(stats.callbackCount, 1);
  assert.equal(stats.callbackDurationsMs[0], 4);
  assert.equal(stats.callbackP50Ms, 4);
  assert.equal(stats.callbackP95Ms, 4);
  assert.equal(stats.initialSnapshotCount, 1);
  assert.equal(stats.repeatedInitialSnapshots, 0);
  assert.equal(typeof stats.initialSnapshotSerializedBytesEstimate, "number");
  assert.equal(unsubscribeCount, 1);
  assert.equal(JSON.stringify(snapshot).includes("secret@example.test"), false);
  assert.equal(JSON.stringify(snapshot).includes("sensitive-user-id"), false);
});

test("read timing and snapshot size are numeric and reset/export stay in memory", async () => {
  let clock = 0;
  const metrics = createPlayFirebaseMetrics({ enabled: true, now: () => clock, timestamp: () => 5, maxEvents: 10 });
  const result = { val: () => ({ roomId: "private-room", participantEmail: "private@example.test" }) };
  const returned = await metrics.read("/rooms", async () => {
    clock += 7;
    return result;
  });

  assert.equal(returned, result);
  const stats = metrics.snapshot().paths["/rooms"];
  assert.equal(stats.readRequestCount, 1);
  assert.equal(stats.readCompletedCount, 1);
  assert.equal(stats.readErrorCount, 0);
  assert.equal(stats.pendingReadCount, 0);
  assert.equal(stats.lastReadDurationMs, 7);
  assert.equal(stats.returnedSnapshotSerializedBytesEstimate, new TextEncoder().encode(JSON.stringify(result.val())).byteLength);
  assert.equal(metrics.export().includes("private@example.test"), false);

  metrics.reset();
  assert.deepEqual(metrics.snapshot().events, []);
  assert.equal(metrics.snapshot().paths["/rooms"], undefined);
});

test("metric event and sample collections are bounded", () => {
  let callback;
  const metrics = createPlayFirebaseMetrics({ enabled: true, maxEvents: 4, maxSamples: 2 });
  metrics.listener("/profiles", (wrapped) => { callback = wrapped; return () => {}; }, () => {});
  for (let i = 0; i < 8; i += 1) callback({ val: () => ({ [`user-${i}`]: { email: `user-${i}@example.test` } }) });

  const snapshot = metrics.snapshot();
  assert.equal(snapshot.events.length, 4);
  assert.equal(snapshot.paths["/profiles"].callbackDurationsMs.length, 2);
  assert.equal(snapshot.paths["/profiles"].diagnosticsOverheadMs.length, 2);
  assert.equal(snapshot.paths["/profiles"].initialSnapshotCount, 1);
  assert.equal(snapshot.paths["/profiles"].repeatedInitialSnapshots, 0);
  assert.equal(JSON.stringify(snapshot).includes("@example.test"), false);
});

test("reattached listeners count each initial snapshot as a repeated initial snapshot", () => {
  const metrics = createPlayFirebaseMetrics({ enabled: true });
  const attachOnce = () => {
    let callback;
    const unsubscribe = metrics.listener("/presence", (wrapped) => {
      callback = wrapped;
      return () => {};
    }, () => {});
    callback({ val: () => ({ online: true }) });
    unsubscribe();
  };
  attachOnce();
  attachOnce();

  const stats = metrics.snapshot().paths["/presence"];
  assert.equal(stats.listenerAttachCount, 2);
  assert.equal(stats.listenerDetachCount, 2);
  assert.equal(stats.activeListenerCount, 0);
  assert.equal(stats.initialSnapshotCount, 2);
  assert.equal(stats.repeatedInitialSnapshots, 1);
});

test("disabled subscription delegates directly and preserves callback results", () => {
  initializePlayFirebaseMetrics({ isDevelopment: true, windowObject: { location: { search: "", hash: "" } } });
  let callback;
  let subscribeCount = 0;
  const unsubscribe = subscribeMeasuredPlayValue("/profiles", (wrapped) => {
    subscribeCount += 1;
    callback = wrapped;
    return () => "unsubscribed";
  }, () => 7);
  assert.equal(subscribeCount, 1);
  assert.equal(callback({ val: () => ({}) }), 7);
  assert.equal(unsubscribe(), "unsubscribed");
});
