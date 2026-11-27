// Play presence / profiles / live-games Firebase orchestration
// (extracted from src/pages/play.jsx in refactor phase SVC2).
//
// No React. Every function here is the BODY of one of the four Play effects that own a
// presence-family Firebase subscription, relocated verbatim and re-shaped only so that the
// React-owned parts (the `useEffect` call, its dependency array and the `useState` setters)
// stay in `play.jsx`:
//
//   startPresence(uid, userEmail, onStatus) -> cleanup   (E24: write + heartbeat + onDisconnect)
//   listenOnlineUsers(profilesMap, onUsers) -> cleanup   (E25: `presence` list listener)
//   listenProfiles(onProfiles)              -> cleanup   (E26: `profiles` listener)
//   loadLiveGames(onLiveGames)              -> Promise   (E28: one-shot live-rooms fetch)
//
// Each subscription function RETURNS the effect's original cleanup closure, so `play.jsx`
// can return it straight from the effect and the `off(ref)` + `unsub()` semantics required by
// blueprint §21 are byte-identical.
//
// PRESERVED DEFECT D3: `onStatus` is `setPresenceStatus`, a write-only churn state — nothing
// reads it, but the re-renders it causes are part of the preserved behavior (blueprint §24).

import { ref, onValue, off, onDisconnect, update, get, serverTimestamp } from "firebase/database";
import { db, getLiveRooms } from "./firebase";
import { subscribeMeasuredPlayValue } from "./playFirebaseMetrics.js";

// E24 — presence write + 15s heartbeat + onDisconnect. Caller guards on `uid`.
export const startPresence = (uid, userEmail, onStatus) => {
  let cancelled = false;
  const presenceRef = ref(db, `presence/${uid}`);

  const writePresence = async () => {
    if (cancelled) return;
    let email = userEmail || "";
    if (!email) {
      try {
        const snap = await get(ref(db, `profiles/${uid}/email`));
        if (snap.exists()) email = snap.val() || "";
      } catch {}
    }
    if (!email) {
      try {
        const snap = await get(presenceRef);
        if (snap.exists()) email = snap.val()?.email || "";
      } catch {}
    }
    try {
      const payload = {
        online: true,
        lastActive: serverTimestamp()
      };
      // Never overwrite presence email with null/empty.
      if (email) payload.email = email;
      await update(presenceRef, payload);
      onStatus({
        ok: true,
        at: Date.now(),
        uid,
        email: email || ""
      });
    } catch (err) {
      console.warn("presence write failed", err?.code || err);
      onStatus({
        ok: false,
        at: Date.now(),
        uid,
        email: email || "",
        err: err?.code || err?.message || String(err)
      });
    }
  };

  writePresence();
  onDisconnect(presenceRef)
    .update({
      online: false,
      lastActive: serverTimestamp()
    })
    .catch(() => {});
  const hb = setInterval(writePresence, 15000);
  return () => {
    cancelled = true;
    clearInterval(hb);
    update(presenceRef, {
      online: false,
      lastActive: serverTimestamp()
    }).catch(() => {});
  };
};

// E25 — the `presence` list listener. `profilesMap` is the render-closure value the original
// effect captured; it is re-passed on every run because it is in the effect's dep list.
export const listenOnlineUsers = (profilesMap, onUsers) => {
  const presenceRef = ref(db, "presence");
  const unsub = subscribeMeasuredPlayValue("/presence", (callback) => onValue(presenceRef, callback), (snap) => {
    if (!snap.exists()) {
      onUsers([]);
      return;
    }
    const list = Object.entries(snap.val())
      .filter(([uid, u]) => u?.online === true)
      .map(([uid, u]) => ({ uid, email: u.email || profilesMap[uid] || "" }));
    onUsers(list);
  });
  return () => {
    try { off(presenceRef); } catch {}
    if (typeof unsub === "function") unsub();
  };
};

// E26 — the `profiles` listener (uid -> email map).
export const listenProfiles = (onProfiles) => {
  const profilesRef = ref(db, "profiles");
  const unsub = subscribeMeasuredPlayValue("/profiles", (callback) => onValue(profilesRef, callback), (snap) => {
    if (!snap.exists()) {
      onProfiles({});
      return;
    }
    const map = {};
    Object.entries(snap.val()).forEach(([uid, p]) => {
      if (p?.email) map[uid] = p.email;
    });
    onProfiles(map);
  });
  return () => {
    try { off(profilesRef); } catch {}
    if (typeof unsub === "function") unsub();
  };
};

// E28 — one-shot live-games fetch (mount only; no listener, no cleanup).
export const loadLiveGames = (onLiveGames) =>
  getLiveRooms().then((rooms) => {
    const list = Object.values(rooms || {})
      .filter((r) => (r.status || "active") === "active")
      .map((r) => ({
        roomId: r.roomId,
        participants: Object.keys(r.participantsMap || {}).map((uid) => ({ uid, name: r.participantsMap[uid] || uid }))
      }));
    onLiveGames(list);
  });
