import { ref, onValue, onChildAdded, onChildChanged, onChildRemoved } from "firebase/database";
import { db } from "./firebase.js";
import { listOnlineTeachingPeers } from "./authorizationClient.js";
import { recordAdminFirebase } from "../utils/adminPerformanceMetrics.js";
import { PRESENCE_ONLINE_FRESH_MS } from "../constants/adminConstants.js";
import { currentlyReviewableGames, currentlyReviewableTactics } from "../utils/reviewExpiryFilter.js";

export { currentlyReviewableGames, currentlyReviewableTactics };

const ONLINE_CACHE_TTL_MS = 60_000;
const onlineCacheKey = (uid) => `admin-online-peers-v1:${uid}`;

function presenceMillis(value) {
  if (typeof value === "number") return value;
  if (value && Number.isFinite(Number(value.seconds))) return Number(value.seconds) * 1000;
  return 0;
}

function readOnlineCache(uid) {
  try {
    const cached = JSON.parse(sessionStorage.getItem(onlineCacheKey(uid)) || "null");
    if (!cached || Date.now() - Number(cached.savedAt || 0) > ONLINE_CACHE_TTL_MS) return null;
    return cached;
  } catch { return null; }
}

function saveOnlineCache(uid, value) {
  try { sessionStorage.setItem(onlineCacheKey(uid), JSON.stringify({ ...value, savedAt: Date.now() })); } catch {}
}

export const listenAdminPresence = ({ user, setOnlineUsers, setOnlineTeachers, setProfileMap }) => {
  if (!user?.uid) return () => {};
  let disposed = false;
  let refreshing = false;
  let directoryLoaded = false;
  const presenceRows = new Map();
  const cached = readOnlineCache(user.uid);
  if (cached) {
    setOnlineUsers(cached.students || []);
    setOnlineTeachers(cached.teachers || []);
    setProfileMap(cached.profiles || {});
    directoryLoaded = true;
  }
  const publishPresenceFallback = () => {
    if (disposed || directoryLoaded) return;
    const online = [...presenceRows.entries()]
      .filter(([, row]) => row?.online !== false && (!presenceMillis(row?.lastActive) || Date.now() - presenceMillis(row.lastActive) <= PRESENCE_ONLINE_FRESH_MS))
      .map(([uid, row]) => ({ uid, email: row.email || "", displayName: row.displayName || "", page: row.page || "" }))
      .filter((row) => row.uid !== user.uid);
    setOnlineUsers(online);
    setProfileMap(Object.fromEntries(online.map((row) => [row.uid, {
      email: row.email, displayName: row.displayName, page: row.page, status: "online"
    }])));
  };
  // Coalesce presence child events into a single fallback publish. A reconnect
  // can fan out hundreds of onChildAdded callbacks in separate ticks; rebuilding
  // the full online list on each one is O(n^2). Batch them on a short timer.
  let fallbackTimer = null;
  const schedulePresenceFallback = () => {
    if (disposed || directoryLoaded || fallbackTimer != null) return;
    fallbackTimer = setTimeout(() => {
      fallbackTimer = null;
      publishPresenceFallback();
    }, 50);
  };
  const presenceRef = ref(db, "presence");
  const upsertPresence = (snapshot) => {
    const value = snapshot.val();
    if (value) presenceRows.set(snapshot.key, value);
    else presenceRows.delete(snapshot.key);
    schedulePresenceFallback();
  };
  const presenceUnsubs = [
    onChildAdded(presenceRef, upsertPresence),
    onChildChanged(presenceRef, upsertPresence),
    onChildRemoved(presenceRef, (snapshot) => { presenceRows.delete(snapshot.key); schedulePresenceFallback(); })
  ];
  const refresh = async () => {
    if (refreshing || disposed) return;
    refreshing = true;
    try {
      const { students, teachers } = await listOnlineTeachingPeers();
      if (disposed) return;
      directoryLoaded = true;
      setOnlineUsers(students);
      setOnlineTeachers(teachers);
      const profiles = Object.fromEntries(students.map((row) => [row.uid, {
        email: row.email || "",
        displayName: row.displayName || "",
        page: row.page || "",
        status: "online"
      }]));
      setProfileMap(profiles);
      saveOnlineCache(user.uid, { students, teachers, profiles });
    } catch (error) {
      if (!disposed) {
        console.warn("[admin] Online teaching directory refresh failed", error?.code || error?.message || error);
        publishPresenceFallback();
      }
    } finally {
      refreshing = false;
    }
  };
  recordAdminFirebase("subscribe", "online-teaching-directory");
  refresh();
  const interval = setInterval(() => { if (document.visibilityState !== "hidden") refresh(); }, 30_000);
  return () => {
    disposed = true;
    if (fallbackTimer != null) { clearTimeout(fallbackTimer); fallbackTimer = null; }
    clearInterval(interval);
    presenceUnsubs.forEach((unsubscribe) => unsubscribe());
    recordAdminFirebase("unsubscribe", "online-teaching-directory");
    setOnlineUsers([]);
    setOnlineTeachers([]);
    setProfileMap({});
  };
};

