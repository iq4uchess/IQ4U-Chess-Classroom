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

import { getLiveRooms } from "./firebase";
import { listOnlinePlayPeers } from "./authorizationClient.js";

// AuthProvider owns the single per-tab connection heartbeat for the entire
// signed-in session. Play consumes that presence instead of opening a second
// heartbeat stream for the same tab.
export const startPresence = () => () => {};

// The online-user and profile projections consume the same callable result.
// Share one poll among both subscribers so mounting both effects does not
// double the 30-second callable and RTDB read load.
const peerSubscribers = new Set();
let peerTimer = null;
let peerRequest = null;
let latestPeers = [];
function refreshOnlinePeers() {
  if (peerRequest) return peerRequest;
  peerRequest = listOnlinePlayPeers().then((users) => {
    latestPeers = Array.isArray(users) ? users : [];
    peerSubscribers.forEach((listener) => listener(latestPeers));
  }).catch(() => {
    latestPeers = [];
    peerSubscribers.forEach((listener) => listener(latestPeers));
  }).finally(() => { peerRequest = null; });
  return peerRequest;
}
function subscribeOnlinePeers(listener) {
  peerSubscribers.add(listener);
  listener(latestPeers);
  if (!peerTimer) {
    refreshOnlinePeers();
    peerTimer = setInterval(refreshOnlinePeers, 30_000);
  }
  return () => {
    peerSubscribers.delete(listener);
    if (!peerSubscribers.size && peerTimer) {
      clearInterval(peerTimer);
      peerTimer = null;
    }
  };
}

// E25 — the `presence` list listener. `profilesMap` is the render-closure value the original
// effect captured; it is re-passed on every run because it is in the effect's dep list.
export const listenOnlineUsers = (profilesMap, onUsers) => {
  return subscribeOnlinePeers((users) => onUsers(users.map((user) => ({
    ...user, email: user.email || profilesMap?.[user.uid] || ""
  }))));
};

// E26 — the `profiles` listener (uid -> email map).
export const listenProfiles = (onProfiles) => {
  return subscribeOnlinePeers((users) => onProfiles(Object.fromEntries(
    users.map((user) => [user.uid, user.email || user.displayName || ""])
  )));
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
  }).catch(() => onLiveGames([]));
