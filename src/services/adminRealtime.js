import { ref, onValue } from "firebase/database";
import { db, listenLiveBoard } from "./firebase.js";
import { listOnlineTeachingPeers } from "./authorizationClient.js";
import { recordAdminFirebase } from "../utils/adminPerformanceMetrics.js";

export const listenAdminPresence = ({ user, setOnlineUsers, setOnlineTeachers, setProfileMap }) => {
  if (!user?.uid) return () => {};
  let disposed = false;
  let refreshing = false;
  const refresh = async () => {
    if (refreshing || disposed) return;
    refreshing = true;
    try {
      const { students, teachers } = await listOnlineTeachingPeers();
      if (disposed) return;
      setOnlineUsers(students);
      setOnlineTeachers(teachers);
      setProfileMap(Object.fromEntries(students.map((row) => [row.uid, {
        email: row.email || "",
        displayName: row.displayName || "",
        page: row.page || "",
        status: "online"
      }])));
    } catch (error) {
      if (!disposed) {
        console.warn("[admin] Online teaching directory refresh failed", error?.code || error?.message || error);
        setOnlineUsers([]);
        setOnlineTeachers([]);
        setProfileMap({});
      }
    } finally {
      refreshing = false;
    }
  };
  recordAdminFirebase("subscribe", "online-teaching-directory");
  refresh();
  const interval = setInterval(refresh, 15_000);
  return () => {
    disposed = true;
    clearInterval(interval);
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

export const listenAdminLiveBoards = ({ user, setLiveBoardsMap, peerUids = [] }) => {
  if (!user?.uid) return () => {};
  const subscriptions = new Map();
  setLiveBoardsMap({});
  const wanted = new Set([user.uid, ...peerUids].filter(Boolean));
  recordAdminFirebase("subscribe", "online-live-boards");
  for (const [uid, unsubscribe] of subscriptions) {
    if (wanted.has(uid)) continue;
    unsubscribe();
    subscriptions.delete(uid);
    setLiveBoardsMap((current) => {
      if (!(uid in current)) return current;
      const next = { ...current };
      delete next[uid];
      return next;
    });
  }
  for (const uid of wanted) {
    if (subscriptions.has(uid)) continue;
    subscriptions.set(uid, listenLiveBoard(uid, (board) => {
      setLiveBoardsMap((current) => ({ ...current, [uid]: board }));
    }));
  }
  return () => {
    recordAdminFirebase("unsubscribe", "online-live-boards");
    subscriptions.forEach((unsubscribe) => unsubscribe());
    subscriptions.clear();
    setLiveBoardsMap({});
  };
};