export const listenAdminRooms = ({ user, setLiveGames }) => {
  if (!user?.uid) return () => {};
  const roomsRef = ref(db, `authorization/teacherRooms/${user.uid}`);
  setLiveGames([]);
  recordAdminFirebase("subscribe", "teacher-rooms");
  const unsubscribe = onValue(roomsRef, (snap) => {
    const rooms = snap.val() || {};
    const list = Object.entries(rooms).map(([roomId, value]) => ({
      roomId,
      status: value?.status || "pending",
      participants: value?.participants || [],
      participantsMap: value?.participantsMap || {},
      meta: value?.meta || {}
    }));
    recordAdminFirebase("callback", "teacher-rooms", list);
    setLiveGames(list);
  }, () => setLiveGames([]));
  return () => {
    recordAdminFirebase("unsubscribe", "teacher-rooms");
    unsubscribe();
    setLiveGames([]);
  };
};

export const getAdminRoomBoardSnapshot = () => null;

export const listenAdminLiveBoards = ({ user, setLiveBoardsMap, setSavedGamesMap, setTacticsReviewsMap }) => {
  if (!user?.uid) return () => {};
  setLiveBoardsMap({});
  setSavedGamesMap?.({});
  setTacticsReviewsMap?.({});
  const summariesRef = ref(db, "adminWatchIndex/students");
  const savedGamesRef = ref(db, "adminWatchIndex/savedGames");
  const tacticsReviewsRef = ref(db, "adminWatchIndex/tacticsReviews");
  recordAdminFirebase("subscribe", "admin-watch-index");
  const rawSavedByUid = new Map();
  const rawTacticsByUid = new Map();
  let expiryTimer = null;
  const publishReviewableForAll = () => {
    if (expiryTimer != null) { clearTimeout(expiryTimer); expiryTimer = null; }
    const now = Date.now();
    let earliestExpiry = null;
    if (setSavedGamesMap) {
      const nextMap = {};
      for (const [uid, rawGames] of rawSavedByUid.entries()) {
        const filtered = currentlyReviewableGames(rawGames);
        nextMap[uid] = filtered;
        for (const game of Object.values(filtered)) {
          const exp = Number(game?.reviewExpiresAt);
          if (Number.isFinite(exp) && exp > now && (earliestExpiry == null || exp < earliestExpiry)) {
            earliestExpiry = exp;
          }
        }
      }
      setSavedGamesMap(nextMap);
    }
    if (setTacticsReviewsMap) {
      const nextTacticsMap = {};
      for (const [uid, rawItems] of rawTacticsByUid.entries()) {
        const filtered = currentlyReviewableTactics(rawItems, now);
        nextTacticsMap[uid] = filtered;
        for (const item of Object.values(filtered)) {
          const exp = Number(item?.reviewExpiresAt);
          if (Number.isFinite(exp) && exp > now && (earliestExpiry == null || exp < earliestExpiry)) {
            earliestExpiry = exp;
          }
        }
      }
      setTacticsReviewsMap(nextTacticsMap);
    }
    if (earliestExpiry != null) {
      const delay = Math.min(2_147_483_647, Math.max(25, earliestExpiry - now + 15));
      expiryTimer = setTimeout(publishReviewableForAll, delay);
    }
  };
  const currentUnsubs = [
    onChildAdded(summariesRef, (snap) => setLiveBoardsMap((previous) => ({ ...previous, [snap.key]: snap.val() || {} }))),
    onChildChanged(summariesRef, (snap) => setLiveBoardsMap((previous) => ({ ...previous, [snap.key]: snap.val() || {} }))),
    onChildRemoved(summariesRef, (snap) => setLiveBoardsMap((previous) => { const next = { ...previous }; delete next[snap.key]; return next; }))
  ];
  const savedUnsubs = setSavedGamesMap ? [
    onChildAdded(savedGamesRef, (snap) => { rawSavedByUid.set(snap.key, snap.val() || {}); publishReviewableForAll(); }),
    onChildChanged(savedGamesRef, (snap) => { rawSavedByUid.set(snap.key, snap.val() || {}); publishReviewableForAll(); }),
    onChildRemoved(savedGamesRef, (snap) => { rawSavedByUid.delete(snap.key); publishReviewableForAll(); })
  ] : [];
  const tacticsUnsubs = setTacticsReviewsMap ? [
    onChildAdded(tacticsReviewsRef, (snap) => { rawTacticsByUid.set(snap.key, snap.val() || {}); publishReviewableForAll(); }),
    onChildChanged(tacticsReviewsRef, (snap) => { rawTacticsByUid.set(snap.key, snap.val() || {}); publishReviewableForAll(); }),
    onChildRemoved(tacticsReviewsRef, (snap) => { rawTacticsByUid.delete(snap.key); publishReviewableForAll(); })
  ] : [];
  return () => {
    if (expiryTimer != null) { clearTimeout(expiryTimer); expiryTimer = null; }
    recordAdminFirebase("unsubscribe", "admin-watch-index");
    currentUnsubs.concat(savedUnsubs, tacticsUnsubs).forEach((unsubscribe) => unsubscribe());
    setLiveBoardsMap({});
    setSavedGamesMap?.({});
    setTacticsReviewsMap?.({});
  };
};
