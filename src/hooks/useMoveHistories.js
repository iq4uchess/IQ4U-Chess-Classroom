import { useCallback, useEffect, useRef, useState } from "react";
import { appendMove as appendMoveEntry } from "../domain/moveHistory.js";
import { normalizeAdminHistory } from "../services/adminHistoryNormalization.js";

export default function useMoveHistories({ boardCount, subscribe }) {
  const [histories, setHistories] = useState(() => Array.from({ length: boardCount }, () => []));
  const [selectedIndices, setSelectedIndices] = useState(() => Array.from({ length: boardCount }, () => -1));
  const historiesRef = useRef(Array.from({ length: boardCount }, () => []));
  const selectedIndicesRef = useRef(Array.from({ length: boardCount }, () => -1));
  const redoStacksRef = useRef(Array.from({ length: boardCount }, () => []));
  const unsubscribersRef = useRef(Array.from({ length: boardCount }, () => null));
  const normalizationTokensRef = useRef(Array.from({ length: boardCount }, () => 0));
  const subscribeRef = useRef(subscribe);
  subscribeRef.current = subscribe;

  const setHistory = useCallback((boardIndex, nextHistory, selectedIndex = null, { clearRedo = false } = {}) => {
    const next = Array.isArray(nextHistory) ? nextHistory : [];
    historiesRef.current[boardIndex] = next;
    if (clearRedo) redoStacksRef.current[boardIndex] = [];
    setHistories((previous) => {
      const value = [...previous];
      value[boardIndex] = next;
      return value;
    });
    if (selectedIndex !== null) {
      selectedIndicesRef.current[boardIndex] = selectedIndex;
      setSelectedIndices((previous) => {
        const value = [...previous];
        value[boardIndex] = selectedIndex;
        return value;
      });
    }
  }, []);

  const getHistory = useCallback((boardIndex) => historiesRef.current[boardIndex] || [], []);

  const navigate = useCallback((boardIndex, index) => {
    const current = historiesRef.current[boardIndex] || [];
    const selectedIndex = Math.max(-1, Math.min(Number(index), current.length - 1));
    setHistory(boardIndex, current, selectedIndex);
    return { history: current, index: selectedIndex, move: selectedIndex >= 0 ? current[selectedIndex] : null };
  }, [setHistory]);

  const append = useCallback((boardIndex, entry) => {
    const current = historiesRef.current[boardIndex] || [];
    const selectedIndex = selectedIndicesRef.current[boardIndex];
    const next = appendMoveEntry(current, entry, selectedIndex);
    redoStacksRef.current[boardIndex] = [];
    setHistory(boardIndex, next, next.length - 1);
    return { history: next, index: next.length - 1, move: next[next.length - 1] || null };
  }, [setHistory]);

  const undo = useCallback((boardIndex) => {
    const current = historiesRef.current[boardIndex] || [];
    const selectedIndex = selectedIndicesRef.current[boardIndex];
    if (selectedIndex < 0 || !current.length) return null;
    redoStacksRef.current[boardIndex] = [current[selectedIndex], ...redoStacksRef.current[boardIndex]];
    const next = current.slice(0, selectedIndex);
    setHistory(boardIndex, next, next.length - 1);
    return { history: next, index: next.length - 1, move: next[next.length - 1] || null };
  }, [setHistory]);

  const redo = useCallback((boardIndex) => {
    const current = historiesRef.current[boardIndex] || [];
    const nextMove = redoStacksRef.current[boardIndex].shift();
    if (!nextMove) return null;
    const next = current.concat(nextMove);
    setHistory(boardIndex, next, next.length - 1);
    return { history: next, index: next.length - 1, move: next[next.length - 1] || null };
  }, [setHistory]);

  const reset = useCallback((boardIndex) => {
    redoStacksRef.current[boardIndex] = [];
    setHistory(boardIndex, [], -1);
  }, [setHistory]);

  const subscribeBoard = useCallback((boardIndex, target) => {
    unsubscribersRef.current[boardIndex]?.();
    unsubscribersRef.current[boardIndex] = null;
    normalizationTokensRef.current[boardIndex] += 1;
    if (!target) {
      setHistory(boardIndex, [], -1, { clearRedo: true });
      return;
    }
    const token = normalizationTokensRef.current[boardIndex];
    const unsubscribe = subscribeRef.current(target, (rawHistory) => {
      normalizeAdminHistory(rawHistory).then((next) => {
        if (normalizationTokensRef.current[boardIndex] !== token) return;
        redoStacksRef.current[boardIndex] = [];
        setHistory(boardIndex, next, next.length - 1);
      }).catch(() => {
        if (normalizationTokensRef.current[boardIndex] === token) setHistory(boardIndex, [], -1);
      });
    });
    unsubscribersRef.current[boardIndex] = typeof unsubscribe === "function" ? unsubscribe : null;
  }, [setHistory]);

  const unsubscribeBoard = useCallback((boardIndex) => {
    normalizationTokensRef.current[boardIndex] += 1;
    unsubscribersRef.current[boardIndex]?.();
    unsubscribersRef.current[boardIndex] = null;
    setHistory(boardIndex, [], -1, { clearRedo: true });
  }, [setHistory]);

  useEffect(() => () => {
    normalizationTokensRef.current.forEach((token, index) => { normalizationTokensRef.current[index] = token + 1; });
    unsubscribersRef.current.forEach((unsubscribe) => unsubscribe?.());
  }, []);

  return {
    histories,
    historiesRef,
    selectedIndices,
    selectedIndicesRef,
    redoStacksRef,
    setHistory,
    getHistory,
    navigate,
    append,
    undo,
    redo,
    reset,
    subscribeBoard,
    unsubscribeBoard
  };
}
