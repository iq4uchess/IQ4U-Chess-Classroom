import { useMemo, useState } from "react";
import { PRESENCE_ONLINE_FRESH_MS } from "../constants/adminConstants.js";
import { toMillis } from "../utils/presenceUtils.js";
import {
  emailToName,
  getStudentLabel as getStudentLabelPure,
  resolveStudentName as resolveStudentNamePure
} from "../utils/studentLabels.js";

export function usePresenceState({ user }) {
  // WATCH MODE (READ-ONLY) state
  const [onlineUsers, setOnlineUsers] = useState([]); // [{uid, email}]
  const [onlineTeachers, setOnlineTeachers] = useState([]);
  const [profileMap, setProfileMap] = useState({});
  const [liveBoardsMap, setLiveBoardsMap] = useState({});
  const [liveGames, setLiveGames] = useState([]); // [{roomId, participants: []}]

  const getStudentLabel = (uid, boardEmail, presenceEmail) =>
    getStudentLabelPure(uid, boardEmail, presenceEmail, profileMap, liveBoardsMap);

  const watchableStudents = useMemo(() => {
    const map = new Map();

    onlineUsers.forEach((u) => {
      if (!u?.uid || u.uid === user?.uid) return;
      const label = u.displayName || getStudentLabel(u.uid, profileMap?.[u.uid]?.email || "", u.email || "");
      map.set(u.uid, {
        uid: u.uid,
        email: u.email || profileMap?.[u.uid]?.email || "",
        label
      });
    });

    Object.entries(liveBoardsMap || {}).forEach(([uid, board]) => {
      if (!uid || uid === user?.uid) return;
      if (map.has(uid)) return;
      const updatedAt = toMillis(board?.updatedAt);
      const isFresh = updatedAt && Date.now() - updatedAt <= PRESENCE_ONLINE_FRESH_MS;
      if (!isFresh) return;
      const presence = onlineUsers.find((o) => o.uid === uid);
      const presenceEmail = presence?.email || "";
      const label = getStudentLabel(uid, profileMap?.[uid]?.email || board?.email || "", presenceEmail);
      map.set(uid, {
        uid,
        email: profileMap?.[uid]?.email || board?.email || presenceEmail || "",
        label
      });
    });

    return Array.from(map.values());
  }, [onlineUsers, liveBoardsMap, profileMap, user?.uid]);

  const savedPlayGames = useMemo(() => {
    const roomIds = new Set((liveGames || []).map((game) => game?.roomId).filter(Boolean));
    return Object.entries(liveBoardsMap || {})
      .filter(([uid, board]) => {
        const saved = board?.savedPlay;
        if (!uid || uid === user?.uid || !saved?.fen) return false;
        if (!Array.isArray(saved?.moveHistory) || saved.moveHistory.length === 0) return false;
        // Room games already have a durable room entry in the Live Games group.
        if (saved.roomId && roomIds.has(saved.roomId)) return false;
        // Keep offline games here even when their last presence heartbeat is fresh.
        return !onlineUsers.some((student) => student.uid === uid);
      })
      .map(([uid, board]) => ({
        uid,
        label: getStudentLabel(uid, profileMap?.[uid]?.email || board?.email || "", ""),
        updatedAt: toMillis(board?.savedPlay?.updatedAt || board?.updatedAt),
      }))
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [liveGames, liveBoardsMap, user?.uid, onlineUsers, profileMap]);

  const teacherName = emailToName(user?.email || "");

  const resolveStudentName = (uid) =>
    resolveStudentNamePure(uid, profileMap, liveBoardsMap, onlineUsers);

  return {
    onlineUsers,
    setOnlineUsers,
    onlineTeachers,
    setOnlineTeachers,
    profileMap,
    setProfileMap,
    liveBoardsMap,
    setLiveBoardsMap,
    liveGames,
    setLiveGames,
    watchableStudents,
    savedPlayGames,
    teacherName,
    resolveStudentName
  };
}
