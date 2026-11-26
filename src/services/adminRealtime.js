import { ref, onValue, off, onChildAdded, onChildChanged, onChildRemoved } from "firebase/database";
import { db } from "./firebase.js";
import { isPresenceOnline, getPresenceEmail } from "../utils/presenceUtils.js";

export const listenAdminPresence = ({ user, setOnlineUsers }) => {
  const presenceRef = ref(db, "presence");

  onValue(
    presenceRef,
    (snap) => {
      if (!snap.exists()) {
        setOnlineUsers([]);
        return;
      }

      const list = Object.entries(snap.val())
        .filter(([uid, u]) => uid !== user?.uid && isPresenceOnline(u))
        .map(([uid, u]) => ({ uid, email: getPresenceEmail(u) }));

      setOnlineUsers(list);
    },
    (error) => {
      console.error(
        "[ROOM DEBUG] PRESENCE LISTENER ERROR",
        JSON.stringify({
          timestamp: Date.now(),
          code: error?.code || null,
          message: error?.message || String(error)
        })
      );
    }
  );

  return () => off(presenceRef);
};

export const listenAdminRooms = ({ setLiveGames }) => {
  const roomsRef = ref(db, "rooms");
  const roomsById = new Map();
  const signatures = new Map();
  const boardCache = adminRoomBoardCache;
  let publishTimer = null;

  setLiveGames([]);
  const publish = () => {
    if (publishTimer) return;
    publishTimer = setTimeout(() => {
      publishTimer = null;
      setLiveGames(Array.from(roomsById.values()));
    }, 0);
  };
  const updateRoom = (snap) => {
    const roomId = snap.key;
    if (!roomId) return;
    const room = snap.val() || {};
    const participantsMap = room.participants || {};
    const meta = room.meta || {};
    const summary = {
      roomId,
      participants: Object.keys(participantsMap),
      participantsMap,
      meta,
    };
    const signature = JSON.stringify([summary.participants, participantsMap, meta]);
    const changed = signatures.get(roomId) !== signature;
    roomsById.set(roomId, summary);
    signatures.set(roomId, signature);
    if (room.board?.fen) {
      boardCache.set(roomId, { fen: room.board.fen, lastMove: room.board.lastMove || null });
    } else boardCache.delete(roomId);
    // Keep the debug tag, but avoid logging/re-rendering the entire rooms tree
    // for every move. The child listener only reports the room that changed.
    if (changed) {
      console.debug("[ROOM DEBUG] ADMIN LISTENER", JSON.stringify({
        callbackFired: true,
        timestamp: Date.now(),
        exists: true,
        roomIds: [roomId],
        roomCount: roomsById.size,
      }));
      console.debug("[ROOM DEBUG] MAPPING", JSON.stringify({
        timestamp: Date.now(),
        mappedLength: roomsById.size,
        roomIds: [roomId],
      }));
      publish();
    }
  };
  const handleRemoved = (snap) => {
    if (!snap.key) return;
    roomsById.delete(snap.key);
    signatures.delete(snap.key);
    boardCache.delete(snap.key);
    publish();
  };
  const handleError = (error) => {
    console.error("[ROOM DEBUG] ADMIN LISTENER ERROR", JSON.stringify({
      timestamp: Date.now(),
      code: error?.code || null,
      message: error?.message || String(error),
    }));
  };
  const unsubscribers = [
    onChildAdded(roomsRef, updateRoom, handleError),
    onChildChanged(roomsRef, updateRoom, handleError),
    onChildRemoved(roomsRef, handleRemoved, handleError),
  ];

  return () => {
    if (publishTimer) clearTimeout(publishTimer);
    unsubscribers.forEach((unsubscribe) => unsubscribe());
  };
};

const adminRoomBoardCache = new Map();

export const getAdminRoomBoardSnapshot = (roomId) =>
  roomId ? adminRoomBoardCache.get(String(roomId)) || null : null;

export const listenAdminProfiles = ({ setProfileMap }) => {
  const profilesRef = ref(db, "profiles");

  onValue(
    profilesRef,
    (snap) => {
      if (!snap.exists()) {
        setProfileMap({});
        return;
      }
      setProfileMap(snap.val() || {});
    },
    (error) => {
      console.error(
        "[ROOM DEBUG] PROFILES LISTENER ERROR",
        JSON.stringify({
          timestamp: Date.now(),
          code: error?.code || null,
          message: error?.message || String(error)
        })
      );
    }
  );

  return () => off(profilesRef);
};

export const listenAdminLiveBoards = ({ setLiveBoardsMap }) => {
  const liveBoardsRef = ref(db, "liveBoards");
  setLiveBoardsMap({});
  const handleBoard = (snap) => {
    if (!snap.key) return;
    setLiveBoardsMap((current) => ({ ...current, [snap.key]: snap.val() || {} }));
  };
  const handleBoardRemoved = (snap) => {
    if (!snap.key) return;
    setLiveBoardsMap((current) => {
      if (!(snap.key in current)) return current;
      const next = { ...current };
      delete next[snap.key];
      return next;
    });
  };
  const handleError = (error) => {
    console.error(
      "[ROOM DEBUG] LIVE BOARDS LISTENER ERROR",
      JSON.stringify({
        timestamp: Date.now(),
        code: error?.code || null,
        message: error?.message || String(error)
      })
    );
  };

  // Stream only the student record that changed instead of re-reading and
  // rebuilding the full liveBoards tree on every training move.
  const unsubscribers = [
    onChildAdded(liveBoardsRef, handleBoard, handleError),
    onChildChanged(liveBoardsRef, handleBoard, handleError),
    onChildRemoved(liveBoardsRef, handleBoardRemoved, handleError),
  ];
  return () => unsubscribers.forEach((unsubscribe) => unsubscribe());
};
