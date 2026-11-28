// Synthetic useAnswerLock hook for offline Admin profiling.
//
// Replaces src/hooks/useAnswerLock.js when VITE_ADMIN_OFFLINE_PROFILING=true
// && import.meta.env.DEV. The real hook imports ref/onValue from firebase/database
// directly and uses db from firebase.js, which would fail with a synthetic db.
// This stub provides the same interface with no Firebase access.

import { useMemo } from "react";
import { ADMIN_MAX_BOARDS } from "../constants/adminConstants.js";

export function useAnswerLock({
  answerLocks,
  setAnswerLocks,
  watches,
  watchTargets,
  liveGames,
  liveBoardsMap,
  setAnswerLock,
  user
}) {
  const answerBtnRefSetters = useMemo(
    () => Array.from({ length: ADMIN_MAX_BOARDS }, () => () => {}),
    []
  );

  const getAnswerLockUids = () => [];

  const isAnswerLocked = () => false;

  const toggleAnswerLock = () => {};

  return {
    answerBtnRefSetters,
    getAnswerLockUids,
    isAnswerLocked,
    toggleAnswerLock
  };
}
