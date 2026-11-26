import { useEffect } from "react";
import {
  listenAdminPresence,
  listenAdminRooms,
  listenAdminProfiles,
  listenAdminLiveBoards
} from "../services/adminRealtime.js";

// E3: presence / rooms / profiles / liveBoards subscriptions (P26).
// Owns the 3rd effect in the global L1 -> E1 -> E2 -> E3 ... order. The effect
// body, the `[user?.uid]` dependency, and the exact `off()` cleanup payload are
// preserved byte-for-byte from admin.jsx so the runtime/Firebase behavior and
// the `[ROOM DEBUG]` console interleaving stay identical.
export function usePresenceSubscriptions({
  user,
  setOnlineUsers,
  setLiveGames,
  setProfileMap,
  setLiveBoardsMap
}) {
  useEffect(() => {
    const unsubPresence = listenAdminPresence({ user, setOnlineUsers });
    const unsubRooms = listenAdminRooms({ setLiveGames });
    const unsubProfiles = listenAdminProfiles({ setProfileMap });
    const unsubLiveBoards = listenAdminLiveBoards({ setLiveBoardsMap });

    return () => {
      console.log("[ROOM DEBUG] LISTENER CLEANUP", JSON.stringify({
        timestamp: Date.now(),
        reason: "effect cleanup: component unmount or dependency change",
        userUid: user?.uid || null
      }));
      unsubPresence();
      unsubRooms();
      unsubProfiles();
      unsubLiveBoards();
    };
  }, [user?.uid]);
}
