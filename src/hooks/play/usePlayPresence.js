// Play presence effects (extracted from src/pages/play.jsx in refactor phase E10).
//
// Owns three CONTIGUOUS presence effects: E24 (presence write + heartbeat + onDisconnect via
// `startPresence`, deps `[user?.uid, user?.email]`), E25 (online-users list via
// `listenOnlineUsers(profilesMap, setOnlineUsers)`, deps `[user, profilesMap]`) and E26 (profiles
// list via `listenProfiles(setProfilesMap)`, deps `[]`).
//
// Effect-order contract (blueprint §4 / §7 / §12): E24, E25 and E26 are CONTIGUOUS in the original
// 42-effect sequence (right after E21/E22/E23 of `usePlayChessground`, immediately before E27 of
// `usePlayChallenges`). Because they are adjacent, this hook is called exactly ONCE at the E24
// source position (after `usePlayInviteJoin`, before the `usePlayChallenges` effects) and all three
// effects are declared inside that single call so the 42-effect sequence is byte-identical (Global
// Behavior Preservation Rule §0, which overrides the single-listing in §4).
//
// All effect bodies, dep arrays and closure captures are relocated byte-for-byte. No runtime
// behavior is changed.
import { useEffect } from "react";
import {
  startPresence,
  listenOnlineUsers,
  listenProfiles
} from "../../services/playPresenceService.js";

export function usePlayPresence(deps) {
  const { user, profilesMap, setOnlineUsers, setPresenceStatus, setProfilesMap } = deps;

  useEffect(() => {
    if (!user?.uid) return;
    return startPresence(user.uid, user.email, setPresenceStatus);
  }, [user?.uid, user?.email]);

  useEffect(() => {
    return listenOnlineUsers(profilesMap, setOnlineUsers);
  }, [user, profilesMap]);

  useEffect(() => {
    return listenProfiles(setProfilesMap);
  }, []);
}
