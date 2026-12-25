import { useEffect, useMemo, useState } from "react";
import { PRESENCE_ONLINE_FRESH_MS } from "../constants/adminConstants.js";
import { toMillis } from "../utils/presenceUtils.js";
import { listAuthorizationAccounts } from "../services/authorizationClient.js";
import {
  emailToName,
  getStudentLabel as getStudentLabelPure,
  resolveStudentName as resolveStudentNamePure
} from "../utils/studentLabels.js";

export function usePresenceState({ user, roles }) {
  // WATCH MODE (READ-ONLY) state
  const [onlineUsers, setOnlineUsers] = useState([]); // [{uid, email}]
  const [onlineTeachers, setOnlineTeachers] = useState([]);
  const [profileMap, setProfileMap] = useState({});
  const [accountDirectory, setAccountDirectory] = useState({});
  const [liveBoardsMap, setLiveBoardsMap] = useState({});
  const [savedGamesMap, setSavedGamesMap] = useState({});
  const [tacticsReviewsMap, setTacticsReviewsMap] = useState({});
  const [liveGames, setLiveGames] = useState([]); // [{roomId, participants: []}]

  useEffect(() => {
    let active = true;
    const hasDirectoryNeed = Object.keys(savedGamesMap || {}).length > 0 || Object.keys(tacticsReviewsMap || {}).length > 0;
    if (!user?.uid || roles?.platformAdmin !== true || !hasDirectoryNeed) {
      setAccountDirectory({});
      return () => { active = false; };
    }
    listAuthorizationAccounts().then(({ users = [] }) => {
      if (!active) return;
      setAccountDirectory(Object.fromEntries(users.map((account) => [account.uid, {
        email: account.email || "",
        displayName: account.displayName || "",
      }])));
    }).catch((error) => {
      if (active) {
        console.warn("[admin] Student email directory could not be loaded for offline games", error?.code || error?.message || error);
        setAccountDirectory({});
      }
    });
    return () => { active = false; };
  }, [user?.uid, roles?.platformAdmin, Object.keys(savedGamesMap || {}).length > 0 || Object.keys(tacticsReviewsMap || {}).length > 0]);

  const getStudentLabel = (uid, boardEmail, presenceEmail) =>
    getStudentLabelPure(uid, boardEmail, presenceEmail, profileMap, liveBoardsMap);

  const watchableStudents = useMemo(() => {
    const map = new Map();
    const peersByUid = new Map((onlineUsers || []).map((peer) => [peer.uid, peer]));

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
      const presence = peersByUid.get(uid);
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
    const peersByUid = new Map((onlineUsers || []).map((peer) => [peer.uid, peer]));
    return Object.entries(savedGamesMap || {}).flatMap(([uid, games]) => {
      if (!uid || uid === user?.uid) return [];
      const board = liveBoardsMap?.[uid] || {};
      const peer = peersByUid.get(uid);
      const profileEntry = profileMap?.[uid];
      const account = accountDirectory?.[uid];
      const emailCandidate = account?.email
        || (typeof profileEntry === "string" && profileEntry.includes("@") ? profileEntry : profileEntry?.email)
        || board?.email
        || peer?.email
        || "";
      const email = typeof emailCandidate === "string" ? emailCandidate : "";
      const isPlayingNow = peer?.page === "/play" && board?.page === "play";
      const archivedGames = Object.entries(games || {}).map(([gameId, game]) => ({ ...game, gameId }));
      return archivedGames
        .filter((game) => {
          if (!game?.fen || Number(game?.moveCount || 0) === 0) return false;
          if (game.roomId && roomIds.has(game.roomId)) return false;
          const exp = Number(game.reviewExpiresAt);
          if (Number.isFinite(exp) && exp > 0 && Date.now() >= exp) return false;
          return game.finished === true || game.status === "left" || !isPlayingNow;
        })
        .map((game) => {
          // Prefer the email/label carried by the compact saved-game index so the
          // offline label does not depend on the full account directory.
          const indexEmail = typeof game.email === "string" ? game.email : "";
          const emailCandidate = indexEmail
            || account?.email
            || (typeof profileEntry === "string" && profileEntry.includes("@") ? profileEntry : profileEntry?.email)
            || board?.email
            || peer?.email
            || email;
          const resolvedEmail = typeof emailCandidate === "string" ? emailCandidate : "";
          const studentName = game.label
            || (resolvedEmail.includes("@") ? emailToName(resolvedEmail) : account?.displayName || getStudentLabel(uid, "", ""));
          return {
            uid,
            gameId: game.gameId,
            finished: game.finished === true || game.status === "finished",
            label: studentName,
            email: resolvedEmail,
            updatedAt: toMillis(game.updatedAt || board.updatedAt),
          };
        });
    })
      .sort((a, b) => b.updatedAt - a.updatedAt);
  }, [liveGames, savedGamesMap, liveBoardsMap, user?.uid, onlineUsers, profileMap, accountDirectory]);

  const tacticsReviews = useMemo(() => {
    const peersByUid = new Map((onlineUsers || []).map((peer) => [peer.uid, peer]));
    const now = Date.now();
    return Object.entries(tacticsReviewsMap || {}).flatMap(([uid, items]) => {
      if (!uid || uid === user?.uid) return [];
      const board = liveBoardsMap?.[uid] || {};
      const peer = peersByUid.get(uid);
      const profileEntry = profileMap?.[uid];
      const account = accountDirectory?.[uid];
      return Object.entries(items || {})
        .map(([attemptId, item]) => ({ ...item, attemptId }))
        .filter((item) => {
          const exp = Number(item?.reviewExpiresAt);
          return Number.isFinite(exp) && exp > now;
        })
        .map((item) => {
          const indexEmail = typeof item.email === "string" ? item.email : "";
          const emailCandidate = indexEmail
            || account?.email
            || (typeof profileEntry === "string" && profileEntry.includes("@") ? profileEntry : profileEntry?.email)
            || board?.email
            || peer?.email
            || "";
          const resolvedEmail = typeof emailCandidate === "string" ? emailCandidate : "";
          const studentName = item.label
            || (resolvedEmail.includes("@") ? emailToName(resolvedEmail) : account?.displayName || getStudentLabel(uid, "", ""));
          return {
            uid,
            attemptId: item.attemptId,
            puzzleId: item.puzzleId || item.attemptId,
            rating: item.rating ?? null,
            result: item.result || "solved",
            accuracy: Number.isFinite(Number(item.accuracy)) ? Number(item.accuracy) : 0,
            incorrectAttempts: Number(item.incorrectAttempts || 0),
            moveCount: Number(item.moveCount || 0),
            completedAt: Number(item.completedAt || 0),
            reviewExpiresAt: Number(item.reviewExpiresAt || 0),
            label: studentName,
            email: resolvedEmail
          };
        });
    }).sort((a, b) => b.completedAt - a.completedAt);
  }, [tacticsReviewsMap, liveBoardsMap, user?.uid, onlineUsers, profileMap, accountDirectory]);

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
    savedGamesMap,
    setSavedGamesMap,
    tacticsReviewsMap,
    setTacticsReviewsMap,
    tacticsReviews,
    liveGames,
    setLiveGames,
    watchableStudents,
    savedPlayGames,
    teacherName,
    resolveStudentName
  };
}
