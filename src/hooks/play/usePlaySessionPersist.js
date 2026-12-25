// Play session persistence (extracted from src/pages/play.jsx in refactor phase E1).
//
// Owns the session-persist / restore effects: E01 (beforeunload + explicit save), E17
// (persist session on churn), E18 (restore session on user change).
//
// Effect-order contract (blueprint §4 / §7): this hook is called at TWO non-adjacent slots in
// play.jsx. Slot 1 passes `mode: "unload"` and registers ONLY E01; slot 2 passes
// `mode: "persist-restore"` and registers E17 and E18. Because `mode` is a literal constant at
// each call site, the same set of useEffect calls runs on every render, so the Rules of Hooks
// hold. This reproduces the original 42-effect sequence exactly (E01 first; E17/E18 near the
// end, after E02–E16), with no reordering and no duplicated listeners.
//
// All effect bodies, dep arrays, and closure captures are relocated byte-for-byte from the
// original inline effects. No runtime behavior is changed.
import { useEffect } from "react";
import { normalizeFen } from "../../services/firebase";
import { DEFAULT_FEN } from "../../constants/playConstants.js";

export function usePlaySessionPersist(deps) {
  const { mode } = deps;

  if (mode === "unload") {
    useEffect(() => {
      // Warn user when attempting to refresh/navigate away during an active game
      const handler = (e) => {
        try {
          const chess = deps.chessRef.current;
          const fen = chess ? chess.fen() : DEFAULT_FEN;
          const hasGame = (fen && fen !== DEFAULT_FEN) || deps.moveHistoryLength > 0 || deps.aiMode === "vs";
          if (!hasGame) return;
          // Save session explicitly before unload
          const training = deps.playTraining || {};
          const payload = {
            roomId: deps.currentRoom || null,
            isParticipant: deps.isParticipant,
            spectating: deps.spectating,
            aiHumanColor: deps.aiHumanColor,
            aiLevel: deps.aiLevel,
            aiMode: deps.aiMode,
            orientation: deps.orientation,
            showGuides: deps.showGuides,
            opportunityDetectionEnabled: deps.opportunityDetectionEnabled !== false,
             localFen: deps.currentRoom ? null : (fen || null),
             localStartingFen: deps.currentRoom ? null : (deps.gameStartFenRef.current || fen || null),
             localMoveHistory: deps.currentRoom ? [] : (deps.moveHistoryRef.current || []),
             localRedo: deps.currentRoom ? [] : (deps.redoRef.current || []),
             localDrawings: deps.currentRoom ? [] : (deps.drawingsRef.current || []),
             clockState: !deps.currentRoom && deps.clockState ? {
              status: deps.clockState.status,
              activeColor: deps.clockState.activeColor,
              whiteMs: deps.clockState.whiteMs,
              blackMs: deps.clockState.blackMs,
              startedAt: deps.clockState.startedAt,
              revision: deps.clockState.revision,
              startedBy: deps.clockState.startedBy
            } : null,
            clockMinutesInput: deps.clockMinutesInput,
            trainingLocalGameId: !deps.currentRoom ? (training.localTrainingGameId || null) : null,
            trainingEnabled: !!training.trainingEnabled,
            trainingLevel: Number.isFinite(training.trainingLevel) ? training.trainingLevel : 3,
          };
          try { localStorage.setItem(deps.PLAY_SESSION_KEY, JSON.stringify(payload)); } catch {}
          e.preventDefault();
          e.returnValue = "You have an active game. Are you sure you want to leave?";
          return "You have an active game. Are you sure you want to leave?";
        } catch {
          // ignore
        }
      };
      window.addEventListener("beforeunload", handler);
      return () => window.removeEventListener("beforeunload", handler);
    }, [deps.currentRoom, deps.isParticipant, deps.spectating, deps.aiHumanColor, deps.aiLevel, deps.aiMode, deps.orientation, deps.showGuides, deps.opportunityDetectionEnabled, deps.moveHistoryLength, deps.clockState, deps.clockMinutesInput, deps.PLAY_SESSION_KEY, deps.playTraining?.localTrainingGameId, deps.playTraining?.trainingEnabled, deps.playTraining?.trainingLevel]);
  }

  if (mode === "persist-restore") {
    useEffect(() => {
      // Persist session for both signed-in and anonymous users
      if (deps.restoredSessionKeyRef.current !== deps.PLAY_SESSION_KEY) return;
      const chess = deps.chessRef.current;
      const training = deps.playTraining || {};
      const payload = {
        roomId: deps.currentRoom || null,
        isParticipant: deps.isParticipant,
        spectating: deps.spectating,
        aiHumanColor: deps.aiHumanColor,
        aiLevel: deps.aiLevel,
        aiMode: deps.aiMode,
        orientation: deps.orientation,
        showGuides: deps.showGuides,
        opportunityDetectionEnabled: deps.opportunityDetectionEnabled !== false,
         localFen: deps.currentRoom ? null : (chess?.fen?.() || null),
         localStartingFen: deps.currentRoom ? null : (deps.gameStartFenRef.current || chess?.fen?.() || null),
         localMoveHistory: deps.currentRoom ? [] : (deps.moveHistoryRef.current || []),
         localRedo: deps.currentRoom ? [] : (deps.redoRef.current || []),
         localDrawings: deps.currentRoom ? [] : (deps.drawingsRef.current || []),
         clockState: !deps.currentRoom && deps.clockState ? {
          status: deps.clockState.status,
          activeColor: deps.clockState.activeColor,
          whiteMs: deps.clockState.whiteMs,
          blackMs: deps.clockState.blackMs,
          startedAt: deps.clockState.startedAt,
          revision: deps.clockState.revision,
          startedBy: deps.clockState.startedBy
        } : null,
        clockMinutesInput: deps.clockMinutesInput,
        trainingLocalGameId: !deps.currentRoom ? (training.localTrainingGameId || null) : null,
        trainingEnabled: !!training.trainingEnabled,
        trainingLevel: Number.isFinite(training.trainingLevel) ? training.trainingLevel : 3,
      };
       try {
         // eslint-disable-next-line no-console
             localStorage.setItem(deps.PLAY_SESSION_KEY, JSON.stringify(payload));
       } catch {}
    }, [
      deps.userUid,
      deps.PLAY_SESSION_KEY,
      deps.currentRoom,
      deps.isParticipant,
      deps.spectating,
      deps.aiHumanColor,
      deps.aiLevel,
      deps.aiMode,
      deps.orientation,
      deps.showGuides,
      deps.opportunityDetectionEnabled,
      deps.notationLength,
      deps.currentFen,
      deps.clockState,
      deps.clockMinutesInput,
      deps.playTraining?.localTrainingGameId,
      deps.playTraining?.trainingEnabled,
      deps.playTraining?.trainingLevel,
    ]);

    useEffect(() => {
      // Restore session for both signed-in and anonymous users
      deps.sessionRestoredRef.current = false;
      let payload = null;
      try {
        const raw = localStorage.getItem(deps.PLAY_SESSION_KEY);
        if (raw) payload = JSON.parse(raw);
      } catch {}
      deps.restoredSessionKeyRef.current = deps.PLAY_SESSION_KEY;
      if (!payload) return;
      const restoringAiSession = payload.aiMode === "vs";
      let savedLocalFen = null;
      let savedLocalStartingFen = null;
      let savedLocalMoveHistory = null;
      if (restoringAiSession || !payload.roomId) {
        try {
          const saved = JSON.parse(localStorage.getItem(`iq4u_play_fen_${deps.userUid || "anon"}`) || "null");
          savedLocalFen = typeof saved?.fen === "string" ? saved.fen : null;
          savedLocalStartingFen = typeof saved?.startingFen === "string" ? saved.startingFen : null;
          savedLocalMoveHistory = Array.isArray(saved?.moveHistory) ? saved.moveHistory : null;
        } catch {}
      }
      if (payload.roomId || payload.localFen) {
        deps.sessionRestoredRef.current = true;
      }
      if (payload.roomId && !deps.currentRoom && !restoringAiSession) {
        deps.setCurrentRoom(payload.roomId);
        deps.setIsParticipant(!!payload.isParticipant);
        deps.setSpectating(!!payload.spectating);
      }
      // Restore AI settings and resume AI mode if it was running during the last session.
      if (!deps.aiSettingsTouchedRef.current) {
        if (payload.aiHumanColor) deps.setAiHumanColor(payload.aiHumanColor);
        const savedLevel = payload.aiLevel;
        if (savedLevel === "very-easy" || savedLevel === "easy") {
          // Beginner modes were removed from the selector; fall back to the strongest Maia level.
          deps.setAiLevel("10");
        } else if (
          (typeof savedLevel === "number" || (typeof savedLevel === "string" && savedLevel.trim() !== "")) &&
          Number.isFinite(Number(savedLevel))
        ) {
          const numericLevel = Number(savedLevel);
          if (numericLevel >= 0 && numericLevel <= 10) deps.setAiLevel(String(numericLevel));
          else {
            // Migrate the previous 0-20 selector to the new 0-10 Maia range.
            deps.setAiLevel(String(Math.max(0, Math.min(10, Math.round(numericLevel / 2)))));
          }
        }
      }
      if (payload.aiMode === "vs") {
        // Resume AI mode automatically after restore so engine continues across refresh
        deps.setAiMode("vs");
        try {
          // schedule an AI move soon if appropriate
          deps.triggerAiMoveSoon();
        } catch {}
      }
      if (payload.orientation === "white" || payload.orientation === "black") {
        deps.setOrientation(payload.orientation);
      }
      if (typeof payload.showGuides === "boolean") {
        deps.setShowGuides(payload.showGuides);
      }
      if (typeof payload.opportunityDetectionEnabled === "boolean") {
        deps.setOpportunityDetectionEnabled?.(payload.opportunityDetectionEnabled);
      }
       if (typeof payload.clockMinutesInput === "string" && payload.clockMinutesInput.trim()) {
         deps.setClockMinutesInput(payload.clockMinutesInput);
       }
       if (!payload.roomId && payload.clockState && typeof payload.clockState === "object") {
         deps.setClockState(payload.clockState);
       }
       // Restore minimal training session pointers (additive; full RTDB restore handled by training hook).
       try {
         if (!payload.roomId && typeof payload.trainingLocalGameId === "string" && payload.trainingLocalGameId
           && payload.trainingLocalGameId !== deps.playTraining?.localTrainingGameId) {
           deps.playTraining?.startNewLocalTrainingGame?.({ fenLoadedStart: false, gameId: payload.trainingLocalGameId });
         }
         if (typeof payload.trainingEnabled === "boolean") deps.playTraining?.setTrainingEnabled?.(payload.trainingEnabled);
         if (Number.isFinite(payload.trainingLevel)) deps.playTraining?.setTrainingLevel?.(payload.trainingLevel);
       } catch {}

      const localFenToRestore = savedLocalFen || payload.localFen;
      if ((!payload.roomId || restoringAiSession) && localFenToRestore) {
        const chess = deps.chessRef.current;
        if (chess) {
          try {
            const savedMoveHistory = savedLocalMoveHistory || payload.localMoveHistory;
            const savedStartingFen = savedLocalStartingFen || payload.localStartingFen;
            const restored = savedStartingFen && Array.isArray(savedMoveHistory)
              ? deps.restoreLocalMoveHistory(savedStartingFen, savedMoveHistory, localFenToRestore)
              : false;
            if (!restored) {
              chess.load(normalizeFen(localFenToRestore));
              deps.moveHistoryRef.current = [];
              deps.gameStartFenRef.current = chess.fen();
              deps.updateNotation();
            }
            deps.redoRef.current = Array.isArray(payload.localRedo) ? payload.localRedo : [];
            deps.drawingsRef.current = Array.isArray(payload.localDrawings) ? payload.localDrawings : [];
            if (deps.groundRef.current && Array.isArray(payload.localDrawings)) {
              deps.groundRef.current.set({ drawable: { shapes: payload.localDrawings } });
            }
            deps.updateGround();
          } catch {}
        }
      }
    }, [deps.userUid, deps.PLAY_SESSION_KEY]);
  }
}
